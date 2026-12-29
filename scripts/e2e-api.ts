// End-to-end API verification. Starts the real server (production build)
// against a throwaway data directory, in demo mode by default.
//   npm run build && npm run e2e            (demo interviewer)
//   E2E_AI=1 npm run e2e                     (also one round through Claude)
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createCanvas, PDFDocument } from '@napi-rs/canvas';
import { readPdf } from '../server/pdf.js';
import { loadStudyFiles, parseStudyFile } from '../server/content/studyFiles.js';
import { activeMs } from '../shared/types.js';
import { offScript, spokenText } from '../shared/voice.js';
import { filterStudy, NO_FILTER } from '../shared/studySearch.js';
import { FAKE_GOOGLE_PORT, sheetChecks } from './e2e-sheets.js';

const PORT = 5299;
const BASE = `http://127.0.0.1:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'iprep-e2e-'));
let server: ChildProcess | null = null;
let failures = 0;

function ok(cond: any, msg: string) {
  if (cond) console.log('  ✓ ' + msg);
  else {
    failures++;
    console.log('  ✗ ' + msg);
  }
}

async function startServer() {
  server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, MOCKIO_KEYCHAIN: '', MOCKIO_GEMINI_TOKEN_URL: 'http://127.0.0.1:5296/token', MOCKIO_GOOGLE_DOCS_URL: `http://127.0.0.1:${FAKE_GOOGLE_PORT}` }, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) {
    try {
      await fetch(BASE + '/api/status');
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error('server did not start');
}
async function stopServer() {
  if (!server) return;
  const s = server;
  server = null;
  await new Promise<void>((r) => {
    s.on('exit', () => r());
    s.kill('SIGTERM');
  });
}

