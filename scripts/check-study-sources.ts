// Checks the built-in Study Hub content against its sources: every link must
// open, and every phrase on a question's "check:" line must appear on one of
// that question's pages. Needs the internet.
//   npm run check:study             (everything)
//   npm run check:study -- hashmap  (ids containing "hashmap")
import fs from 'node:fs';
import path from 'node:path';
import { loadStudyFiles } from '../server/content/studyFiles.js';

const DIR = path.resolve('server/content/study');
const only = process.argv[2] || '';
const { questions, problems } = loadStudyFiles(DIR);

const phrases = new Map<string, string[]>();
for (const f of fs.readdirSync(DIR, { recursive: true }) as string[])
  if (f.endsWith('.md'))
    for (const block of fs.readFileSync(path.join(DIR, f), 'utf8').split(/^# /m)) {
      const id = block.match(/^id: (.+)$/m)?.[1].trim();
      if (id) phrases.set(id, (block.match(/^check: (.+)$/m)?.[1] || '').split(' | ').map((s) => s.trim()).filter(Boolean));
    }

const plain = (s: string) =>
  s.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[`*_]/g, '').replace(/\s+/g, ' ').toLowerCase();

const pages = new Map<string, Promise<string>>();
function page(url: string): Promise<string> {
  // GitHub's page holds only part of a long file, so read the raw file.
  const from = url.split('#')[0].replace(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/blob\//, 'https://raw.githubusercontent.com/$1/');
  if (!pages.has(from))
    pages.set(from, fetch(from, { signal: AbortSignal.timeout(60000) }).then(async (r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      // Some sites answer a wrong address with their home page instead of an error.
      const last = (u: string) => new URL(u).pathname.split('/').filter(Boolean).at(-1);
      if (last(r.url) !== last(from)) throw new Error(`redirects to ${r.url}`);
      return plain(await r.text());
    }));
  return pages.get(from)!;
}

let bad = problems.length;
problems.forEach((p) => console.log('✗', p));
let checked = 0;
for (const q of questions.filter((x) => x.id.includes(only))) {
  const texts: string[] = [];
  for (const s of q.sources)
    try {
      texts.push(await page(s.url));
    } catch (e: any) {
      bad++;
      console.log(`✗ ${q.id}: ${s.url} ${e.message}`);
    }
  const wanted = phrases.get(q.id) || [];
  if (!wanted.length) {
    bad++;
    console.log(`✗ ${q.id}: no "check:" line`);
  }
  for (const w of wanted) {
    if (texts.some((t) => t.includes(plain(w)))) checked++;
    else {
      bad++;
      console.log(`✗ ${q.id}: not found in its sources: "${w}"`);
    }
  }
}
console.log(`${checked} statements found on ${pages.size} pages, ${bad} problem(s)`);
process.exit(bad ? 1 : 0);
