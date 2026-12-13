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
  server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA }, stdio: 'ignore' });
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

async function main() {
  await startServer();
  await call('PUT', '/api/settings', { forceDemo: true });
  SKILLS = await call('GET', '/api/skills');
  const status = await call('GET', '/api/status');
  console.log(`AI status: ${status.ai.active} (${status.ai.detail})`);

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
  ok(!item.usedQuestionIds.some((q: string) => r.session.plan.includes(q)), `retest uses a fresh question (${r.session.plan[0]} not in ${item.usedQuestionIds.join(', ')})`);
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
  const pItems = (await call('GET', '/api/progress')).filter((p: any) => pf.createdProgressIds.includes(p.id) && p.sourceSessionId === pr.session.id);
  ok(pItems.length > 0 && pItems.every((p: any) => p.originalAnswer.includes('Second line')), 'progress item stores the full original answer');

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

  // 20. Optional: one real Claude-backed drill.
  if (process.env.E2E_AI) {
    console.log('\n20. Claude-backed drill (uses your Claude plan)');
    await call('PUT', '/api/settings', { forceDemo: false });
    const a = await call('POST', '/api/sessions', { role: 'fde', round: 'technical', format: 'drill', mode: 'mock' });
    ok(!a.session.demo, 'session is AI-backed');
    const a1 = await call('POST', `/api/sessions/${a.session.id}/answer`, { text: 'I would use OAuth and it reduced login problems by 50%.' });
    const last = a1.session.turns.at(-1);
    console.log(`    interviewer (${last.source}): ${last.text}`);
    ok(last.source === 'ai', 'follow-up generated by Claude');
    const aEnd = await completeRound(a.session.id, () => 'I would validate the token issuer, audience and expiry, and map app roles to RBAC permissions.', 6);
    ok(aEnd.session.feedback.source === 'ai', `graded by Claude: ${aEnd.session.feedback.signal} — ${aEnd.session.feedback.summary}`);

    console.log('\n21. Fresh questions from a web search (uses your Claude plan)');
    const f = await call('POST', '/api/sessions', { role: 'backend', round: 'technical', format: 'drill', mode: 'mock', fresh: true, company: 'Stripe' });
    const g = f.current?.generated;
    ok(f.session.fresh && g && f.session.plan[0].startsWith('g'), `generated: "${f.current?.prompt.slice(0, 100)}" — ${g?.basis} (${g?.urls.length} source(s))`);
    const bank = await call('GET', '/api/questions/generated');
    ok(bank.some((q: any) => q.id === f.session.plan[0]), 'saved to the question bank');
    await call('DELETE', `/api/sessions/${f.session.id}`);

    if (process.env.E2E_AI_CODING) {
      console.log('\n22. Generated coding problem validated against a reference solution');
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