async function call(method: string, url: string, body?: unknown): Promise<any> {
  const r = await fetch(BASE + url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(`${method} ${url}: ${j.error}`);
  return j;
}

let SKILLS: Record<string, { keywords: string[]; label: string }> = {};
function strongAnswer(skills: string[]): string {
  const words = skills.flatMap((s) => (SKILLS[s]?.keywords || []).slice(0, 3));
  return `First, I would clarify the requirements and assumptions. I built and owned this part myself. ${words
    .map((w) => `We relied on ${w} because it addresses the problem directly.`)
    .join(' ')} The trade-off is extra complexity instead of a simpler approach. We measured it on a dashboard against a baseline. In hindsight I learned to state the result early.`;
}

/** Answer every question until the closing phase, then optionally ask a question and end. */
async function completeRound(sid: string, answerFor: (v: any) => string, maxSteps = 30) {
  let v = await call('GET', `/api/sessions/${sid}`);
  for (let i = 0; i < maxSteps && (v.session.phase === 'question' || v.session.phase === 'closing'); i++) {
    v = await call('POST', `/api/sessions/${sid}/answer`, { text: v.session.phase === 'closing' ? 'How do you measure success in the first 90 days for this team?' : answerFor(v) });
  }
  return call('POST', `/api/sessions/${sid}/end`);
}

/** A PDF with one page per entry; `scan` pages are pictures of text, with no text layer. */
function makePdf(pages: { lines: string[]; scan?: boolean }[]): Buffer {
  const doc = new PDFDocument();
  for (const p of pages) {
    const ctx = doc.beginPage(612, 792);
    const draw = (c: any, k: number) => {
      c.fillStyle = '#111';
      c.font = `${14 * k}px Helvetica, Arial, sans-serif`;
      p.lines.forEach((l, i) => c.fillText(l, 50 * k, (70 + i * 24) * k));
    };
    if (p.scan) {
      const img = createCanvas(612 * 3, 792 * 3);
      const c = img.getContext('2d');
      c.fillStyle = '#fff';
      c.fillRect(0, 0, img.width, img.height);
      draw(c, 3);
      (ctx as any).drawImage(img, 0, 0, 612, 792);
    } else draw(ctx, 1);
    doc.endPage();
  }
  return doc.close();
}

/** Files inside an .xlsx (zip) by name. */
function unzip(b: Buffer): Record<string, string> {
  const out: Record<string, string> = {};
  let at = b.readUInt32LE(b.lastIndexOf(Buffer.from('PK\x05\x06')) + 16);
  while (b.readUInt32LE(at) === 0x02014b50) {
    const [size, nameLen, extra, comment, local] = [b.readUInt32LE(at + 20), b.readUInt16LE(at + 28), b.readUInt16LE(at + 30), b.readUInt16LE(at + 32), b.readUInt32LE(at + 42)];
    const start = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    const raw = b.subarray(start, start + size);
    out[b.toString('utf8', at + 46, at + 46 + nameLen)] = (b.readUInt16LE(at + 10) ? zlib.inflateRawSync(raw) : raw).toString('utf8');
    at += 46 + nameLen + extra + comment;
  }
  return out;
}

async function notesChecks() {
  const http = await import('node:http');
  const long = (name: string) => `I would choose ${name} when the requirements call for it, because it solves the main problem directly and keeps the design simple to reason about. The main trade-off is extra operational work, so I would start small and measure the effect. If the cost outweighed the benefit, I would move to a simpler alternative instead.`;
  const term = (name: string, page: number, extra = {}) => ({
    topic: 'Architecture', term: name, definition: `${name} is a technique that engineers use to solve a common design problem.`, example: 'For instance, an online shop could use it to handle busy sale days.', exampleSource: 'pdf',
    question: `When would you choose ${name} over the alternatives?`, answer: long(name), pages: [page], ...extra,
  });
  const prompts: string[] = [];
  let fail = false;
  const fake = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (fail) {
        res.statusCode = 401;
        return res.end('{"error":{"message":"bad key"}}');
      }
      const prompt = JSON.parse(body).messages[1].content as string;
      prompts.push(prompt);
      const reply = (o: unknown) => res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(o) }, finish_reason: 'stop' }] }));
      if (/search keywords/.test(JSON.parse(body).messages[0].content)) return reply({ keywords: ['zookeeper', 'leader election'] });
      if (/MATERIAL \(/.test(prompt)) {
        const id = prompt.match(/\[(P\d+)\] [^\n]*\n[^\[]*ZooKeeper/)?.[1];
        return /outside/.test(prompt.split('QUESTION: ').pop()!)
          ? reply({ answer: 'This is not in your notes.', sources: ['P9999'], basis: 'notes' })
          : reply({ answer: 'ZooKeeper elects a **leader** [P1].\n\n```java\nint a = 1; // {x}\n```\n- one\n- two', sources: [id, id, 'P9999'], basis: 'notes' });
      }
      if (/Find questions that a candidate/.test(prompt)) return reply({ rewrite: [{ n: 1, question: 'What limits how far a vector database can scale?', answer: long('sharding') }, { n: 0, question: 'Too short?', answer: 'No.' }] });
      const study = prompt.split('STUDY TEXT:')[1];
      const terms = /did not meet the rules/.test(prompt)
        ? [{ n: 0, ...term('Vector database', 1) }]
        : /quorum/i.test(study)
          ? [term('RAG', 1), term('=Quorum', 99)]
          : [term('Retrieval-Augmented Generation (RAG)', 1), term('Vector database', 1, { answer: 'fast lookup' }), term('Circuit breaker', 2)];
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ terms }) }, finish_reason: 'stop' }] }));
    });
  });
  await new Promise<void>((r) => fake.listen(5298, '127.0.0.1', () => r()));

  const upload = (folder: string, name: string, data: Buffer) =>
    fetch(`${BASE}/api/notes/folders/${folder}/pdfs?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: new Uint8Array(data) });
  const settle = async (folder: string) => {
    for (let i = 0; i < 240; i++) {
      const v = await call('GET', `/api/notes/folders/${folder}`);
      if (v.docs.every((d: any) => !['queued', 'reading', 'writing'].includes(d.status))) return v;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error('notes did not finish');
  };

  const f = await call('POST', '/api/notes/folders', { name: 'AI Infusion' });
  const dup = await fetch(`${BASE}/api/notes/folders`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"name":"ai infusion"}' });
  ok(dup.status === 400, 'a second folder with the same name is rejected');
  ok((await upload(f.id, 'fake.pdf', Buffer.from('hello'))).status === 400, 'a file that is not a PDF is rejected');

  const mixed = makePdf([
    { lines: ['Retrieval augmented generation gives a language model relevant documents as context.', 'A vector database stores embeddings so that similar passages can be found quickly.', 'Teams often combine both so that answers can cite a source and stay up to date.'] },
    { scan: true, lines: ['The circuit breaker pattern stops calls to a failing service.', 'After a timeout it lets one request through to test recovery.'] },
  ]);
  await upload(f.id, '../AI [basics]: part 1.pdf', mixed);
  let v = await settle(f.id);
  let d = v.docs[0];
  ok(d.status === 'needs_ai' && d.pageCount === 2, 'demo mode saves the text and waits for an AI provider');
  ok(d.ocrPages.join() === '2' && !d.unclearPages.length, 'only the scanned page goes through text recognition');
  ok(!/[/\\]/.test(d.fileName), `file name is safe (${d.fileName})`);
  ok((await upload(f.id, 'again.pdf', mixed)).status === 400, 'the same PDF cannot be added twice');

  fail = true;
  await call('PUT', '/api/settings', { provider: 'openai', openaiBaseUrl: 'http://127.0.0.1:5298/v1', providerModels: { openai: 'fake-small' }, forceDemo: false });
  await call('POST', `/api/notes/pdfs/${d.id}/resume`);
  d = (await settle(f.id)).docs[0];
  ok(d.status === 'paused' && /API key rejected/.test(d.message), 'an AI error pauses the PDF with the reason');
  fail = false;
  await call('POST', `/api/notes/pdfs/${d.id}/resume`);
  d = (await settle(f.id)).docs[0];
  ok(d.status === 'ready' && d.terms.length === 3, 'resuming finishes the notes');
  ok(/circuit breaker pattern stops calls/i.test(prompts[0]) && /\[\[Page 2\]\]/.test(prompts[0]), 'recognised text reaches the AI with its page number');
  const fixed = d.terms.find((t: any) => t.term === 'Vector database');
  ok(prompts.length === 2 && fixed.answer.length > 200 && !fixed.needsReview, 'a too-short answer is sent back once and rewritten in full sentences');

  await upload(f.id, 'Distributed systems.pdf', makePdf([{ scan: true, lines: ['A quorum is the minimum number of nodes that must agree.', 'Retrieval augmented generation is covered here as well.'] }]));
  v = await settle(f.id);
  const q = v.docs[1].terms.find((t: any) => t.term === '=Quorum');
  ok(q.pages.join() === '1', 'page numbers the AI made up are dropped');
  await call('PUT', `/api/notes/pdfs/${v.docs[1].id}/terms/${q.id}`, { answer: 'My own edited answer & more.' });

  const x = await fetch(`${BASE}/api/notes/folders/${f.id}/xlsx`);
  ok(/AI Infusion\.xlsx/.test(x.headers.get('content-disposition') || ''), 'the folder downloads as AI Infusion.xlsx');
  const z = unzip(Buffer.from(await x.arrayBuffer()));
  const tabs = [...z['xl/workbook.xml'].matchAll(/<sheet [^>]*name="([^"]*)"/g)].map((m) => m[1]);
  ok(tabs.join('|') === 'All terms|AI basics part 1|Distributed systems', `one tab for everything, then one per PDF: ${tabs.join(', ')}`);
  const sheets = Object.keys(z).filter((k) => /worksheets\/sheet\d+\.xml$/.test(k)).sort().map((k) => (z[k].match(/<row /g) || []).length);
  ok(sheets.join() === '5,4,3', `RAG from both PDFs is one row in "All terms" (rows incl. header: ${sheets.join(', ')})`);
  const all = Object.values(z).join('');
  ok(all.includes('My own edited answer &amp; more.') && !/<f>/.test(all), 'edits are exported and text starting with "=" is not a formula');

  // A folder too large to send whole: the chat must find the right page.
  const filler = (n: number) => Array.from({ length: 28 }, (_, i) => `Filler line ${n}-${i}: caches keep frequently read values close to the application for speed.`);
  const big = makePdf(Array.from({ length: 14 }, (_, n) => ({ lines: n === 9 ? ['ZooKeeper coordinates leader election between the brokers of a cluster.', ...filler(n).slice(0, 12)] : filler(n) })));
  await upload(f.id, 'A long guide to building reliable distributed caches.pdf', big);
  v = await settle(f.id);
  const bigDoc = v.docs[2];
  ok(bigDoc.sectionCount > 1 && bigDoc.terms.some((t: any) => /limits how far/.test(t.question)), 'questions that overlap between sections are rewritten');
  ok(!bigDoc.terms.some((t: any) => t.question === 'Too short?'), 'a rewrite below the quality bar is ignored');
  const ask = (text: string) => call('POST', `/api/notes/folders/${f.id}/chat`, { text });
  let chat = await ask('How is the leader chosen?');
  const a = chat.messages[1];
  const sent = prompts.at(-1)!;
  ok(sent.length < 25000 && sent.includes('ZooKeeper'), `a large folder is searched, and the right passage is sent (${sent.length} characters)`);
  ok(a.sources.length === 1 && a.sources[0].page === 10 && a.sources[0].docId === bigDoc.id, 'the answer links to page 10; invented sources are dropped');
  ok(a.text.includes('```java') && !a.text.includes('[P1]'), 'answers may contain code; internal passage ids are removed');
  chat = await ask('Something outside the notes?');
  ok(chat.messages.length === 4 && chat.messages[3].basis === 'general' && /How is the leader chosen/.test(prompts.at(-1)!), 'an answer without a real source is labelled general knowledge; earlier turns are sent');
  const pdfText = async (url: string) => {
    const r = await fetch(BASE + url);
    const pages = await readPdf(Buffer.from(await r.arrayBuffer()));
    return { name: r.headers.get('content-disposition') || '', text: pages.map((p) => p.text).join('\n').replace(/\s+/g, ' ') };
  };
  const np = await pdfText(`/api/notes/folders/${f.id}/pdf`);
  ok(/AI Infusion\.pdf/.test(np.name) && np.text.includes('My own edited answer & more.') && np.text.includes('Circuit breaker'), 'the notes download as a searchable PDF');
  const cp = await pdfText(`/api/notes/folders/${f.id}/chat/pdf`);
  ok(cp.text.includes('How is the leader chosen?') && cp.text.includes('int a = 1; // {x}'), 'the chat downloads as a PDF, code included');
  fail = true;
  const broke = await fetch(`${BASE}/api/notes/folders/${f.id}/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"text":"hi"}' });
  fail = false;
  ok(broke.status === 400 && (await call('GET', `/api/notes/folders/${f.id}/chat`)).messages.length === 4, 'a failed answer reports the error and leaves the chat unchanged');
  await call('POST', `/api/notes/pdfs/${v.docs[1].id}/rewrite`);
  v = await settle(f.id);
  ok(v.docs[1].terms.filter((t: any) => t.term === '=Quorum').length === 1 && v.docs[1].terms.find((t: any) => t.term === '=Quorum').answer === 'My own edited answer & more.', 'rewriting notes keeps edited terms');
  const z2 = unzip(Buffer.from(await (await fetch(`${BASE}/api/notes/folders/${f.id}/xlsx`)).arrayBuffer()));
  ok(z2['xl/workbook.xml'].includes('name="A long guide to building"'), 'long tab names are cut between words');

  await stopServer();
  await startServer();
  ok((await call('GET', `/api/notes/folders/${f.id}`)).docs[0].terms.length === 3, 'notes survive a restart');
  ok((await call('GET', `/api/notes/folders/${f.id}/chat`)).messages.length === 4, 'the chat survives a restart');
  const dir = path.join(DATA, 'notes');
  ok(fs.readdirSync(dir).length === 3, 'PDFs are stored in data/notes');
  await call('DELETE', `/api/notes/folders/${f.id}`);
  ok(!fs.readdirSync(dir).length && !(await call('GET', '/api/notes/folders')).length, 'deleting the folder removes its PDFs and notes');
  fake.close();
  await call('PUT', '/api/settings', { provider: 'claude-cli', forceDemo: true });
}

async function resumeChecks() {
  const http = await import('node:http');
  const prompts: string[] = [];
  const fake = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const prompt = JSON.parse(body).messages[1].content as string;
      prompts.push(prompt);
      const out = /RESUME TEXT:/.test(prompt)
        ? {
            headline: 'Backend Engineer', summary: '', skills: ['Java', 'Kafka', 'Kafka'], education: ['B.Tech, 2018'],
            entries: [
              { kind: 'job', title: 'Backend Engineer', org: 'Northwind Logistics', dates: '2019 - 2023', skills: ['Java'], points: ['Cut order processing time from 900 ms to 300 ms.', 'Led a team of 12 engineers.'] },
              { kind: 'project', title: 'Parcel Tracker', org: 'Northwind Logistics', dates: '', skills: ['Kafka'], points: ['Built a tracking service with Kafka and PostgreSQL.'] },
            ],
          }
        : { action: 'followup', text: 'What did you own?', probe: 'ownership' };
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(out) }, finish_reason: 'stop' }] }));
    });
  });
  await new Promise<void>((r) => fake.listen(5298, '127.0.0.1', () => r()));
  const read = (data: Buffer) => fetch(`${BASE}/api/resume/read?name=cv.pdf`, { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: new Uint8Array(data) });
  const status = async (method: string, url: string, body: unknown) => (await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).status;

  ok((await call('GET', '/api/resume')) === null, 'there is no resume at first');
  ok((await read(Buffer.from('hello'))).status === 400, 'a file that is not a PDF is rejected');
  ok((await read(makePdf(Array.from({ length: 16 }, () => ({ lines: ['A page of a long book that is certainly not a resume at all.'] }))))).status === 400, 'a long document is rejected');
  const cv = makePdf([{ lines: [
    'Sam Example', 'sam.example@mail.test | +1 (415) 555-0134 | linkedin.com/in/sam-example', '42 Baker Street, Springfield, 62704', 'Date of birth: 1 May 1995',
    'Backend Engineer, Northwind Logistics, 2019 - 2023', 'Cut order processing time from 900 ms to 300 ms.', 'Parcel Tracker: built a tracking service with Kafka and PostgreSQL.', 'Handled 1200000 parcels. Skills: Java, Kafka. B.Tech, 2018',
  ] }]);
  const r = await (await read(cv)).json();
  ok(!/mail\.test|555|linkedin|Baker|1995/.test(r.text) && r.removed.length === 5, `contact details are removed (${r.removed.join(', ')})`);
  ok(/2019 - 2023/.test(r.text) && /900 ms to 300 ms/.test(r.text) && /1200000/.test(r.text), 'dates and results are kept');
  ok(!prompts.length && (await call('GET', '/api/resume')) === null, 'reading sends nothing to the AI and saves nothing');
  ok((await status('POST', '/api/resume/extract', { fileName: 'cv.pdf', text: r.text })) === 400, 'demo mode asks for an AI provider');

  await call('PUT', '/api/settings', { provider: 'openai', openaiBaseUrl: 'http://127.0.0.1:5298/v1', providerModels: { openai: 'fake-small' }, forceDemo: false, background: 'I prefer small teams.' });
  const d = await call('POST', '/api/resume/extract', { fileName: 'cv.pdf', text: r.text + '\nsam.example@mail.test' });
  ok(!prompts[0].includes('mail.test'), 'contact details are removed again before sending');
  ok(!d.confirmed && d.skills.join() === 'Java,Kafka', 'the result is a draft, without duplicate skills');
  ok(d.entries[0].toCheck?.join() === 'Led a team of 12 engineers.' && !d.entries[1].toCheck, 'a claim that is not in the resume is marked for checking');

  const session = async () => {
    const v = await call('POST', '/api/sessions', { role: 'backend', round: 'project', format: 'drill', mode: 'mock', fresh: false });
    prompts.length = 0;
    await call('POST', `/api/sessions/${v.session.id}/answer`, { text: 'I built the service and owned its design, and we measured the result on a dashboard.' });
    await call('DELETE', `/api/sessions/${v.session.id}`);
    return prompts.join('\n');
  };
  let sent = await session();
  ok(!sent.includes('Northwind') && sent.includes('I prefer small teams.'), 'interviews do not use an unchecked resume');
  d.entries[0].points.pop();
  ok((await status('PUT', '/api/resume', { skills: [], entries: [] })) === 400 && (await status('PUT', '/api/resume', { entries: [{ kind: 'job', org: 'X' }] })) === 400, 'an empty profile or a job without a title is rejected');
  const saved = await call('PUT', '/api/resume', d);
  ok(saved.confirmed && !saved.entries[0].toCheck && saved.fileName === 'cv.pdf', 'saving confirms it and clears the marks');
  sent = await session();
  ok(sent.includes('Project: Parcel Tracker, Northwind Logistics [Kafka]') && sent.includes('900 ms to 300 ms') && !sent.includes('team of 12') && sent.includes('I prefer small teams.'), 'interviews use the checked resume and the notes');
  await stopServer();
  await startServer();
  ok((await call('GET', '/api/resume')).entries.length === 2, 'the profile survives a restart');
  await call('DELETE', '/api/resume');
  await call('PUT', '/api/settings', { background: '(Replace this with your own background — old template)' });
  sent = await session();
  ok((await call('GET', '/api/resume')) === null && !/Northwind|Replace this/.test(sent) && /none given/.test(sent), 'after deleting it, interviews see neither the resume nor the old template');
  fake.close();
  await call('PUT', '/api/settings', { provider: 'claude-cli', forceDemo: true, background: '' });
}

/** A local stand-in for an AI provider; `reply` turns the prompt into the model's JSON. */
async function fakeAi(reply: (prompt: string) => unknown | Promise<unknown>) {
  const http = await import('node:http');
  const state = { prompts: [] as string[], fail: false, mangle: [] as ((json: string) => string)[] };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', async () => {
      if (state.fail) {
        res.statusCode = 401;
        return res.end('{"error":{"message":"bad key"}}');
      }
      const m = JSON.parse(body).messages;
      state.prompts.push(`${m[0].content}\n\n${m[1].content}`);
      const json = JSON.stringify(await reply(m[1].content));
      const mangle = state.mangle.shift(); // the next replies can be broken on purpose
      res.end(JSON.stringify({ choices: [{ message: { content: mangle ? mangle(json) : json }, finish_reason: 'stop' }] }));
    });
  });
  await new Promise<void>((r) => server.listen(5298, '127.0.0.1', () => r()));
  await call('PUT', '/api/settings', { provider: 'openai', openaiBaseUrl: 'http://127.0.0.1:5298/v1', providerModels: { openai: 'fake-small' }, forceDemo: false });
  return Object.assign(state, {
    close: async () => {
      server.close();
      await call('PUT', '/api/settings', { provider: 'claude-cli', forceDemo: true });
    },
  });
}
const statusOf = async (method: string, url: string, body?: unknown) =>
  (await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })).status;

/** Diagrams the AI draws and flip cards, with their schedule. */
async function visualChecks() {
  const id = 'lru-cache';
  ok((await statusOf('POST', `/api/study/questions/${id}/diagram`, {})) === 400, 'without an AI provider, no diagram is drawn');
  let bad = 1;
  const ai = await fakeAi((p) => {
    if (/Draw ONE picture, as SVG/.test(p)) {
      if (bad-- > 0) return { svg: "<svg viewBox='0 0 760 300'><script>alert(1)</script></svg>", caption: 'x', notes: [] };
      return { svg: "```svg\n<svg viewBox='0 0 760 300'><rect width='760' height='300' fill='#fff'/><text x='24' y='36'>Map & list: a < b</text><circle r='12'/></svg>\n```", caption: 'A lookup moves the entry to the front.', notes: ['The map finds the node', 'The list keeps the order', 'The tail is evicted'] };
    }
    if (/write 3 to 6 flip cards/.test(p)) return { questions: [{ n: 0, cards: [{ front: 'What does an LRU cache evict first?', back: 'The **least recently used** entry.' }, { front: 'Which two structures make get O(1)?', back: 'A **hash map** and a **doubly linked list**.' }, { front: 'no', back: '' }] }] };
    return {};
  });
  try {
    const d = await call('POST', `/api/study/questions/${id}/diagram`, {});
    ok(d.diagram?.format === 'svg' && d.diagram.source.startsWith('<svg xmlns=') && !/```|script/.test(d.diagram.source) && d.diagram.notes.length === 3, 'a picture with a script in it is refused and drawn again, and its fences are removed');
    ok(/Map &amp; list: a &lt; b/.test(d.diagram.source), 'a bare & or < in its text is escaped, so the picture still shows');
    const asked = ai.prompts.length;
    const again = await call('POST', `/api/study/questions/${id}/diagram`, {});
    ok(ai.prompts.length === asked && again.diagram.at === d.diagram.at, 'a diagram is drawn once, then kept');
    await call('POST', `/api/study/questions/${id}/diagram`, { redo: true, problem: 'not valid XML' });
    ok(ai.prompts.length === asked + 1 && /could not be shown: not valid XML/.test(ai.prompts.at(-1)!), 'drawing again tells the AI why the last one failed');

    // Drawing ahead in the background.
    const t0 = Date.now();
    const others = (await call('GET', '/api/study')).questions.filter((q: any) => q.origin === 'built-in' && q.id !== id).slice(0, 3).map((q: any) => q.id);
    const queued = await call('POST', '/api/study/pictures', { ids: [id, ...others] });
    ok(queued.waiting + queued.drawing === 3, 'pictures can be drawn ahead, and questions that have one are left out');
    let st: any;
    for (let i = 0; i < 100; i++) {
      st = await call('GET', `/api/study/pictures?since=${t0}`);
      if (!st.waiting && !st.drawing) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    ok(st.done.length === 3 && others.every((o: string) => st.done.some((x: any) => x.id === o && x.diagram.format === 'svg')), 'they are drawn in the background, and reported when done');
    await call('POST', '/api/study/pictures', { ids: others });
    ok((await call('DELETE', '/api/study/pictures')).waiting === 0, 'and the queue can be stopped');

    const before = (await call('GET', '/api/study')).questions.find((q: any) => q.id === id);
    ok((await statusOf('POST', '/api/study/cards/write', { ids: [] })) === 400 && (await statusOf('POST', '/api/study/cards/write', { ids: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] })) === 400, 'cards are written for one to six questions at a time');
    const w = await call('POST', '/api/study/cards/write', { ids: [id] });
    ok(w.extras[0].cards.length === 2, 'the AI writes small cards, and empty ones are dropped');
    const hub = await call('GET', '/api/study');
    ok(hub.extras[id].diagram && hub.extras[id].cards.length === 2 && JSON.stringify(hub.questions.find((q: any) => q.id === id)) === JSON.stringify(before), 'both are kept beside the question, which is unchanged');
    const asked2 = ai.prompts.length;
    await call('POST', '/api/study/cards/write', { ids: [id] });
    ok(ai.prompts.length === asked2, 'a question that has AI cards is not written again');

    const card = `${id}~a0`;
    const DAY = 86400000;
    const good = await call('POST', `/api/study/cards/${encodeURIComponent(card)}/review`, { rating: 'good' });
    ok(good.box === 0 && Math.abs(good.dueAt - Date.now() - DAY) < 60000 && good.reviews === 1, 'Good on a new card: back tomorrow');
    const easy = await call('POST', `/api/study/cards/${encodeURIComponent(card)}/review`, { rating: 'easy' });
    ok(easy.box === 2 && Math.abs(easy.dueAt - Date.now() - 7 * DAY) < 60000, 'Easy jumps two steps');
    const lapse = await call('POST', `/api/study/cards/${encodeURIComponent(card)}/review`, { rating: 'again' });
    ok(lapse.lapses === 1 && lapse.dueAt - Date.now() < 11 * 60000, 'Again: back in ten minutes, and counted as a lapse');
    ok((await statusOf('POST', `/api/study/cards/${encodeURIComponent(card)}/review`, { rating: 'maybe' })) === 400 && (await statusOf('POST', `/api/study/cards/${encodeURIComponent(`${id}~a9`)}/review`, { rating: 'good' })) === 400, 'bad ratings and unknown cards are refused');
    ok((await statusOf('POST', `/api/study/cards/${encodeURIComponent(`${id}~q`)}/review`, { rating: 'hard' })) === 400, 'cards made from the question itself are not used while AI cards replace them');
  } finally {
    await ai.close();
  }
  const dropped = await call('DELETE', `/api/study/questions/${id}/cards`);
  const hub2 = await call('GET', '/api/study');
  ok(!dropped.cards && dropped.diagram && !hub2.cards[`${id}~a0`], 'AI cards can be dropped, with their reviews; the diagram stays');
  const self = await call('POST', `/api/study/cards/${encodeURIComponent(`${id}~q`)}/review`, { rating: 'good' });
  ok(self.reviews === 1, 'and the cards made from the question are used again');

  const mine = await call('POST', '/api/study/questions', { technology: 'Visual', topic: 'Test', question: 'What does a reverse proxy do for a web app?', answer: 'It receives requests and forwards them.', diagram: 'flowchart LR\n  A --> B' });
  ok(mine.diagram === 'flowchart LR\n  A --> B', 'a question can be written with its own diagram');
  const cleared = await call('PUT', `/api/study/questions/${mine.id}/content`, { technology: 'Visual', topic: 'Test', question: mine.question, answer: mine.answer, diagram: '' });
  ok(cleared.diagram === undefined, 'and the diagram can be removed');
  await call('POST', `/api/study/cards/${encodeURIComponent(`${mine.id}~q`)}/review`, { rating: 'good' });
  await call('DELETE', `/api/study/questions/${mine.id}`);
  ok(!(await call('GET', '/api/study')).cards[`${mine.id}~q`], 'deleting a question deletes its card reviews');
}

/** Teaching a question to the AI learner: hidden points, mistakes, help, results. */
async function teachChecks() {
  const start = (id: string) => call('POST', `/api/study/questions/${id}/teach`);
  const hub = () => call('GET', '/api/study');
  ok((await statusOf('POST', '/api/study/questions/transactional-internals/teach')) === 400, 'without an AI provider, teaching does not start');
  let next: any = {};
  const ai = await fakeAi((p) => {
    if (/List the KEY POINTS/.test(p)) return { points: ['MAIN-IDEA a proxy starts it', 'SECOND-IDEA it commits'], followUps: [{ question: 'Written follow-up?', answer: 'Yes.', label: 'FOLLOW-A' }, { question: 'Another one?', answer: 'No.', label: 'FOLLOW-B' }], answer: 'An answer the AI wrote.' };
    if (/They are stuck/.test(p)) return { text: 'Think about who stands in front of the bean.' };
    if (/THEIR ANSWER/.test(p)) return { good: 'Clear start.', improve: 'Add rollback.' };
    return next;
  });
  const send = (id: string, reply: any, text = 'my explanation') => { next = { covered: [], wrong: null, reply: 'And why is that?', ...reply }; return call('POST', `/api/teach/${id}/answer`, { text, durationSec: 40, viaVoice: true }); };
  const cover = (...ids: string[]) => ({ covered: ids.map((id) => ({ id, quote: 'my words' })) });
  const wrong = { wrong: { said: 'it always rolls back', truth: 'Only on runtime exceptions.', pointId: 'p2' } };
  try {
    const q = (await hub()).questions.find((x: any) => x.id === 'transactional-internals');
    let v = await start(q.id);
    const id = v.teaching.id;
    const all = v.teaching.points.map((p: any) => p.id);
    ok(all.length === 2 + Math.min(3, q.followUps.length) && v.teaching.turns.at(-1).text.includes(q.question), 'the learner asks the question, with a point for each saved follow-up');
    ok(!/MAIN-IDEA|SECOND-IDEA|FOLLOW-/.test(JSON.stringify(v)) && !v.teaching.reference, 'points that are not explained yet keep their names hidden');
    ok((await start(q.id)).teaching.id === id, 'starting again continues the unfinished session');
    v = await send(id, cover('p1', 'nope'));
    ok(v.teaching.points[0].status === 'explained' && v.teaching.points[0].label.startsWith('MAIN-IDEA') && !/SECOND-IDEA/.test(JSON.stringify(v)), 'an explained point shows its name, the others stay hidden');
    v = await send(id, { ...wrong, ...cover('p2'), reply: 'What about a checked exception?' });
    ok(v.teaching.points[1].status === 'open' && v.teaching.turns.at(-1).text === 'What about a checked exception?' && !v.teaching.mistakes.length, 'after a mistake the learner asks about it, and the point is not counted');
    await send(id, { fixed: false });
    ok(/another angle/.test(ai.prompts.at(-1)!), 'on the first failed try it asks from another angle');
    v = await send(id, { fixed: false });
    ok(/now explain it/.test(ai.prompts.at(-1)!), 'on the second it explains');
    v = await send(id, cover('p2'));
    ok(v.teaching.points[1].status === 'helped', 'and the point then counts as explained with help');
    v = await call('POST', `/api/teach/${id}/hint`);
    ok(v.teaching.turns.at(-1).who === 'coach' && v.teaching.points[2].help === 1, '"I\'m stuck" gives a hint on the next open point');
    await call('POST', `/api/teach/${id}/pause`, { draft: 'half a thought' });
    ok((await call('GET', `/api/teach/${id}`)).teaching.pausedDraft === 'half a thought' && (await statusOf('POST', `/api/teach/${id}/answer`, { text: 'x' })) === 400, 'a paused session keeps the unsent words and takes no answers');
    await call('POST', `/api/teach/${id}/resume`);
    const turns = (await call('GET', `/api/teach/${id}`)).teaching.turns.length;
    next = {};
    ok((await statusOf('POST', `/api/teach/${id}/answer`, { text: 'x' })) === 400 && (await call('GET', `/api/teach/${id}`)).teaching.turns.length === turns, 'a failed AI reply saves nothing');
    v = await send(id, cover(...all.slice(2)));
    ok(v.teaching.phase === 'final' && /60 seconds/.test(v.teaching.turns.at(-1).text), 'once everything is explained the learner asks for the interview answer');
    v = await send(id, {}, 'My closing answer.');
    ok(v.teaching.status === 'completed' && v.teaching.result.verdict === 'partly' && v.teaching.result.answer === 'My closing answer.' && v.teaching.mistakes[0].truth && v.teaching.reference === q.answer, 'with help the result is "Partly", with the mistake and the saved answer shown');
    const rel = (await hub()).questions.find((x: any) => x.id === v.related?.id);
    ok(rel && rel.id !== q.id && rel.topic === q.topic, 'a related question of the same topic is offered');
    let p = (await hub()).progress[q.id];
    ok(p.attempts.length === 1 && p.attempts[0].via === 'teach' && p.attempts[0].sessionId === id && p.dueAt > Date.now(), 'the result sets the review date');

    const other = 'optional-usage';
    v = await start(other);
    v = await send(v.teaching.id, cover(...v.teaching.points.map((x: any) => x.id)));
    v = await send(v.teaching.id, {});
    ok(v.teaching.result.verdict === 'right', 'everything without help is "Got it"');
    v = await start(other);
    await send(v.teaching.id, wrong);
    v = await send(v.teaching.id, { fixed: true, ...cover(...v.teaching.points.map((x: any) => x.id)) });
    v = await send(v.teaching.id, {});
    ok(v.teaching.result.verdict === 'right' && v.teaching.mistakes[0].state === 'fixed', 'so is a mistake the user noticed and corrected');
    v = await start('records');
    ok((await statusOf('POST', `/api/teach/${v.teaching.id}/final`)) === 400, 'the closing answer needs some explaining first');
    await send(v.teaching.id, cover('p2'));
    await call('POST', `/api/teach/${v.teaching.id}/final`);
    v = await send(v.teaching.id, {});
    ok(v.teaching.result.verdict === 'wrong', 'without the main idea it is "Missed it"');

    const before = JSON.stringify((await hub()).progress.records);
    v = await start('records');
    await send(v.teaching.id, cover('p1'));
    v = await call('POST', `/api/teach/${v.teaching.id}/stop`);
    ok(v.teaching.stopped && !v.teaching.result && JSON.stringify((await hub()).progress.records) === before, 'stopping early keeps the session and leaves the review date alone');

    const mine = await call('POST', '/api/study/questions', { technology: 'Visual', topic: 'Teach', question: 'What does a sidecar container do?', answer: 'It runs next to the app.' });
    v = await start(mine.id);
    ok(v.teaching.aiFollowUps && v.teaching.points.length === 4 && /AI wrote them/.test(v.teaching.turns[0].text), 'without saved follow-ups the AI writes them, and says so');
    await call('DELETE', `/api/study/questions/${mine.id}`);
    ok(!(await hub()).teachings.some((t: any) => t.studyId === mine.id), 'deleting a question deletes its teaching sessions');
    const choice = await call('POST', '/api/study/questions', { technology: 'Visual', topic: 'Teach', type: 'choice', question: 'Which keyword stops a class being extended?', answer: 'final', choices: ['final', 'static'], correct: 0 });
    ok((await statusOf('POST', `/api/study/questions/${choice.id}/teach`)) === 400, 'multiple-choice questions are not taught');
    await call('DELETE', `/api/study/questions/${choice.id}`);
  } finally {
    await ai.close();
  }
}

async function studyChecks() {
  const file = loadStudyFiles();
  ok(!file.problems.length && file.questions.length > 100, `${file.questions.length} built-in questions load with no problems${file.problems.length ? ': ' + file.problems.join(' | ') : ''}`);
  ok(file.questions.every((q) => q.answer.length > 150 && q.followUps.length >= 2 && q.sources.length && q.keywords.length >= 4 && q.checkedOn), 'each has an answer, follow-ups with answers, sources, keywords and a check date');
  const broken = parseStudyFile('---\ntechnology: T\ntopic: P\n---\n# No id\nsources: [x](https://x.example)\n## Answer\nHi\n# Fenced\nid: fenced\nsources: [x](https://x.example)\n## Answer\nHi\n## Code\n```\n# not a heading\n```\n');
  ok(broken.problems.length === 1 && /bad id/.test(broken.problems[0]) && broken.questions[0].code === '# not a heading', 'a broken question is reported and left out; "#" inside code is not a heading');

  // Search and filters (the same code runs in the browser)
  const { questions } = await call('GET', '/api/study');
  const find = (f: object, progress = {}) => filterStudy(questions, progress, { ...NO_FILTER, ...f });
  ok(find({ text: 'hashmap internally' })[0].id === 'hashmap-internals' && find({ text: 'n+1' })[0].id === 'n-plus-one' && find({ text: '@Transactional' })[0].topic.length > 0 && !find({ text: 'zzqx' }).length, 'search puts the best match first');
  ok(find({ text: 'transactional not working same class' })[0]?.id === 'self-invocation' && find({ text: 'how to fix slow tests' })[0]?.id === 'slow-tests', 'a question typed in plain words finds the right one');
  ok(find({ technology: 'Core Java', topic: 'Collections', difficulty: '3' }).every((q) => q.topic === 'Collections' && q.difficulty === 3) && find({ type: 'scenario' }).every((q) => q.type === 'scenario') && find({ level: 'junior' }).length < questions.length, 'filters combine');

  // Confidence, bookmarks and reviews
  const id = 'hashmap-internals';
  const url = `/api/study/questions/${id}`;
  const mine = async () => (await call('GET', '/api/study')).progress[id];
  ok((await mine()) === undefined, 'a question that was only loaded has no progress');
  ok((await statusOf('PUT', url, { confidence: 'mastered' })) === 400 && (await statusOf('PUT', url, { confidence: 'x' })) === 400 && (await statusOf('POST', `${url}/attempt`, { result: 'x' })) === 400 && (await statusOf('POST', '/api/study/questions/nope/attempt', { result: 'right' })) === 400, '"mastered" cannot be chosen, and bad values and unknown questions are refused');
  await call('PUT', url, { bookmarked: true });
  let p = await call('POST', `${url}/attempt`, { result: 'right' });
  ok(p.confidence === 'learning' && p.passes === 1 && p.dueAt > Date.now() + 2 * 86400000 && p.bookmarked, 'a first pass schedules a review in days, and the bookmark is kept');
  p = await call('POST', `${url}/attempt`, { result: 'right' });
  ok(p.passes === 1 && p.attempts.length === 2 && !p.attempts[1].counted, 'passing again before the review is due does not count towards mastery');
  const later = async () => {
    await stopServer();
    const f = path.join(DATA, 'db.json');
    const db = JSON.parse(fs.readFileSync(f, 'utf8'));
    db.studyprogress[id].dueAt = Date.now() - 1000;
    fs.writeFileSync(f, JSON.stringify(db));
    await startServer();
  };
  await later();
  ok((await mine()).bookmarked && (await mine()).attempts.length === 2, 'progress survives a restart');
  ok(find({ status: 'due' }, { [id]: await mine() }).map((q) => q.id).join() === id, 'the due filter finds it');
  ok((await call('POST', `${url}/attempt`, { result: 'right' })).confidence === 'confident', 'a second pass on a due review gives "confident"');
  await later();
  ok((await call('POST', `${url}/attempt`, { result: 'right' })).confidence === 'mastered', 'a third gives "mastered"');
  p = await call('POST', `${url}/attempt`, { result: 'wrong' });
  ok(p.confidence === 'needs_revision' && p.passes === 0 && p.dueAt < Date.now() + 2 * 86400000, 'a miss takes it away and brings the question back tomorrow');

  // Import
  const imp = (b: object) => call('POST', '/api/study/import', b);
  const csv = '﻿Technology,Topic,Question,Answer,Difficulty,Follow-ups,Sources\r\n'
    + 'Kafka,Basics,"What is a ""partition"", and why does it matter?","It splits a topic, so consumers\ncan share the work.",easy,What is a key? :: It chooses the partition.,https://kafka.apache.org/documentation/\r\n'
    + 'Kafka,Basics,What is a consumer group?,,easy,,\r\n'
    + 'Kafka,Basics,How is ordering kept?,Per partition only.,extreme,,\r\n'
    + 'Kafka,Basics,Is this link safe?,No.,easy,,javascript:alert(1)\r\n'
    + 'Core Java,Collections,How does HashMap work internally?,Copy.,easy,,\r\n'
    + 'Core Java,Collections,Explain how HashMap works internally in Java,Copy.,easy,,\r\n'
    + 'Kafka,Basics,"What is a partition and why does it matter",Again.,easy,,\r\n';
  const dry = await imp({ format: 'csv', text: csv, dryRun: true });
  ok(dry.added === 1 && (await call('GET', '/api/study')).questions.length === questions.length, 'a check of the file saves nothing');
  const r = await imp({ format: 'csv', text: csv });
  ok(r.added === 1 && r.invalid.map((x: any) => x.row).join() === '3,4,5' && /Missing answer/.test(r.invalid[0].errors[0]) && /not a web address/.test(r.invalid[2].errors[0]), 'invalid rows are listed with the reason, including an unsafe link');
  ok(r.duplicates.map((x: any) => `${x.row}:${x.exact}`).join() === '6:true,7:false,8:true', 'exact and close duplicates are found, also inside the file');
  const added = (await call('GET', '/api/study')).questions.find((q: any) => q.origin === 'import');
  ok(added.question === 'What is a "partition", and why does it matter?' && added.answer.includes('\n') && added.followUps[0].answer === 'It chooses the partition.' && added.verification === 'unchecked', 'quotes, line breaks and follow-ups are read, and imports are marked as not checked');
  ok((await imp({ format: 'csv', text: csv })).added === 0, 'importing the same file twice adds nothing');
  const j = await imp({ format: 'json', text: JSON.stringify({ questions: [{ technology: 'Kafka', topic: 'Basics', question: 'What does acks=all guarantee?', answer: 'All in-sync replicas have the record.', verification: 'checked', origin: 'built-in' }, 'text', null] }) });
  const fromJson = (await call('GET', '/api/study')).questions.find((q: any) => /acks/.test(q.question));
  ok(j.added === 1 && j.invalid.length === 2 && fromJson.verification === 'unchecked' && fromJson.origin === 'import', 'JSON works too, and a file cannot claim to be checked');
  ok((await statusOf('POST', '/api/study/import', { format: 'json', text: '{oops' })) === 400 && (await statusOf('POST', '/api/study/import', { format: 'csv', text: 'a,b\n1,2' })) === 400 && (await statusOf('POST', '/api/study/import', { format: 'csv', text: '' })) === 400, 'files that cannot be read are refused');
  ok((await statusOf('DELETE', url)) === 400 && !!(await call('DELETE', `/api/study/questions/${fromJson.id}`)).ok, 'imported questions can be deleted, built-in ones cannot');

  // Interviews
  const start = (questionIds: string[], b = {}) => call('POST', '/api/sessions', { role: 'backend', format: 'drill', mode: 'mock', source: { kind: 'study', questionIds, label: 'Collections' }, ...b });
  ok((await statusOf('POST', '/api/sessions', { role: 'backend', format: 'drill', mode: 'mock', source: { kind: 'study', questionIds: ['nope'] } })) === 400, 'an interview needs at least one known question');
  const before = JSON.stringify((await call('GET', '/api/study')).progress['lru-cache'] || null);
  const demo = await start(['lru-cache']);
  ok(demo.questions.length === 1 && demo.questions[0].prompt === questions.find((q: any) => q.id === 'lru-cache').question && demo.current.generated.by === 'study', 'the interview asks the Study Hub question as it is written');
  const demoEnd = await completeRound(demo.session.id, () => 'I use a LinkedHashMap in access order because it is simple, and the trade-off is locking.');
  const demoP = (await call('GET', '/api/study')).progress['lru-cache'];
  ok(before === 'null' && !!demoEnd.session.feedback && demoP.attempts.length === 1 && !demoP.attempts[0].counted && demoP.confidence === 'not_started', 'a result graded without AI is recorded but does not change confidence');

  let met = true;
  const ai = await fakeAi((t) => {
    if (!/Grade the round/.test(t)) return { action: 'next', text: '' };
    const qid = t.match(/study-[a-z0-9-]+/)![0];
    const points = ['study-knowledge', 'tradeoffs'].map((skill) => ({ skill, met, evidence: 'x' }));
    return { summary: 'ok', signal: 'Lean hire', technical: { score: 3, why: '' }, reasoning: { score: 3, why: '' }, clarity: { score: 3, why: '' }, perQuestion: [{ questionId: qid, points, wentWell: '', modelAnswer: 'm' }], nextActions: [], improvements: met ? [] : [{ skill: 'study-knowledge', questionId: qid, missing: 'Lock order', quote: 'x', steps: ['Read'], drill: 'd' }] };
  });
  const asked = ai.prompts.length;
  const good = await start(['deadlock']);
  ok(ai.prompts.length === asked && good.questions.length === 1, 'starting it needs no AI request');
  await completeRound(good.session.id, () => 'Two threads each hold a lock the other needs. I take locks in a fixed order.');
  let d = (await call('GET', '/api/study')).progress.deadlock;
  ok(d.passes === 1 && d.attempts[0].via === 'interview' && d.attempts[0].counted && d.dueAt > Date.now(), 'a good answer graded by AI counts as a pass');
  met = false;
  const badRound = await start(['deadlock']);
  const badEnd = await completeRound(badRound.session.id, () => 'I am not sure.');
  d = (await call('GET', '/api/study')).progress.deadlock;
  ok(d.confidence === 'needs_revision' && d.passes === 0, 'a missed question needs revision');
  await call('POST', `/api/sessions/${badRound.session.id}/regrade`);
  ok((await call('GET', '/api/study')).progress.deadlock.attempts.length === d.attempts.length, 're-grading does not add a second attempt');
  const item = (await call('GET', '/api/progress')).find((x: any) => badEnd.session.feedback.createdProgressIds.includes(x.id) && x.skill === 'study-knowledge');
  ok(item?.source.kind === 'study' && item.freshAvailable, 'the weakness is on the Progress page with its questions');
  const retest = await call('POST', `/api/progress/${item.id}/start`, { kind: 'retest' });
  ok(retest.questions[0].id === 'study-deadlock', 'and it can be retested there');
  await call('DELETE', `/api/sessions/${retest.session.id}`);
  await ai.close();
  const picked = await start(['deadlock', 'records', 'optional-usage', 'volatile'], { format: 'drill' });
  ok(picked.questions.length === 2 && picked.questions[0].id === 'study-deadlock', 'the question that needs revision is asked first');
  await call('DELETE', `/api/sessions/${picked.session.id}`);
  const normal = await call('POST', '/api/sessions', { role: 'backend', round: 'technical', format: 'round', mode: 'mock' });
  ok(normal.questions.every((q: any) => !q.generated?.studyId), 'Study Hub questions stay out of normal interviews');
  await call('DELETE', `/api/sessions/${normal.session.id}`);

  // Backup
  const backup = await call('GET', '/api/export');
  await call('PUT', url, { confidence: 'not_started' });
  await call('POST', '/api/import', backup);
  const after = await call('GET', '/api/study');
  ok(after.progress[id].confidence === 'needs_revision' && after.questions.some((q: any) => q.id === added.id), 'a backup includes imported questions and progress');
}

async function sourceChecks() {
  const fact = (f = '', ask = '') => ({ fact: f, ask });
  let broken = false;
  let grade: any = {};
  const ai = await fakeAi((p) => {
    if (/STUDY TEXT/.test(p))
      return { terms: ['Load balancer', 'Message queue', 'Read replica'].map((term) => ({ topic: 'Scaling', term, definition: `${term} is a building block that engineers use to keep a large system healthy and responsive.`, example: 'For instance, an online shop could use it to handle a very busy sale day.', exampleSource: 'pdf', question: `When would you add ${term} to a design?`, answer: `I would add ${term} when the measurements show that one machine is no longer enough, because it removes that limit directly. The main trade-off is more operational work, so I would start small, measure the effect, and remove it again if it did not help.`, pages: [1] })) };
    if (/Draft one interview story/.test(p))
      return { stories: [{ n: 0, title: 'Faster reports at Acme', situation: fact('Reports were slow.'), responsibility: fact('', 'Who else worked on it?'), decision: fact(), tradeoffs: fact(), outcome: fact('I made reports 75% faster.', 'How much faster were they?'), tags: ['delivery', 'nonsense'] }] };
    if (/distinct interview question/.test(p)) {
      if (broken) return { questions: [] };
      const n = Number(p.match(/Write (\d+) distinct/)![1]);
      const id = /STUDY NOTES/.test(p) ? 'notes-knowledge' : 'ownership';
      return { questions: Array.from({ length: n }, (_, i) => ({ prompt: `Source question ${i}: how did this part work, and why?`, skills: [{ id, keywords: ['because'] }], difficulty: 2, nudge: 'n', outline: 'o', tags: [], basis: 'b', sourceUrls: [] })) };
    }
    if (/Grade the round/.test(p)) return grade;
    return { action: 'next', text: '' };
  });
  const start = (source: unknown, b = {}) => call('POST', '/api/sessions', { role: 'backend', format: 'round', mode: 'mock', source, ...b });
  const refused = (source: unknown) => statusOf('POST', '/api/sessions', { role: 'backend', format: 'round', mode: 'mock', source });

  // Story drafts
  ok((await statusOf('POST', '/api/stories/from-resume')) === 400 && (await refused({ kind: 'resume' })) === 400, 'story drafts and resume interviews need a resume');
  const mine = await call('POST', '/api/stories', { title: 'My own story' });
  await call('PUT', '/api/resume', { headline: 'Developer', skills: ['Python'], entries: [{ kind: 'job', title: 'Developer', org: 'Acme', points: ['Made reports 40% faster.'] }, { kind: 'project', title: 'Parcel Tracker', points: ['Built a tracker with Kafka.'] }, { kind: 'job', title: 'Intern', points: [] }] });
  const d = await call('POST', '/api/stories/from-resume');
  const st = d.stories.find((x: any) => x.title === 'Faster reports at Acme');
  ok(d.added === 2 && st?.situation === 'Reports were slow.' && st.tags.join() === 'delivery', 'each job or project with details gets a story');
  ok(st.responsibility === '(Fill in: Who else worked on it?)' && st.outcome === '(Fill in: How much faster were they?)', 'missing parts become questions, and a number that is not in the resume is dropped');
  ok(d.stories.some((x: any) => x.title === 'Parcel Tracker' && x.situation === 'Built a tracker with Kafka.'), 'an entry the AI skipped still gets a simple draft');
  ok(d.stories.some((x: any) => x.id === mine.id) && !d.stories.some((x: any) => x.title.startsWith('Example — ') && !x.usedIn.length), 'own stories are kept and untouched examples are removed');
  ok((await statusOf('POST', '/api/stories/from-resume')) === 400 && (await call('GET', '/api/stories')).length === d.stories.length, 'a second run adds no duplicates');

  // Resume interview
  const r = await start({ kind: 'resume' });
  ok(r.session.round === 'project' && r.session.source.kind === 'resume' && r.questions.length === 4 && r.questions.every((q: any) => q.generated.by === 'resume'), 'a resume interview asks only resume questions');
  ok(/RESUME INTERVIEW|resume interview/.test(ai.prompts.find((p) => /Write 4 distinct/.test(p))!) && ai.prompts.some((p) => /Write 4 distinct/.test(p) && /Parcel Tracker/.test(p)), 'the question writer gets the resume');
  await call('DELETE', `/api/sessions/${r.session.id}`);
  const normal = await call('POST', '/api/sessions', { role: 'backend', round: 'project', format: 'round', mode: 'mock' });
  ok(normal.questions.every((q: any) => !q.generated?.source) && !(await call('GET', '/api/questions/generated')).some((q: any) => q.generated?.source), 'resume questions stay out of normal interviews and the question list');
  await call('DELETE', `/api/sessions/${normal.session.id}`);

  // Notes interview
  const f = await call('POST', '/api/notes/folders', { name: 'Interview me' });
  ok((await refused({ kind: 'notes', folderId: f.id })) === 400 && (await refused({ kind: 'notes', folderId: 'nope' })) >= 400 && (await refused({ kind: 'other' })) === 400, 'empty folders, unknown folders and unknown kinds are refused');
  await fetch(`${BASE}/api/notes/folders/${f.id}/pdfs?name=one.pdf`, { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: new Uint8Array(makePdf([{ lines: ['This page is about building blocks of large systems.', 'It explains how large systems stay healthy when many people use them at once.', 'Each part has a cost, and a good design adds only what it needs.'] }])) });
  for (let i = 0; i < 100 && !(await call('GET', `/api/notes/folders/${f.id}`)).docs.every((x: any) => x.status === 'ready'); i++) await new Promise((res) => setTimeout(res, 200));
  const src = { kind: 'notes', folderId: f.id };
  const n = await start(src);
  ok(n.session.round === 'technical' && n.session.source.folderName === 'Interview me' && n.questions.length === 4 && ai.prompts.some((p) => /STUDY NOTES/.test(p) && /Read replica \(one\.pdf, page 1\)/.test(p)), 'a notes interview is written from the notes');
  const q0 = n.questions[0].id;
  grade = { summary: 'ok', signal: 'Lean no hire', technical: { score: 2, why: '' }, reasoning: { score: 2, why: '' }, clarity: { score: 3, why: '' }, perQuestion: [], nextActions: [], improvements: [{ skill: 'notes-knowledge', questionId: q0, missing: 'When not to use it', quote: 'x', steps: ['Practice'], drill: 'd' }] };
  const end = await completeRound(n.session.id, () => 'I would add it when one machine is not enough.');
  const item = (await call('GET', '/api/progress')).find((p: any) => end.session.feedback.createdProgressIds.includes(p.id));
  ok(item?.skill === 'notes-knowledge' && item.source.folderId === f.id && item.freshAvailable, 'the weakness remembers its notes folder');
  const retest = await call('POST', `/api/progress/${item.id}/start`, { kind: 'retest' });
  ok(retest.session.source.folderId === f.id && retest.questions.length === 1 && retest.questions[0].id !== q0 && /STRUGGLED WITH THIS BEFORE/.test(ai.prompts.filter((p) => /distinct interview/.test(p)).at(-1)!), 'a retest asks a new question on the same notes');
  await call('DELETE', `/api/sessions/${retest.session.id}`);
  const again = await call('POST', `/api/sessions/${n.session.id}/retry`, { questionId: q0 });
  ok(again.questions.length === 1 && again.questions[0].id === q0 && again.session.source.kind === 'notes', 'a question can be tried again');
  await call('DELETE', `/api/sessions/${again.session.id}`);
  broken = true;
  const plain = await start(src, { format: 'drill' });
  ok(plain.questions.length === 2 && plain.questions.every((q: any) => /^When would you add/.test(q.prompt)) && plain.session.turns.some((t: any) => /could not write questions/.test(t.text)), 'if the AI fails, the questions in the notes are used and the user is told');
  await call('DELETE', `/api/sessions/${plain.session.id}`);
  await ai.close();
  const demo = await start({ kind: 'resume' });
  ok(demo.questions.length === 4 && demo.questions.some((q: any) => /Parcel Tracker/.test(q.prompt)) && demo.questions.some((q: any) => /Developer at Acme/.test(q.prompt)), 'without AI, a resume interview covers each job and project');
  const demoEnd = await completeRound(demo.session.id, () => 'I built the main part myself because it was the hardest.');
  ok(!!demoEnd.session.feedback, 'and it can be finished and graded');

  await call('DELETE', `/api/notes/folders/${f.id}`);
  const gone = (await call('GET', '/api/progress')).find((p: any) => p.id === item.id);
  ok(!gone.freshAvailable && (await statusOf('POST', `/api/progress/${item.id}/start`, { kind: 'drill' })) === 400 && (await call('GET', '/api/practice-next')).item?.id !== item.id, 'after the notes are deleted, their skill is not offered any more');
  await call('DELETE', '/api/resume');
}

const SOLUTIONS: Record<string, { python: string; javascript: string }> = {
  'code-two-sum': {
    python: 'class Solution:\n    def twoSum(self, n, t):\n        m = {}\n        for i, x in enumerate(n):\n            if t - x in m: return [m[t - x], i]\n            m[x] = i\n',
    javascript: 'class Solution { twoSum(n, t) { const m = new Map(); for (let i = 0; i < n.length; i++) { if (m.has(t - n[i])) return [m.get(t - n[i]), i]; m.set(n[i], i); } } }',
  },
  'code-palindrome': {
    python: 'class Solution:\n    def isPalindrome(self, s):\n        a = [c.lower() for c in s if c.isalnum()]\n        return a == a[::-1]\n',
    javascript: 'class Solution { isPalindrome(s) { const a = s.toLowerCase().replace(/[^a-z0-9]/g, ""); return a === [...a].reverse().join(""); } }',
  },
  'code-brackets': {
    python: 'class Solution:\n    def isValid(self, s):\n        st = []\n        for c in s:\n            if c in "([{": st.append(c)\n            elif not st or st.pop() + c not in ("()", "[]", "{}"): return False\n        return not st\n',
    javascript: 'class Solution { isValid(s) { const st = []; for (const c of s) { if ("([{".includes(c)) st.push(c); else if (!["()", "[]", "{}"].includes(st.pop() + c)) return false; } return !st.length; } }',
  },
  'code-first-unique': {
    python: 'class Solution:\n    def firstUnique(self, s):\n        return next((i for i, c in enumerate(s) if s.count(c) == 1), -1)\n',
    javascript: 'class Solution { firstUnique(s) { return [...s].findIndex((c) => s.indexOf(c) === s.lastIndexOf(c)); } }',
  },
  'code-second-largest': {
    python: 'class Solution:\n    def secondLargest(self, n):\n        a = sorted(set(n))\n        return a[-2] if len(a) > 1 else -1\n',
    javascript: 'class Solution { secondLargest(n) { let a = -1, b = -1; for (const x of n) { if (x > a) { b = a; a = x; } else if (x < a && x > b) b = x; } return b; } }',
  },
  'code-chunk-words': {
    python: 'class Solution:\n    def chunk(self, w, size, overlap):\n        out, i = [], 0\n        while i < len(w):\n            out.append(w[i:i + size])\n            if i + size >= len(w): break\n            i += size - overlap\n        return out\n',
    javascript: 'class Solution { chunk(w, size, o) { const out = []; for (let i = 0; i < w.length; i += size - o) { out.push(w.slice(i, i + size)); if (i + size >= w.length) break; } return out; } }',
  },
  'code-top-similar': {
    python: 'import math\nclass Solution:\n    def topSimilar(self, q, docs, k):\n        def sim(d):\n            n = math.sqrt(sum(x * x for x in q) * sum(x * x for x in d))\n            return sum(a * b for a, b in zip(q, d)) / n if n else 0\n        return sorted(range(len(docs)), key=lambda i: (-sim(docs[i]), i))[:k]\n',
    javascript: 'class Solution { topSimilar(q, docs, k) { const len = (v) => Math.hypot(...v); const sim = (d) => (len(q) * len(d) ? d.reduce((s, x, i) => s + x * q[i], 0) / (len(q) * len(d)) : 0); return docs.map((d, i) => [sim(d), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, k).map((x) => x[1]); } }',
  },
};

async function roleChecks() {
  for (const [id, code] of Object.entries(SOLUTIONS))
    for (const language of ['python', 'javascript'] as const) {
      const r = await call('POST', '/api/code/run', { problemId: id, language, code: code[language] });
      const starter = await call('POST', '/api/code/run', { problemId: id, language, code: language === 'python' ? code.python.replace(/return .*/g, 'return None') : 'class Solution {}' });
      ok(r.ok && r.total >= 5 && !starter.ok, `${id}: a correct ${language} solution passes ${r.passed}/${r.total}, a wrong one fails`);
    }

  const start = (b: any) => call('POST', '/api/sessions', { format: 'round', mode: 'mock', fresh: false, ...b });
  for (const [role, rounds] of [['fresher', ['recruiter', 'coding', 'technical', 'project', 'behavioral']], ['ai', ['recruiter', 'coding', 'technical', 'system_design', 'project', 'behavioral']]] as const)
    for (const round of rounds) {
      const v = await start({ role, round });
      const right = v.questions.every((q: any) => (role === 'fresher' ? /^(fr-|code-)/.test(q.id) : !/^fr-|^tech-/.test(q.id)));
      ok(right && v.session.plan.length >= 1 && new Set(v.session.plan).size === v.session.plan.length, `${role}/${round}: ${v.questions.map((q: any) => q.id).join(', ')}`);
      await call('DELETE', `/api/sessions/${v.session.id}`);
    }
  ok((await statusOf('POST', '/api/sessions', { role: 'fresher', round: 'system_design' })) === 400, 'a fresher has no system design round');
  ok((await statusOf('POST', '/api/sessions', { role: 'fresher', round: 'nonsense' })) === 400, 'an unknown round is rejected');
  ok(!(await call('GET', '/api/loops/default/fresher')).includes('system_design'), 'the fresher loop leaves out system design');

  await call('PUT', '/api/settings', { customRole: { title: '' } });
  ok((await statusOf('POST', '/api/sessions', { role: 'custom', round: 'technical' })) === 400, 'a custom role must be described first');
  ok((await statusOf('POST', '/api/resume/suggest-role', {})) === 400, 'a suggestion needs a resume');
  const st = await call('PUT', '/api/settings', { role: 'custom', customRole: { title: '  Data   Analyst ', level: 'wizard', skills: ['SQL', 'SQL', '', 5, 'Power BI'] } });
  ok(JSON.stringify(st.settings.customRole) === JSON.stringify({ title: 'Data Analyst', level: 'mid', skills: ['SQL', 'Power BI'] }), 'a custom role is cleaned before saving');
  const demo = await start({ role: 'custom', round: 'technical' });
  ok(demo.session.turns.some((t: any) => /need an AI provider/.test(t.text)), 'without AI, a custom role explains that general questions are used');
  await call('DELETE', `/api/sessions/${demo.session.id}`);

  let grade: any = null;
  const ai = await fakeAi((p) => {
    if (/Name the job this person/.test(p)) return { title: 'Python Developer', level: 'junior', skills: ['Python', 'SQL'] };
    if (/distinct interview question/.test(p)) {
      const n = Number(p.match(/Write (\d+) distinct/)![1]);
      return { questions: Array.from({ length: n }, (_, i) => ({ prompt: `Generated question ${i} about dashboards for analysts?`, skills: [{ id: 'role-knowledge', keywords: ['sql'] }, { id: 'java-nonsense' }], difficulty: 2, nudge: 'n', outline: 'o', tags: [], basis: 'b', sourceUrls: [] })) };
    }
    if (/Grade the round/.test(p)) return grade;
    return { action: 'next', text: '' };
  });
  grade = { summary: 'ok', signal: 'Lean hire', technical: { score: 3, why: '' }, reasoning: { score: 3, why: '' }, clarity: { score: 3, why: '' }, perQuestion: [], nextActions: [], improvements: [{ skill: 'role-knowledge', questionId: '', missing: 'Depth on joins', quote: 'x', steps: ['Practice'], drill: 'd' }] };
  await call('PUT', '/api/settings', { customRole: { title: 'Data Analyst', level: 'fresher', skills: ['SQL', 'Power BI'] } });
  const c = await start({ role: 'custom', round: 'technical' });
  const asked = ai.prompts.at(-1)!;
  ok(c.questions.length === 3 && c.questions.every((q: any) => /dashboards/.test(q.prompt) && q.generated.roleTitle === 'Data Analyst'), 'technical questions are written for the custom role');
  ok(/THE JOB: Data Analyst/.test(asked) && /Power BI/.test(asked) && /first job/.test(asked), 'the question writer gets the job, its skills and the level');
  const cEnd = await completeRound(c.session.id, () => 'I would join the two tables and check the totals.');
  ok(/THE JOB: Data Analyst/.test(ai.prompts.at(-1)!) && /Do not expect production experience/.test(ai.prompts.at(-1)!), 'grading uses the level');
  const item = (await call('GET', '/api/progress')).find((p: any) => cEnd.session.feedback.createdProgressIds.includes(p.id));
  ok(item?.customRole?.title === 'Data Analyst', 'the weakness is saved under the custom role');
  await call('PUT', '/api/settings', { customRole: { title: 'Nurse', level: 'mid', skills: [] } });
  const d = await call('POST', `/api/progress/${item.id}/start`, { kind: 'drill' });
  ok(d.session.customRole.title === 'Data Analyst' && d.questions.every((q: any) => q.generated?.roleTitle === 'Data Analyst'), 'a later drill keeps the role it came from, even after the role changed');
  await call('DELETE', `/api/sessions/${d.session.id}`);
  const n = await start({ role: 'custom', round: 'behavioral' });
  ok(n.questions.every((q: any) => !q.generated), 'questions written for one custom role are not used for another');
  await call('DELETE', `/api/sessions/${n.session.id}`);
  const lp = await call('POST', '/api/loops', { role: 'custom', mode: 'mock' });
  ok(lp.customRole.title === 'Nurse' && lp.rounds.length >= 4, 'a loop remembers its custom role');
  await call('DELETE', `/api/loops/${lp.id}`);

  await call('PUT', '/api/resume', { headline: 'Developer', skills: ['Python'], entries: [{ kind: 'job', title: 'Developer', org: 'Acme', points: ['Wrote reports in Python.'] }] });
  const sug = await call('POST', '/api/resume/suggest-role');
  ok(sug.title === 'Python Developer' && sug.level === 'junior' && /Wrote reports in Python/.test(ai.prompts.at(-1)!), 'the resume suggests a role');
  const before = ai.prompts.length;
  ai.mangle = [(j) => `${j}} I hope {this} helps.`];
  ok((await call('POST', '/api/resume/suggest-role')).title === 'Python Developer' && ai.prompts.length === before + 1, 'extra text after the AI reply is ignored');
  ai.mangle = [(j) => j.replace('"Python Developer",', '"Python Developer"},')];
  ok((await call('POST', '/api/resume/suggest-role')).level === 'junior' && ai.prompts.length === before + 2, 'a reply that closes too early is read to its end');
  ai.mangle = [(j) => j.slice(0, 20)];
  ok((await call('POST', '/api/resume/suggest-role')).title === 'Python Developer' && ai.prompts.length === before + 4, 'an unreadable reply is asked for once more');
  await call('DELETE', '/api/resume');
  await ai.close();
  await call('PUT', '/api/settings', { role: 'backend', interviewDate: '' });
}

async function quizChecks() {
  let verdict: string = 'right';
  let slow = 0;
  const names = ['Load balancer', 'Message queue', 'Read replica', 'Circuit breaker (CB)', 'Rate limiter', 'Service mesh'];
  const ai = await fakeAi(async (p) => {
    if (/STUDY TEXT/.test(p))
      return { terms: names.map((term, i) => ({ topic: i < 3 ? 'Scaling' : 'Resilience', term, definition: `${term} is a building block that engineers use to keep a large system healthy and responsive.`, example: 'For instance, an online shop could use it to handle a very busy sale day.', exampleSource: 'pdf', question: `When would you add ${term} to a design?`, answer: `I would add ${term} when measurements show that the system needs it, because every new part also has to be run and monitored. The main trade-off is extra operational work against better behavior under load. I would start small, measure the effect, and remove it again if the benefit did not justify the cost of running it.`, pages: [1] })) };
    if (/Write one quiz question for each note/.test(p)) {
      const kinds = [...p.matchAll(/^(\d+)\. \[(choice|short)\] (.+)$/gm)];
      return { questions: kinds.map(([, n, kind, term]) => ({ n: Number(n), question: `In which situation does ${term.slice(0, 4)}… help the most?`, ...(kind === 'choice' ? { correct: `RIGHT ${term}`, wrong: ['Wrong one', 'Wrong two', 'Wrong three'] } : { answer: `SECRET ${term}` }), explanation: `BECAUSE ${term}` })) };
    }
    if (/Grade the learner/.test(p)) {
      if (slow) await new Promise((r) => setTimeout(r, slow));
      return { verdict, feedback: 'You named the main idea.' };
    }
    return {};
  });
  const f = await call('POST', '/api/notes/folders', { name: 'Quiz me' });
  ok((await statusOf('POST', `/api/notes/folders/${f.id}/quiz`, { count: 5 })) === 400, 'a folder without notes has no quiz');
  const up = (name: string, line: string) =>
    fetch(`${BASE}/api/notes/folders/${f.id}/pdfs?name=${name}`, { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: new Uint8Array(makePdf([{ lines: [line, 'It explains how large systems stay healthy when many people use them at once.', 'Each part has a cost, and a good design adds only what it needs.'] }])) });
  await up('one.pdf', 'This page is about building blocks of large systems.');
  await up('two.pdf', 'This second page repeats the same building blocks.');
  let v: any;
  for (let i = 0; i < 100; i++) {
    v = await call('GET', `/api/notes/folders/${f.id}`);
    if (v.docs.length === 2 && v.docs.every((d: any) => d.status === 'ready')) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  const quizUrl = `/api/notes/folders/${f.id}/quiz`;
  let info = await call('GET', quizUrl);
  ok(v.docs.length === 2 && info.terms === 6 && info.due === 0 && !info.current, 'the same term in two PDFs is asked once');

  const answer = (q: any, quiz: any, b: any) => call('POST', `/api/quizzes/${quiz.id}/questions/${q.id}/answer`, b);
  let quiz = await call('POST', quizUrl, { count: 5 });
  const kinds = quiz.questions.map((q: any) => q.type);
  ok(quiz.questions.length === 5 && kinds.filter((k: string) => k === 'choice').length === 3 && kinds.filter((k: string) => k === 'short').length === 2, `both kinds of questions: ${kinds.join(', ')}`);
  ok(!/RIGHT.*correct|SECRET|BECAUSE|"correct"/.test(JSON.stringify(quiz).replace(/"options":\[[^\]]*\]/g, '')), 'solutions are not sent before the question is answered');
  const c1 = quiz.questions.find((q: any) => q.type === 'choice');
  ok((await statusOf('POST', `/api/quizzes/${quiz.id}/questions/${c1.id}/answer`, { choice: 9 })) === 400, 'an option that does not exist is rejected');
  const right = (q: any) => q.options.findIndex((o: string) => o.startsWith('RIGHT'));
  quiz = await answer(c1, quiz, { choice: right(c1) });
  let a = quiz.questions.find((q: any) => q.id === c1.id);
  ok(a.result.verdict === 'right' && a.explanation.startsWith('BECAUSE') && a.term, 'a right choice is marked, with the explanation');
  quiz = await answer(c1, quiz, { choice: (right(c1) + 1) % 4 });
  ok(quiz.questions.find((q: any) => q.id === c1.id).result.verdict === 'right', 'answering twice changes nothing');

  const c2 = quiz.questions.filter((q: any) => q.type === 'choice')[1];
  quiz = await answer(c2, quiz, { choice: (right(c2) + 1) % 4 });
  const [s1, s2] = quiz.questions.filter((q: any) => q.type === 'short');
  ok((await statusOf('POST', `/api/quizzes/${quiz.id}/questions/${s1.id}/answer`, { text: '  ' })) === 400, 'an empty answer is rejected');
  ai.fail = true;
  ok((await statusOf('POST', `/api/quizzes/${quiz.id}/questions/${s1.id}/answer`, { text: 'my answer' })) === 400, 'when the AI fails, the answer is not marked wrong');
  ai.fail = false;
  verdict = 'partly';
  slow = 400;
  const [x1, x2] = await Promise.all([answer(s1, quiz, { text: 'It spreads """ the load.' }), answer(s2, quiz, { skip: true })]);
  slow = 0;
  quiz = await call('GET', `/api/quizzes/${quiz.id}`);
  a = quiz.questions.find((q: any) => q.id === s1.id);
  ok(a.result.verdict === 'partly' && a.result.feedback && a.answer.startsWith('SECRET') && quiz.questions.find((q: any) => q.id === s2.id).result.skipped && x1 && x2, 'two answers at the same time are both kept');
  const prompt = ai.prompts.find((p) => /Grade the learner/.test(p) && /spreads/.test(p))!;
  ok(prompt.includes(`spreads ${"'".repeat(3)} the load`) , 'an answer cannot break out of its quotes');
  info = await call('GET', quizUrl);
  ok(info.current?.id === quiz.id && info.scheduled === 3 && info.due === 0, `missed terms are scheduled: ${info.scheduled}`);
  const tomorrow = (info.nextDueAt - Date.now()) / 86400000;
  ok(tomorrow > 0.9 && tomorrow < 1.1, 'the first review is tomorrow');

  await stopServer();
  await startServer();
  ok((await call('GET', quizUrl)).current?.questions.filter((q: any) => q.result).length === 4, 'an unfinished quiz survives a restart');
  const last = quiz.questions.find((q: any) => !q.result);
  quiz = await answer(last, quiz, { choice: right(last) });
  info = await call('GET', quizUrl);
  ok(quiz.finishedAt && !info.current && info.history[0].right === 2 && info.history[0].partly === 1 && info.history[0].answered === 5, 'the last answer ends the quiz and saves the score');
  ok((await statusOf('POST', quizUrl, { review: true })) === 400, 'nothing to review before it is due');
  const again = await call('POST', quizUrl, { missedFrom: quiz.id });
  ok(again.questions.length === 3, 'missed terms can be practiced straight away');
  for (const q of again.questions) await answer(q, again, q.type === 'choice' ? { choice: right(q) } : { skip: true });

  // Move the reviews into the past, as if days had gone by.
  const age = async () => {
    const data = await (await fetch(BASE + '/api/export')).json();
    for (const d of Object.values<any>(data.notes)) for (const t of d.terms) if (t.quiz?.dueAt) t.quiz.dueAt = Date.now() - 1000;
    await call('POST', '/api/import', data);
  };
  const boxes = async () => (await call('GET', `/api/notes/folders/${f.id}`)).docs.flatMap((d: any) => d.terms).filter((t: any) => t.quiz?.dueAt).map((t: any) => t.quiz);
  ok((await boxes()).every((b: any) => b.box === 0), 'extra practice before the due date does not move the schedule');
  await age();
  ok((await call('GET', '/api/notes/folders')).find((x: any) => x.id === f.id).due === 3, 'due terms are counted on the folder');
  verdict = 'right';
  const days: number[] = [];
  for (let i = 0; i < 6; i++) {
    const r = await call('POST', quizUrl, { review: true });
    for (const q of r.questions) await answer(q, r, q.type === 'choice' ? { choice: right(q) } : { text: 'A good answer.' });
    const b = await boxes();
    days.push(b.length ? Math.round((b[0].dueAt - Date.now()) / 86400000) : 0);
    await age();
  }
  ok(days.join() === '3,7,14,30,60,0', `reviews after each pass: ${days.join(', ')} days, then done`);

  // A rewrite keeps the review schedule.
  let z = await call('POST', quizUrl, { count: 1 });
  await answer(z.questions[0], z, { skip: true });
  const docId = z.questions[0].docId;
  await call('POST', `/api/notes/pdfs/${docId}/rewrite`);
  for (let i = 0; i < 60 && (await call('GET', `/api/notes/folders/${f.id}`)).docs.some((d: any) => d.status !== 'ready'); i++) await new Promise((r) => setTimeout(r, 200));
  ok((await call('GET', quizUrl)).scheduled === 1, 'rewriting the notes keeps the review schedule');

  // Without an AI provider.
  await ai.close();
  z = await call('POST', quizUrl, { count: 20, docId });
  ok(z.questions.length === 6 && z.questions.every((q: any) => q.type === 'choice' && q.options.length === 4 && new Set(q.options).size === 4), 'without AI, a quiz is made from the definitions');
  const leaks = z.questions.filter((q: any) => names.some((n) => new RegExp(n.replace(/ \(.*/, ''), 'i').test(q.prompt)));
  ok(!leaks.length, 'the description does not give the term away');
  await call('POST', `/api/quizzes/${z.id}/finish`);
  ok((await statusOf('POST', `/api/quizzes/${z.id}/questions/${z.questions[0].id}/answer`, { choice: 0 })) === 400, 'a quiz that was ended takes no more answers');
  await call('DELETE', `/api/notes/folders/${f.id}`);
  ok((await statusOf('GET', `/api/quizzes/${z.id}`)) === 400, 'deleting the folder deletes its quizzes');
}

async function main() {
  await startServer();
  await call('PUT', '/api/settings', { forceDemo: true });
  SKILLS = await call('GET', '/api/skills');
  const status = await call('GET', '/api/status');
  console.log(`AI status: ${status.ai.active} (${status.ai.detail})`);

  // Saving review questions to the Study Hub, and deleting unfinished sessions.
  console.log('\nSave to Study Hub and delete sessions');
  {
    const v = await call('POST', '/api/sessions', { role: 'backend', round: 'technical', format: 'drill', mode: 'mock' });
    const sid = v.session.id;
    const list = await call('GET', '/api/sessions');
    ok(list.find((x: any) => x.id === sid)?.stale === false, 'a fresh unfinished session is not flagged as abandoned');
    const done = await completeRound(sid, () => 'I would use a transaction because it keeps the data consistent, and the trade-off is locking.');
    const fb = done.session.feedback;
    const withModel = fb.perQuestion.filter((q: any) => q.modelAnswer);
    ok(withModel.length > 0, 'the review has questions with model answers');
    const first = await call('POST', `/api/sessions/${sid}/save-to-study`, { questionIds: [withModel[0].questionId] });
    ok(first.added === 1, 'one question is saved');
    const again = await call('POST', `/api/sessions/${sid}/save-to-study`, {});
    ok(again.added === withModel.length - 1, 'saving all skips the one already saved');
    ok(Object.keys(await call('GET', `/api/sessions/${sid}/saved`)).length === withModel.length, 'the review knows what is saved');
    const hub = await call('GET', '/api/study');
    const mock = hub.questions.filter((q: any) => q.origin === 'mock');
    ok(mock.length === withModel.length && mock.every((q: any) => q.technology === 'Mock interview questions' && q.topic && q.answer), 'saved questions sit under "Mock interview questions" with a topic');
    await call('DELETE', `/api/study/questions/${mock[0].id}`);
    await call('DELETE', `/api/sessions/${sid}`);
    const u = await call('POST', '/api/sessions', { role: 'backend', round: 'technical', format: 'drill', mode: 'mock' });
    await call('DELETE', `/api/sessions/${u.session.id}`);
    ok(!(await call('GET', '/api/sessions')).some((x: any) => x.id === u.session.id), 'an unfinished session can be deleted');
  }

  // 1. Each role starts each round with relevant questions.
  console.log('\n1. Every role × round starts with a relevant question');
  const ROUNDS: Record<string, string[]> = {
    backend: ['recruiter', 'coding', 'technical', 'system_design', 'project', 'behavioral'],
    sde2: ['recruiter', 'coding', 'technical', 'system_design', 'project', 'behavioral'],
    fde: ['recruiter', 'coding', 'technical', 'customer', 'system_design', 'project', 'behavioral'],
  };
  for (const [role, rounds] of Object.entries(ROUNDS)) {
    for (const round of rounds) {
      const v = await call('POST', '/api/sessions', { role, round, format: 'round', mode: 'mock' });
      const q = v.session.turns.find((t: any) => t.kind === 'question');
      const extra = round === 'coding' ? !!v.problem : round === 'customer' ? !!v.brief && v.session.plan.length === 4 : true;
      ok(q && v.session.round === round && v.session.plan.length > 0 && extra, `${role}/${round}: "${q.text.slice(0, 70)}…" (${v.session.plan.length} q)`);
      await call('DELETE', `/api/sessions/${v.session.id}`);
    }
  }
  const fdeJd = await call('POST', '/api/sessions', {
    role: 'fde', round: 'technical', format: 'round', mode: 'mock',
    jd: 'Forward Deployed Engineer. Build LLM and RAG solutions with Azure OpenAI for enterprise customers; OAuth/SSO integrations.',
  });
  ok(fdeJd.session.plan.some((id: string) => id.startsWith('fde-rag') || id.startsWith('fde-llm')), `FDE + AI-heavy JD includes an Applied AI question (${fdeJd.session.plan.join(', ')})`);
  await call('DELETE', `/api/sessions/${fdeJd.session.id}`);

  // 2. Mock mode: no feedback until end; follow-ups happen.
  console.log('\n2. Mock mode holds feedback until the end; follow-ups probe unsupported claims');
  let m = await call('POST', '/api/sessions', { role: 'backend', round: 'project', format: 'round', mode: 'mock' });
  const mid = m.session.id;
  m = await call('POST', `/api/sessions/${mid}/answer`, { text: 'I improved the scheduler performance by 40% and made it much more scalable.' });
  const fu = m.session.turns[m.session.turns.length - 1];
  ok(fu.kind === 'followup' && /measure|baseline|know/i.test(fu.text), `unsupported claim triggers evidence follow-up: "${fu.text.slice(0, 90)}"`);
  ok(!m.session.feedback && !m.session.turns.some((t: any) => t.who === 'coach'), 'no feedback or coach notes during a mock round');
  const mEnd = await completeRound(mid, () => 'We used Quartz. It worked fine.');
  ok(!!mEnd.session.feedback && mEnd.session.status === 'completed', `feedback produced at end: ${mEnd.session.feedback.signal}, ${mEnd.session.feedback.improvements.length} improvement(s)`);
  ok(mEnd.session.feedback.improvements.every((i: any) => i.quote && i.drill && i.missing), 'each improvement has quote, what was missing, and a drill');

  // 3. Coaching mode records hints, gates explanation behind a retry.
  console.log('\n3. Coaching mode records hint types and requires a retry before the explanation');
  let c = await call('POST', '/api/sessions', { role: 'sde2', round: 'coding', format: 'round', mode: 'coaching' });
  const cid = c.session.id;
  c = await call('POST', `/api/sessions/${cid}/answer`, { text: 'Can the input be empty? I assume ASCII.' });
  ok(c.session.turns.some((t: any) => t.who === 'coach' && t.kind === 'coach_note'), 'coach note after an answer in coaching mode');
  for (let i = 0; i < 3; i++) c = await call('POST', `/api/sessions/${cid}/hint`);
  c = await call('POST', `/api/sessions/${cid}/hint`); // level 4 without retry → refused
  ok(c.session.hints.length === 3 && /try once more/i.test(c.session.turns.at(-1).text), 'explanation withheld until the candidate retries');
  c = await call('POST', `/api/sessions/${cid}/answer`, { text: 'Retry: I would use the approach from the hint.' });
  c = await call('POST', `/api/sessions/${cid}/hint`);
  const kinds = c.session.hints.map((h: any) => h.kind).join(',');
  ok(kinds === 'nudge,pattern,strategy,explanation', `hint ladder recorded: ${kinds}`);
  ok(c.session.hints.some((h: any) => h.namedPattern) && c.session.hints.some((h: any) => h.gaveStrategy), 'records that the coach named the pattern and supplied the strategy');
  const refused = (sid: string, action: string, body?: unknown) => call('POST', `/api/sessions/${sid}/${action}`, body).then(() => false, () => true);
  c = await call('POST', `/api/sessions/${cid}/pause`, { draft: 'half an answer' });
  const pausedAt = c.session.pausedAt;
  ok(!!pausedAt && await refused(cid, 'answer', { text: 'x' }) && await refused(cid, 'hint') && await refused(cid, 'next'), 'a paused session takes no answers, hints or next question');
  await new Promise((r) => setTimeout(r, 300));
  c = await call('POST', `/api/sessions/${cid}/pause`, { draft: 'half an answer, more' });
  ok(c.session.pausedAt === pausedAt, 'pausing again keeps the original pause time');
  c = await call('GET', `/api/sessions/${cid}`);
  ok(c.session.pausedDraft === 'half an answer, more' && activeMs(c.session, Date.now()) === pausedAt - c.session.startedAt, 'reload keeps the unsent answer and a frozen clock');
  c = await call('POST', `/api/sessions/${cid}/resume`);
  const pausedMs = c.session.pausedMs;
  ok(!c.session.pausedAt && pausedMs >= 300, 'resume leaves the break out of the time');
  c = await call('POST', `/api/sessions/${cid}/resume`);
  ok(c.session.pausedMs === pausedMs, 'resuming twice adds nothing');
  const strict = await call('POST', '/api/sessions', { role: 'sde2', round: 'technical', format: 'drill', mode: 'mock' });
  ok(await refused(strict.session.id, 'pause'), 'mock mode cannot be paused');
  await call('DELETE', `/api/sessions/${strict.session.id}`);
  const cEnd = await completeRound(cid, () => 'Done.');
  ok(/named the DSA pattern/.test(cEnd.session.feedback.helpSummary), `review shows help: "${cEnd.session.feedback.helpSummary}"`);

  // 4. Java code runner.
  console.log('\n4. Java editor: compile and run tests');
  const good = `import java.util.*;\nclass Solution {\n  public int lengthOfLongestSubstring(String s) {\n    Map<Character,Integer> last = new HashMap<>(); int best = 0, left = 0;\n    for (int r = 0; r < s.length(); r++) { Character ch = s.charAt(r); if (last.containsKey(ch)) left = Math.max(left, last.get(ch) + 1); last.put(ch, r); best = Math.max(best, r - left + 1); }\n    return best;\n  }\n}\n`;
  const run1 = await call('POST', '/api/code/run', { problemId: 'code-longest-substring', code: good });
  ok(run1.ok && run1.passed === run1.total && run1.total > 0, `correct solution passes ${run1.passed}/${run1.total}`);
  const run2 = await call('POST', '/api/code/run', { problemId: 'code-longest-substring', code: good.replace('Math.max(left, last.get(ch) + 1)', 'last.get(ch) + 1') });
  ok(run2.compiled && !run2.ok, `buggy solution fails some tests (${run2.passed}/${run2.total})`);
  const run3 = await call('POST', '/api/code/run', { problemId: 'code-longest-substring', code: 'class Solution { int x( }' });
  ok(!run3.compiled, 'compile error is reported');

  // 5. Text-only full round → progress item, survives reload.
  console.log('\n5. Text fallback completes a full round; feedback creates progress items that survive a restart');
  const t = await call('POST', '/api/sessions', { role: 'backend', round: 'technical', format: 'round', mode: 'mock' });
  const tEnd = await completeRound(t.session.id, () => 'I would look at it and fix the issue, it depends on the situation.');
  const created = tEnd.session.feedback.createdProgressIds;
  ok(tEnd.session.turns.filter((x: any) => x.who === 'candidate').length >= t.session.plan.length, `all ${t.session.plan.length} questions answered by text`);
  ok(created.length > 0, `${created.length} progress item(s) created`);
  await stopServer();
  await startServer();
  const progress = await call('GET', '/api/progress');
  const item = progress.find((p: any) => p.id === created[0]);
  ok(!!item, `progress item "${item?.skillLabel}" survives a server restart`);
  const upd = await call('PUT', `/api/progress/${item.id}`, { status: 'ready_for_retest', notes: 'Lead with the timeout + retry policy.' });
  ok(upd.status === 'ready_for_retest' && upd.notes.startsWith('Lead'), 'status and notes are editable');

  // 6. Fresh retest → verified independent pass.
  console.log('\n6. Fresh retest records an independent pass when the rubric is met without hints');
  const r = await call('POST', `/api/progress/${item.id}/start`, { kind: 'retest' });
  const repeated = item.usedQuestionIds.some((q: string) => r.session.plan.includes(q));
  ok(repeated ? !item.freshAvailable && /comes back/.test(r.session.turns[0].text) : true, `retest uses a fresh question, or says that one comes back (${r.session.plan[0]}; used: ${item.usedQuestionIds.join(', ')})`);
  ok(r.questions[0].skills.includes(item.skill), 'the retest question tests the weak skill');
  ok(r.session.mode === 'mock' && r.session.isRetest, 'retest runs in mock mode');
  const rEnd = await completeRound(r.session.id, (v) => strongAnswer([item.skill, ...(v.current?.rubric ? Object.keys(SKILLS).filter((k) => v.current.rubric.includes(SKILLS[k].label)) : [])]));
  const ro = rEnd.session.feedback.retestOutcome;
  ok(ro?.passed && ro?.independent, `retest outcome: ${ro?.reason}`);
  const after = (await call('GET', '/api/progress')).find((p: any) => p.id === item.id);
  ok(after.verified.some((v: any) => v.passed && v.independent), 'verified independent pass stored on the item');
  ok(after.status === 'ready_for_retest', 'self-assessed status kept separate (unchanged)');
  ok(after.srBox === 1 && !after.due && after.dueAt > Date.now() + 2 * 86400000, `spaced repetition: independent pass moves the skill to box 1, next review ${new Date(after.dueAt).toLocaleDateString()}`);
  // A retest with a hint must not count as independent.
  const r2 = await call('POST', `/api/progress/${item.id}/start`, { kind: 'drill' });
  await call('POST', `/api/sessions/${r2.session.id}/hint`);
  const r2End = await completeRound(r2.session.id, (v) => strongAnswer([item.skill]));
  ok(r2End.session.feedback.retestOutcome && !r2End.session.feedback.retestOutcome.independent, 'a drill with hints is recorded as not independent');

  // 7. Practice next.
  console.log('\n7. Practice next picks a weakness, weighted by JD + interview date');
  await call('PUT', '/api/settings', { role: 'backend', jd: 'Senior Java engineer: PostgreSQL, transactions, Spring Boot', interviewDate: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10) });
  const pn = await call('GET', '/api/practice-next');
  ok(pn.action && pn.round && pn.reason, `practice next: ${pn.action} — ${pn.reason}`);
  const pns = await call('POST', '/api/practice-next/start');
  ok(pns.session.format === 'drill' && pns.session.durationMin === 15, '15-minute drill started from Practice next');
  await call('DELETE', `/api/sessions/${pns.session.id}`);

  // 8. Multi-round loop resumes in the right place.
  console.log('\n8. Multi-round loop resumes in the right place across restarts');
  const loop = await call('POST', '/api/loops', { role: 'fde', mode: 'mock', rounds: ['recruiter', 'customer', 'behavioral'] });
  const l1 = await call('POST', `/api/loops/${loop.id}/continue`);
  ok(l1.session.round === 'recruiter', 'loop starts at round 1 (recruiter)');
  await call('POST', `/api/sessions/${l1.session.id}/answer`, { text: 'I have about five years in Java backend work, most recently on a scheduling service.' });
  const before = await call('GET', `/api/sessions/${l1.session.id}`);
  await stopServer();
  await startServer();
  const l1b = await call('POST', `/api/loops/${loop.id}/continue`);
  ok(l1b.session.id === l1.session.id && l1b.session.turns.length === before.session.turns.length, 'mid-round resume returns the same session with its transcript');
  await completeRound(l1.session.id, () => 'Answer.');
  // Reorder: move behavioral before customer, then skip customer.
  let lp = (await call('GET', '/api/loops')).find((x: any) => x.id === loop.id);
  lp = await call('PUT', `/api/loops/${loop.id}`, { rounds: [lp.rounds[0], lp.rounds[2], { ...lp.rounds[1], status: 'skipped' }] });
  const l2 = await call('POST', `/api/loops/${loop.id}/continue`);
  ok(l2.session.round === 'behavioral', 'after reorder + skip, the loop continues with behavioral');
  await completeRound(l2.session.id, () => 'Answer.');
  lp = (await call('GET', '/api/loops')).find((x: any) => x.id === loop.id);
  ok(lp.status === 'completed' && lp.rounds.map((x: any) => x.status).join(',') === 'done,done,skipped', `loop complete: ${lp.rounds.map((x: any) => `${x.round}=${x.status}`).join(', ')}`);

  // 9. Grading fairness: partial rounds, closing stage, full answers saved.
  console.log('\n9. Partial rounds are provisional; unreached closing is not criticised; full answers saved');
  const pr = await call('POST', '/api/sessions', { role: 'backend', round: 'technical', format: 'round', mode: 'mock' });
  const longAnswer = 'It depends. I would look into it.\nSecond line of the same answer.';
  await call('POST', `/api/sessions/${pr.session.id}/answer`, { text: longAnswer, viaVoice: true });
  const prEnd = await call('POST', `/api/sessions/${pr.session.id}/end`);
  const pf = prEnd.session.feedback;
  ok(pf.partial && pf.partial.answered === 1 && pf.partial.total === 3, `partial round flagged: ${JSON.stringify(pf.partial)}`);
  ok(!pf.interviewerQuestions, 'no comment on interviewer questions when that stage was never reached');
  const pItems = (await call('GET', '/api/progress')).filter((p: any) => pf.createdProgressIds.includes(p.id));
  ok(pItems.length > 0 && pItems.every((p: any) => p.latestAttempt.includes('Second line')), 'progress item stores the full original answer');

  // 10. Recording → delivery analysis (+ Whisper when installed).
  console.log('\n10. Recorded answer produces delivery feedback');
  let wav: Buffer | null = null;
  try {
    const { execFileSync } = await import('node:child_process');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iprep-wav-'));
    execFileSync('say', ['-o', path.join(dir, 'a.aiff'), 'Um, so, Spring creates a proxy around the bean. Basically, uh, the proxy opens a transaction and, um, commits after the call.']);
    execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', path.join(dir, 'a.aiff'), path.join(dir, 'a.wav')]);
    wav = fs.readFileSync(path.join(dir, 'a.wav'));
  } catch {
    console.log('  (skipped: macOS say/afconvert not available)');
  }
  if (wav) {
    const st = await call('GET', '/api/status');
    const au = await call('POST', '/api/sessions', { role: 'backend', round: 'technical', format: 'drill', mode: 'mock' });
    const up = await fetch(`${BASE}/api/sessions/${au.session.id}/audio`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: new Uint8Array(wav) });
    const { audioId } = await up.json();
    ok(!!audioId, 'recording uploaded');
    const metrics = { recordedSec: 9, speechSec: 8.5, leadingSilenceSec: 0.3, thinkingSec: 4.2, longPauses: 0, longestPauseSec: 0.8, pitchVarSemitones: 2.6, volumeDropPct: 10, trailingOff: false };
    await call('POST', `/api/sessions/${au.session.id}/answer`, { text: 'Spring creates a proxy around the bean; the proxy opens a transaction and commits after the call.', viaVoice: true, audioId, metrics });
    const auEnd = await call('POST', `/api/sessions/${au.session.id}/end`);
    const d = auEnd.session.feedback.delivery;
    ok(d && d.answers.length === 1 && d.score, `delivery section: score ${d?.score?.score}/4, ${d?.notes.length} note(s)`);
    const audioRes = await fetch(`${BASE}/api/audio/${au.session.id}/${audioId}`);
    ok(audioRes.ok && audioRes.headers.get('content-type')?.includes('audio/wav'), 'recording can be replayed');
    if (st.whisper.available) {
      ok(d.whisperUsed && (d.answers[0].fillerCount ?? 0) >= 2, `Whisper verbatim: "${d.answers[0].whisperText}" — ${d.answers[0].fillerCount} fillers`);
    } else console.log('  (Whisper not installed — filler analysis skipped)');
  }

  // 11. Python and JavaScript runners.
  console.log('\n11. Python and JavaScript editors run the same tests');
  const pyGood = 'class Solution:\n    def merge(self, intervals):\n        out = []\n        for s, e in sorted(intervals):\n            if out and s <= out[-1][1]: out[-1][1] = max(out[-1][1], e)\n            else: out.append([s, e])\n        return out\n';
  const py1 = await call('POST', '/api/code/run', { problemId: 'code-merge-intervals', language: 'python', code: pyGood });
  ok(py1.ok && py1.total === 6 && py1.language === 'python', `Python solution passes ${py1.passed}/${py1.total}`);
  const py2 = await call('POST', '/api/code/run', { problemId: 'code-merge-intervals', language: 'python', code: pyGood.replace('s <= out[-1][1]', 's < out[-1][1]') });
  ok(py2.compiled && !py2.ok, `buggy Python fails some tests (${py2.passed}/${py2.total})`);
  const py3 = await call('POST', '/api/code/run', { problemId: 'code-merge-intervals', language: 'python', code: 'class Solution:\n  def merge(self\n' });
  ok(!py3.compiled && /SyntaxError|was never closed/.test(py3.output), 'Python syntax error is reported');
  const jsRl = 'class RateLimiter { constructor(m, w) { this.m = m; this.w = w; this.q = new Map(); } allow(c, t) { const q = this.q.get(c) || []; while (q.length && q[0] <= t - this.w) q.shift(); if (q.length < this.m) { q.push(t); this.q.set(c, q); return true; } this.q.set(c, q); return false; } }';
  const js1 = await call('POST', '/api/code/run', { problemId: 'code-rate-limiter', language: 'javascript', code: jsRl });
  ok(js1.ok && js1.total === 11, `JavaScript class solution passes ${js1.passed}/${js1.total}`);
  const js2 = await call('POST', '/api/code/run', { problemId: 'code-rate-limiter', language: 'javascript', code: 'while (true) {}' });
  ok(!js2.ok && /Timed out/.test(js2.output), 'infinite loop is stopped by the timeout');
  const pyS = await call('POST', '/api/sessions', { role: 'sde2', round: 'coding', format: 'drill', mode: 'mock', language: 'python' });
  ok(pyS.problem.languages.length === 3 && pyS.session.artifacts.language === 'python' && /^class \w+:/m.test(pyS.session.artifacts.code), `coding session starts in Python with a Python starter (${pyS.problem.languages.join('/')})`);
  await call('DELETE', `/api/sessions/${pyS.session.id}`);

  // 12. Interview profiles and company targeting.
  console.log('\n12. Interview profiles change selection and are recorded on the session');
  const profiles = await call('GET', '/api/profiles');
  ok(profiles.length >= 4 && profiles.some((p: any) => p.id === 'bigtech'), `${profiles.length} profiles: ${profiles.map((p: any) => p.id).join(', ')}`);
  const boostOf = (id: string) => new Set(profiles.find((p: any) => p.id === id).boostSkills);
  const share = async (profileId: string, boost: Set<unknown>) => {
    let hits = 0, total = 0;
    for (let i = 0; i < 6; i++) {
      const v = await call('POST', '/api/sessions', { role: 'backend', round: 'technical', format: 'round', mode: 'mock', profileId, company: 'Acme' });
      if (i === 0 && profileId === 'bigtech') ok(v.session.profileId === 'bigtech' && v.session.company === 'Acme' && /Big Tech/.test(v.session.turns[0].text), 'profile + company stored and announced');
      for (const q of v.questions) for (const sk of q.skills) { total++; if (boost.has(sk)) hits++; }
      await call('DELETE', `/api/sessions/${v.session.id}`);
    }
    return hits / total;
  };
  const ent = boostOf('enterprise');
  const [entShare, startupShare] = [await share('enterprise', ent), await share('startup', ent)];
  ok(entShare > startupShare, `enterprise style picks more transactions/reliability/SQL rubric points (${Math.round(entShare * 100)}% vs ${Math.round(startupShare * 100)}% under startup)`);
  await share('bigtech', boostOf('bigtech'));
  const fr = await call('POST', '/api/sessions', { role: 'backend', round: 'technical', format: 'drill', mode: 'mock', fresh: true });
  ok(fr.session.turns.some((t: any) => /need an AI provider|Using the question bank/i.test(t.text)) && !fr.session.fresh, 'fresh questions fall back to the bank in demo mode, with a note');
  await call('DELETE', `/api/sessions/${fr.session.id}`);
  const gen = await fetch(BASE + '/api/questions/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'backend', round: 'technical', count: 1 }) });
  ok(gen.status === 400, 'generate endpoint refuses in demo mode');

  // 13. Loop from a JD (rule-based in demo mode).
  console.log('\n13. Build a loop from a job description');
  const sg = await call('POST', '/api/jd/suggest-loop', { role: 'backend', jd: 'Senior Java engineer for our payments platform. Spring Boot, PostgreSQL, Kafka, idempotent APIs, PCI compliance, on-call.' });
  ok(sg.rounds.length >= 4 && sg.profileId === 'enterprise' && sg.focusSkills.length > 0, `suggested ${sg.rounds.join(' → ')}; style ${sg.profileId}; focus ${sg.focusSkills.join(', ')}`);

  // 14. Spaced repetition schedule.
  console.log('\n14. Spaced repetition schedules every progress item');
  const prog = await call('GET', '/api/progress');
  ok(prog.length > 0 && prog.every((p: any) => typeof p.dueAt === 'number' && typeof p.srBox === 'number'), `${prog.length} item(s) carry a box and due date`);
  ok(prog.some((p: any) => p.srBox === 0 && p.due), 'weaknesses that recurred are back in box 0 and due');
  const rq = await call('GET', '/api/review-queue');
  ok(rq.items.length === prog.length && typeof rq.dueNow === 'number', `review queue: ${rq.dueNow} due now`);

  // 15. Trends.
  console.log('\n15. Trends over completed sessions');
  const tr = await call('GET', '/api/trends');
  ok(tr.sessions.length >= 3 && tr.sessions.every((x: any, i: number, a: any[]) => !i || a[i - 1].ts <= x.ts), `${tr.sessions.length} sessions in time order`);
  ok(tr.sessions.some((x: any) => x.delivery !== undefined && x.wpm !== undefined), 'delivery score and pace included for recorded sessions');
  ok(tr.skills.length > 0 && tr.skills.every((k: any) => k.attempts.every((a: any) => a.met <= a.total)), `${tr.skills.length} rubric skills tracked`);

  // 16. Feedback explains how to improve; retry the same question.
  console.log('\n16. Feedback has model answers and fix-it steps; a question can be retried with before/after');
  const fq = await call('POST', '/api/sessions', { role: 'backend', round: 'technical', format: 'drill', mode: 'mock' });
  const fqid = fq.session.plan[0];
  let fv = await call('POST', `/api/sessions/${fq.session.id}/answer`, { text: 'Could you be more specific about the requirement?' });
  ok(!fv.session.feedback, 'clarifying question accepted mid-round');
  const fEnd = await completeRound(fq.session.id, () => 'It depends, I would look into it.');
  const ff = fEnd.session.feedback;
  ok(ff.perQuestion.every((q: any) => q.modelAnswer && q.modelAnswerSource), `every question has a model answer (${ff.perQuestion[0].modelAnswerSource})`);
  ok(ff.improvements.length > 0 && ff.improvements.every((i: any) => i.steps?.length > 0), 'every improvement has concrete steps');
  ok(ff.nextActions?.length > 0, `next-session actions: ${ff.nextActions?.length}`);
  ok(!ff.pacing.some((p: string) => /^A 8-word answer was too thin/.test(p)), 'the 8-word clarifying question is not flagged as a thin answer');
  const closing = fEnd.session.turns.filter((t: any) => t.who === 'interviewer' && t.kind === 'info' && !/end of the round/i.test(t.text));
  ok(closing.length > 0 && !/Good questions to think about/.test(closing[0].text), `closing question gets a real reply: "${closing[0]?.text.slice(0, 80)}"`);
  const rt = await call('POST', `/api/sessions/${fq.session.id}/retry`, { questionId: fqid });
  ok(rt.session.plan.length === 1 && rt.session.plan[0] === fqid && rt.session.retryOf?.sessionId === fq.session.id && rt.session.mode === 'mock', 'retry starts the same question, mock rules, linked to the original');
  const rtEnd = await completeRound(rt.session.id, (v) => strongAnswer(v.questions[0].skills));
  const metOf = (x: any) => x.session.feedback.perQuestion[0].points.filter((p: any) => p.met).length;
  ok(metOf(rtEnd) >= metOf(fEnd), `retry with a stronger answer meets more rubric points (${metOf(fEnd)} → ${metOf(rtEnd)})`);
  const badRetry = await fetch(BASE + `/api/sessions/${fq.session.id}/retry`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ questionId: 'not-in-session' }) });
  ok(badRetry.status === 400, 'retry refuses a question that was not in the session');

  // 17. Provider settings: keys stay server-side; an OpenAI-compatible endpoint drives a real session.
  console.log('\n17. AI providers: key handling and an OpenAI-compatible endpoint (local fake, no cost)');
  const bad = await fetch(BASE + '/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: 'nope' }) });
  ok(bad.status === 400, 'unknown provider is rejected');
  let st = await call('PUT', '/api/settings', { provider: 'gemini', apiKeys: { gemini: 'test-gemini-key-123456789' } });
  ok(st.ai.provider === 'gemini' && st.ai.available && st.ai.webSearch, 'Gemini provider is available once a key is saved, with web search');
  ok(!('apiKeys' in st.settings) && st.settings.apiKeysSet?.gemini === '…6789', `key is masked in responses (${st.settings.apiKeysSet?.gemini})`);
  const exported = await (await fetch(BASE + '/api/export')).text();
  ok(!exported.includes('test-gemini-key'), 'API keys are not included in exports');
  st = await call('PUT', '/api/settings', { apiKeys: { gemini: '' } });
  ok(!st.ai.available && !st.settings.apiKeysSet?.gemini, 'removing the key turns the provider off');

  console.log('  Natural voice (local fake, no cost)');
  const pass = () => call('POST', '/api/voice/pass').then((r) => r, (e) => String(e.message));
  ok(/is off/.test(await pass()), 'no pass while the natural voice is off');
  await call('PUT', '/api/settings', { voice: 'live', liveVoice: 'Charon' });
  ok(!(await call('GET', '/api/status')).liveVoice.available && /No Gemini key/.test(await pass()), 'without a key it is unavailable and says why');
  await call('PUT', '/api/settings', { apiKeys: { gemini: 'test-gemini-key-123456789' } });
  let tokenStatus = 200, sentKey: unknown;
  const tokens = (await import('node:http')).createServer((req, res) => {
    sentKey = req.headers['x-goog-api-key'];
    res.writeHead(tokenStatus, { 'Content-Type': 'application/json' }).end(JSON.stringify({ name: 'auth_tokens/one-use' }));
  });
  await new Promise<void>((r) => tokens.listen(5296, '127.0.0.1', () => r()));
  const p1 = await pass();
  ok(sentKey === 'test-gemini-key-123456789' && /one-use/.test(p1.url) && p1.setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName === 'Charon' && !JSON.stringify(p1).includes('test-gemini-key'), 'the page gets a one-use pass and the chosen voice, never the key');
  tokenStatus = 429;
  ok(/limit is reached/.test(await pass()), 'a reached limit is explained');
  tokens.close();
  await call('PUT', '/api/settings', { voice: 'browser', apiKeys: { gemini: '' } });
  const line = 'Coach: you covered isolation levels. Missing: what happens on rollback. Try again in two sentences.';
  ok(!offScript(line, line) && !offScript('Given an array of integers,how would you find the longest run in O of n?', 'Given an array of integers, how would you find the longest run in O(n)?') && offScript('When a transaction rolls back, Spring resets the affected entity state in memory to match', line), 'a voice that answers instead of reading is caught');
  ok(spokenText('[Brief — see the Brief tab] Any questions? (Answer, or end the round.)') === 'Any questions?', 'screen pointers are not read aloud');

  const presets = await call('GET', '/api/ai/presets');
  ok(presets.length >= 8 && presets.every((p: any) => p.baseUrl && p.keyUrl && p.free), `${presets.length} free-provider presets: ${presets.map((p: any) => p.label).join(', ')}`);
  await call('PUT', '/api/settings', { provider: 'openai', openaiBaseUrl: 'https://api.groq.com/openai/v1', providerModels: { openai: 'm1' }, apiKeys: { openai: 'groq-key-aaaa11112222' } });
  await call('PUT', '/api/settings', { openaiBaseUrl: 'https://api.cerebras.ai/v1', apiKeys: { openai: 'cerebras-key-bbbb33334444' } });
  st = await call('PUT', '/api/settings', { openaiBaseUrl: 'https://api.groq.com/openai/v1' });
  ok(st.settings.apiKeysSet['openai@api.groq.com'] === '…2222' && st.settings.apiKeysSet['openai@api.cerebras.ai'] === '…4444' && st.settings.apiKeysSet.openai === '…2222',
    'each OpenAI-compatible service keeps its own key; switching back picks up the right one');
  st = await call('PUT', '/api/settings', { apiKeys: { openai: '' } });
  ok(!st.settings.apiKeysSet['openai@api.groq.com'] && st.settings.apiKeysSet['openai@api.cerebras.ai'] === '…4444', 'removing one service key leaves the others');
  await call('PUT', '/api/settings', { openaiBaseUrl: 'https://api.cerebras.ai/v1', apiKeys: { openai: '' } });

  const http = await import('node:http');
  let fakeCalls = 0;
  const fake = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url?.endsWith('/models')) return res.end(JSON.stringify({ data: [{ id: 'fake-small' }, { id: 'fake-large' }] }));
      fakeCalls++;
      const prompt = JSON.parse(body).messages[1].content as string;
      const reply = /five word greeting/.test(prompt)
        ? { ok: true, msg: 'hello from the fake model' }
        : /Decide whether to ask ONE follow-up/.test(prompt)
          ? { action: 'followup', text: 'Fake follow-up: how would you measure that?', probe: 'evidence' }
          : { summary: 'Fake grade.', signal: 'Lean hire', technical: { score: 3, why: 'ok' }, reasoning: { score: 3, why: 'ok' }, clarity: { score: 3, why: 'ok' }, perQuestion: [], improvements: [], nextActions: ['Lead with the headline.'], text: 'Fake reply.' };
      res.end(JSON.stringify({ choices: [{ message: { content: '```json\n' + JSON.stringify(reply) + '\n```' }, finish_reason: 'stop' }] }));
    });
  });
  await new Promise<void>((r) => fake.listen(5298, '127.0.0.1', () => r()));
  st = await call('PUT', '/api/settings', { provider: 'openai', openaiBaseUrl: 'http://127.0.0.1:5298/v1', providerModels: { openai: 'fake-small' }, forceDemo: false });
  ok(st.ai.active === 'ai' && st.ai.provider === 'openai' && !st.ai.webSearch, 'OpenAI-compatible provider active (no web search)');
  const listed = await call('GET', '/api/ai/models?provider=openai');
  ok(listed.map((m: any) => m.id).join(',') === 'fake-large,fake-small', 'models are listed from the endpoint');
  const t1 = await call('POST', '/api/ai/test');
  ok(t1.ok && t1.model === 'fake-small', `test connection: "${t1.msg}"`);
  const pv = await call('POST', '/api/sessions', { role: 'backend', round: 'technical', format: 'drill', mode: 'mock' });
  ok(!pv.session.demo, 'session uses the configured provider');
  const pv1 = await call('POST', `/api/sessions/${pv.session.id}/answer`, { text: 'It improved latency a lot.' });
  ok(pv1.session.turns.at(-1).source === 'ai' && /Fake follow-up/.test(pv1.session.turns.at(-1).text), 'follow-up comes from the provider');
  const pvEnd = await completeRound(pv.session.id, () => 'Answer.', 6);
  ok(pvEnd.session.feedback.source === 'ai' && pvEnd.session.feedback.summary === 'Fake grade.' && pvEnd.session.feedback.perQuestion.every((q: any) => q.modelAnswer), 'graded by the provider, with structure and model answers filled in');
  fake.close();
  st = await call('PUT', '/api/settings', { provider: 'openai' });
  const down = await call('POST', '/api/sessions', { role: 'backend', round: 'technical', format: 'drill', mode: 'mock' });
  const down1 = await call('POST', `/api/sessions/${down.session.id}/answer`, { text: 'Some answer.' });
  ok(down1.session.turns.at(-1).source === 'demo', 'provider unreachable → the turn falls back to the demo interviewer');
  await call('DELETE', `/api/sessions/${down.session.id}`);
  ok(fakeCalls >= 4, `${fakeCalls} calls reached the provider`);
  await call('PUT', '/api/settings', { provider: 'claude-cli', forceDemo: true });

  // 18. Notes: PDFs in folders, OCR, AI-written terms and one Excel file per folder.
  console.log('\n18. PDF notes and the Excel file (local fake AI, no cost)');
  await notesChecks();

  // 19. Resume: read, contact details removed, checked by the user, used in interviews.
  console.log('\n19. Resume and profile (local fake AI, no cost)');
  await resumeChecks();

  // 20. Fresher, AI Engineer and custom roles.
  console.log('\n20. New roles (local fake AI, no cost)');
  await roleChecks();

  // 21. Quiz on notes, with and without an AI provider.
  console.log('\n21. Quiz from notes (local fake AI, no cost)');
  await quizChecks();

  // 22. Story drafts, resume interviews and notes interviews.
  console.log('\n22. Stories from the resume, resume and notes interviews (local fake AI, no cost)');
  await sourceChecks();

  // 23. Study Hub: content, search, reviews, import and interviews.
  console.log('\n23. Study Hub (local fake AI, no cost)');
  await studyChecks();

  // 23a. Diagrams and flip cards.
  console.log('\n23a. Study Hub diagrams and flip cards (local fake AI, no cost)');
  await visualChecks();

  // 23c. Teach it.
  console.log('\n23c. Teaching a question to the AI learner (local fake AI, no cost)');
  await teachChecks();

  // 23b. Study Hub import from spreadsheets and Google Sheets, and questions written by hand.
  console.log('\n23b. Study Hub spreadsheet import (local stand-in for Google Sheets)');
  await sheetChecks(call, statusOf, ok);

  // 24. Optional: one real Claude-backed drill.
  if (process.env.E2E_AI) {
    console.log('\n24. Claude-backed drill (uses your Claude plan)');
    await call('PUT', '/api/settings', { forceDemo: false });
    const a = await call('POST', '/api/sessions', { role: 'fde', round: 'technical', format: 'drill', mode: 'mock' });
    ok(!a.session.demo, 'session is AI-backed');
    const a1 = await call('POST', `/api/sessions/${a.session.id}/answer`, { text: 'I would use OAuth and it reduced login problems by 50%.' });
    const last = a1.session.turns.at(-1);
    console.log(`    interviewer (${last.source}): ${last.text}`);
    ok(last.source === 'ai', 'follow-up generated by Claude');
    const aEnd = await completeRound(a.session.id, () => 'I would validate the token issuer, audience and expiry, and map app roles to RBAC permissions.', 6);
    ok(aEnd.session.feedback.source === 'ai', `graded by Claude: ${aEnd.session.feedback.signal} — ${aEnd.session.feedback.summary}`);

    console.log('\n25. Fresh questions from a web search (uses your Claude plan)');
    const f = await call('POST', '/api/sessions', { role: 'backend', round: 'technical', format: 'drill', mode: 'mock', fresh: true, company: 'Stripe' });
    const g = f.current?.generated;
    ok(f.session.fresh && g && f.session.plan[0].startsWith('g'), `generated: "${f.current?.prompt.slice(0, 100)}" — ${g?.basis} (${g?.urls.length} source(s))`);
    const bank = await call('GET', '/api/questions/generated');
    ok(bank.some((q: any) => q.id === f.session.plan[0]), 'saved to the question bank');
    await call('DELETE', `/api/sessions/${f.session.id}`);

    if (process.env.E2E_AI_CODING) {
      console.log('\n26. Generated coding problem validated against a reference solution');
      const r = await call('POST', '/api/questions/generate', { role: 'sde2', round: 'coding', count: 1, web: false });
      const q = (await call('GET', '/api/questions/generated')).find((x: any) => x.id === r.ids[0]);
      ok(q?.generated?.validated?.length > 0, `"${q?.prompt.slice(0, 80)}" — tested in ${q?.generated?.validated?.join(', ')}`);
    }
  }

  await stopServer();
  fs.rmSync(DATA, { recursive: true, force: true });
  console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
}

main().catch(async (e) => {
  console.error(e);
  await stopServer();
  process.exit(1);
});
