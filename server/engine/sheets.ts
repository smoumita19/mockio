// Study Hub import from spreadsheets: Excel files, CSV files and Google Sheets
// links. No two spreadsheets are laid out the same, so each worksheet is
// looked at on its own: where the column names are, what kind of material it
// holds, and which column is which. The guess is shown to the user, who can
// change any part of it before anything is saved. Never calls an AI.
import crypto from 'node:crypto';
import type {
  ImportRow, SheetColumn, SheetField, SheetKind, SheetPlan, StudyConfidence, StudyImportPreview, StudyImportSaved, StudyQuestion, StudySourceRef, StudyType, StudyWorkbook,
} from '../../shared/types.js';
import { CONFIDENCE_CHOICES, SHEET_FIELD_LABELS } from '../../shared/types.js';
import { cleanStudyQuestion, DIFFICULTY } from '../content/studyFiles.js';
import { store, uid } from '../store.js';
import { colLetter, readXlsx, type Cell, type Grid } from '../xlsx.js';
import { allStudy, key, parseCsv, seedConfidence, similarity, terms } from './study.js';

const HOUR = 3600000;
const MAX_FILE = 30 * 1024 * 1024;
const MAX_IMPORT = 5000;

// ── Reading the file ───────────────────────────────────────────────────
interface Book {
  id: string;
  /** Stable name of the source, so importing it again finds what came from it. */
  ref: string;
  name: string;
  source: StudyWorkbook['source'];
  grids: Grid[];
  at: number;
}
const books = new Map<string, Book>();

function keep(b: Omit<Book, 'id' | 'at'>): Book {
  for (const [id, x] of books) if (Date.now() - x.at > HOUR) books.delete(id);
  while (books.size >= 5) books.delete(books.keys().next().value!);
  const book = { ...b, id: crypto.randomUUID(), at: Date.now() };
  books.set(book.id, book);
  return book;
}

function book(id: unknown): Book {
  const b = typeof id === 'string' ? books.get(id) : undefined;
  if (!b) throw new Error('Mockio no longer has this spreadsheet open. Choose the file or paste the link again.');
  b.at = Date.now();
  return b;
}

/** The separator a CSV uses: a comma, or a semicolon or tab as some spreadsheet apps write. */
function separator(src: string): string {
  const line = src.split('\n').find((l) => l.trim()) || '';
  const outside = line.replace(/"[^"]*"/g, '');
  return [',', ';', '\t'].map((s) => [s, outside.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
}

function csvGrid(name: string, text: string): Grid {
  const src = text.replace(/^﻿/, '');
  const rows = parseCsv(src, separator(src)).map((r) => r.map((v): Cell => ({ v: v.replace(/\r\n?/g, '\n').trim() })));
  return { name, rows, lists: [] };
}

const baseName = (f: string) => f.replace(/^.*[\\/]/, '').replace(/\.[a-z0-9]+$/i, '').trim() || 'Spreadsheet';

/** Where a Google Sheets link points: a normal sheet id, or a sheet published to the web. */
export function googleSheet(url: string): { id: string; published: boolean } | null {
  const s = url.trim();
  const pub = s.match(/docs\.google\.com\/spreadsheets\/d\/e\/([\w-]{20,})/);
  if (pub) return { id: pub[1], published: true };
  const m = s.match(/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]{20,})/) || s.match(/^([\w-]{30,})$/);
  return m ? { id: m[1], published: false } : null;
}

const SHARE = 'Mockio could not open this Google Sheet. In Google Sheets, click Share, set General access to “Anyone with the link” (Viewer), and try again. Or download it as Excel (.xlsx) and choose that file.';

/** Download a Google Sheet as .xlsx, which keeps formulas and dropdowns that a CSV download loses. Only Google's own address is ever fetched. */
async function fetchGoogle(url: string): Promise<{ buf: Buffer; name: string; ref: string }> {
  const g = googleSheet(url);
  if (!g) throw new Error('This is not a Google Sheets link. It should look like https://docs.google.com/spreadsheets/d/…');
  const base = process.env.MOCKIO_GOOGLE_DOCS_URL || 'https://docs.google.com';
  const at = g.published ? `${base}/spreadsheets/d/e/${g.id}/pub?output=xlsx` : `${base}/spreadsheets/d/${g.id}/export?format=xlsx`;
  let r: Response;
  try {
    r = await fetch(at, { redirect: 'follow', signal: AbortSignal.timeout(30000) });
  } catch {
    throw new Error('Mockio could not reach Google Sheets. Check your internet connection, or download the sheet as Excel (.xlsx) and choose that file.');
  }
  if (r.status === 404) throw new Error('Google Sheets says this sheet does not exist. Check the link.');
  if (!r.ok) throw new Error(SHARE);
  if (Number(r.headers.get('content-length') || 0) > MAX_FILE) throw new Error('This sheet is larger than 30 MB.');
  const buf = Buffer.from(await r.arrayBuffer());
  // A private sheet answers with a sign-in page instead of a file.
  if (buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) throw new Error(SHARE);
  if (buf.length > MAX_FILE) throw new Error('This sheet is larger than 30 MB.');
  const disp = r.headers.get('content-disposition') || '';
  const star = disp.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  const plain = disp.match(/filename="([^"]+)"/i)?.[1];
  let name = 'Google Sheet';
  try {
    name = baseName(star ? decodeURIComponent(star) : plain || name);
  } catch { /* keep the default */ }
  return { buf, name, ref: `google:${g.id}` };
}

/** Open a spreadsheet and guess how to read each of its worksheets. */
export async function readSheets(b: { fileName?: unknown; data?: unknown; url?: unknown }): Promise<StudyWorkbook> {
  let made: Omit<Book, 'id' | 'at'>;
  if (typeof b.url === 'string' && b.url.trim()) {
    const g = await fetchGoogle(b.url);
    made = { ref: g.ref, name: g.name, source: 'google', grids: readXlsx(g.buf) };
  } else {
    const fileName = typeof b.fileName === 'string' ? b.fileName : '';
    if (typeof b.data !== 'string' || !b.data) throw new Error('Choose a file or paste a Google Sheets link.');
    const buf = Buffer.from(b.data, 'base64');
    if (buf.length > MAX_FILE) throw new Error('This file is larger than 30 MB.');
    const name = baseName(fileName);
    const zip = buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50;
    if (/\.xls$/i.test(fileName) && !zip) throw new Error('Mockio reads the newer Excel format. In Excel, choose File › Save As › Excel Workbook (.xlsx).');
    if (/\.(xlsx|xlsm)$/i.test(fileName) || zip) made = { ref: `file:${name.toLowerCase()}`, name, source: 'xlsx', grids: readXlsx(buf) };
    else if (/\.(csv|tsv|txt)$/i.test(fileName) || !fileName) made = { ref: `file:${name.toLowerCase()}`, name, source: 'csv', grids: [csvGrid(name, buf.toString('utf8'))] };
    else throw new Error('Choose an Excel (.xlsx) or CSV file.');
  }
  const kept = keep(made);
  return { bookId: kept.id, name: kept.name, source: kept.source, sheets: kept.grids.map(analyse) };
}

// ── Looking at a worksheet ─────────────────────────────────────────────
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}#]/gu, '');
const has = (s: string, ...xs: string[]) => xs.some((x) => s.includes(x));

/** Column names that say what a column is, by field. Matched after removing spaces and punctuation. */
const NAMES: [Exclude<SheetField, ''> | 'ignore', string[], string[]][] = [
  // [field, exact names, words a name may contain]
  ['ignore', ['no', 'num', 'number', 'sno', 'srno', 'slno', 'sl', 'sr', 'id', '#', 'index', 'serial', 'youranswer', 'myanswer', 'yourchoice', 'selected', 'score', 'marks', 'points', 'date', 'lastreviewed', 'reviewed', 'attempts'], ['youranswer', 'myanswer', 'serialnumber']],
  ['correct', ['correct', 'correctanswer', 'correctoption', 'answerkey', 'key', 'rightanswer', 'rightoption', 'solutionkey'], ['correct', 'answerkey', 'rightanswer']],
  ['question', ['question', 'questions', 'interviewquestion', 'q', 'prompt', 'query', 'questionconcept', 'questionortopic'], ['question']],
  ['answer', ['answer', 'answers', 'interviewreadyanswer', 'interviewanswer', 'modelanswer', 'referenceanswer', 'sampleanswer', 'idealanswer', 'expectedanswer', 'detailedanswer', 'solution', 'response', 'whattoremember', 'whattosay', 'notes', 'note', 'description', 'details'], ['answer', 'whattoremember']],
  ['simple', ['simpleexplanation', 'simple', 'inplainwords', 'plainenglish', 'eli5', 'intuition', 'overview', 'summary', 'definition', 'meaning', 'whatandwhy', 'basicexplanation', 'layman'], ['simple', 'plain', 'eli5', 'layman', 'definition']],
  ['internals', ['internals', 'howitworks', 'internalworking', 'deepdive', 'underthehood', 'indepth', 'detailedexplanation'], ['internal', 'deepdive', 'underthehood', 'howitworks']],
  ['example', ['example', 'examples', 'practicalexample', 'realworldexample', 'usecase', 'usecases', 'whereapply'], ['example', 'usecase']],
  ['code', ['code', 'codeexample', 'snippet', 'codesnippet', 'samplecode'], ['code', 'snippet']],
  ['diagram', ['diagram', 'diagrams', 'flowchart', 'mermaid', 'visual', 'visualization', 'picture', 'image', 'drawing', 'sketch', 'mindmap'], ['diagram', 'flowchart', 'mermaid', 'mindmap']],
  ['keyPoint', ['keyrule', 'keypoint', 'keypoints', 'keytakeaway', 'takeaway', 'takeaways', 'rule', 'remember', 'tip', 'tips', 'mnemonic', 'oneliner', 'tldr'], ['keyrule', 'keypoint', 'takeaway', 'mnemonic', 'oneliner']],
  ['pros', ['pros', 'advantages', 'benefits', 'strengths'], ['advantage', 'benefit']],
  ['cons', ['cons', 'disadvantages', 'drawbacks', 'limitations', 'weaknesses'], ['disadvantage', 'drawback', 'limitation']],
  ['alternatives', ['alternatives', 'tradeoffs', 'alternative', 'tradeoff'], ['alternative', 'tradeoff']],
  ['mistakes', ['mistakes', 'commonmistakes', 'pitfalls', 'gotchas', 'traps', 'redflags'], ['mistake', 'pitfall', 'gotcha']],
  ['followUps', ['followups', 'followupquestions', 'followup', 'crossquestions', 'counterquestions'], ['followup', 'crossquestion']],
  ['explanation', ['explanation', 'rationale', 'why', 'reason', 'reasoning', 'feedback', 'justification'], ['explanation', 'rationale']],
  ['difficulty', ['difficulty', 'difficultylevel', 'complexity', 'hardness'], ['difficulty']],
  ['levels', ['seniority', 'experiencelevel', 'levels', 'experience', 'targetlevel', 'yoe'], ['seniority', 'experiencelevel']],
  ['type', ['type', 'questiontype', 'kind', 'format'], ['questiontype']],
  ['keywords', ['keywords', 'tags', 'keyterms', 'terms', 'mustmention'], ['keyword', 'tag']],
  ['sources', ['links', 'link', 'source', 'sources', 'reference', 'references', 'url', 'urls', 'resources', 'resource', 'docs', 'documentation', 'readmore'], ['link', 'url', 'reference', 'resource']],
  ['status', ['status', 'progress', 'state', 'mystatus', 'done', 'learningstatus', 'completed', 'stage'], ['status']],
  ['priority', ['priority', 'importance', 'prio', 'mustknow', 'weightage'], ['priority', 'importance']],
  ['technology', ['subject', 'technology', 'tech', 'domain', 'course', 'module', 'stack', 'language', 'skill', 'area', 'track'], ['subject', 'technolog']],
  ['topic', ['topic', 'topics', 'category', 'chapter', 'section', 'unit', 'theme', 'concept area'], ['topic', 'chapter', 'category']],
  ['subtopic', ['subtopic', 'subtopics', 'subcategory', 'subsection'], ['subtopic', 'subcategor']],
];
/** A column that holds a term or comparison rather than a question. */
const TERM_NAMES = ['comparison', 'term', 'concept', 'keyword', 'item', 'name', 'title', 'heading', 'flashcard', 'front', 'card', 'pattern', 'command', 'acronym'];
const OPTION = /^(?:option|choice|opt|ans(?:wer)?)?\s*[-_.]?\s*([a-h]|[1-8])\s*[).:]?$/i;
const ASKS = /^(what|why|how|when|where|which|who|explain|describe|define|compare|differentiate|tell|walk|can|could|should|would|is|are|does|do|give|list|name|design|write|implement|suppose|imagine|you)\b/i;
const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;

/** Status words in any spreadsheet, and the confidence each means. The order matters: "not started" before "started". */
const STATUS: [RegExp, StudyConfidence][] = [
  [/not\s*(yet\s*)?start|^to\s*-?do$|^todo$|^new$|^pending$|not\s*yet|^no$|^none$|^open$|untouched|^-$/i, 'not_started'],
  [/revis|revisit|weak|struggl|difficult|^hard|again|unsure|confus|stuck|forgot|need/i, 'needs_revision'],
  [/complet|^done|understood|confident|master|^known?$|^yes$|finish|clear|solid|^good|ready|strong|✓|✔|☑|^ok$|got\s*it/i, 'confident'],
  [/learn|progress|^started|reading|ongoing|wip|partial|doing|studying|review|practic/i, 'learning'],
];
export const statusFor = (v: string): StudyConfidence | undefined => STATUS.find(([re]) => re.test(v.trim()))?.[1];
const PRIORITY = /^(p[0-5]|high|medium|med|low|critical|must|should|could|nice to have|top|urgent|[1-5]|★+|\*+)$/i;
const LEVEL: [RegExp, 'junior' | 'mid' | 'senior'][] = [[/junior|entry|fresher|graduate|intern|beginner|sde\s*1|l[1-3]\b/i, 'junior'], [/mid|intermediate|sde\s*2|l4\b/i, 'mid'], [/senior|lead|staff|principal|architect|expert|sde\s*3|l[5-7]\b/i, 'senior']];

interface Profile {
  index: number;
  header: string;
  name: string;
  values: string[];
  formulas: string[];
  list?: string[];
  avg: number;
  asks: number;
  numbers: number;
  urls: number;
  distinct: number;
}

const share = (xs: string[], test: (s: string) => boolean) => (xs.length ? xs.filter(test).length / xs.length : 0);

/** Literal values in a formula like IF(F4="A","Correct","Try again"): what it compares against, and what it shows then. */
export function formulaIf(f?: string): { expected: string; then: string } | undefined {
  if (!f) return undefined;
  for (const m of f.matchAll(/IF\(\s*\$?[A-Z]{1,3}\$?\d+\s*=\s*"((?:[^"]|"")*)"\s*,\s*"((?:[^"]|"")*)"/gi)) {
    const expected = m[1].replace(/""/g, '"').trim();
    if (expected) return { expected, then: m[2].replace(/""/g, '"').trim() };
  }
  return undefined;
}
const SAYS_RIGHT = /^(correct|right|true|yes|well done|✓|✔|✅|👍|great|nice|good job|excellent)\b/i;

/** The row of column names: short labels, many of them known, with data under them. */
function findHeader(g: Grid): number {
  let best = 0;
  let bestScore = 1.5;
  const filled = (r: number) => (g.rows[r] || []).filter((c) => c?.v).length;
  for (let r = 0; r < Math.min(25, g.rows.length); r++) {
    const cells = (g.rows[r] || []).filter((c) => c?.v).map((c) => c.v);
    if (cells.length < 2 || new Set(cells).size < cells.length * 0.8) continue;
    const labels = cells.filter((v) => v.length <= 50 && !v.includes('\n') && !/\?\s*$/.test(v) && !/^-?\d+(\.\d+)?$/.test(v));
    if (labels.length / cells.length < 0.7) continue;
    const known = cells.filter((v) => {
      const n = norm(v);
      return NAMES.some(([, exact, words]) => exact.includes(n) || words.some((w) => n.includes(w))) || TERM_NAMES.includes(n) || OPTION.test(v.trim());
    }).length;
    const below = [1, 2, 3].filter((d) => filled(r + d) >= 2).length;
    if (!below) continue;
    const score = labels.length * 0.5 + known * 2 + below * 0.3 - r * 0.05;
    if (score > bestScore) {
      best = r + 1;
      bestScore = score;
    }
  }
  return best;
}

function profiles(g: Grid, headerRow: number): Profile[] {
  const head = g.rows[headerRow - 1] || [];
  const data = g.rows.slice(headerRow).filter((r) => r?.some((c) => c?.v || c?.f));
  const width = Math.max(head.length, ...data.slice(0, 500).map((r) => r.length));
  const out: Profile[] = [];
  for (let i = 0; i < width; i++) {
    const values = data.map((r) => r[i]?.v || '').filter(Boolean);
    const formulas = data.map((r) => r[i]?.f || '').filter(Boolean);
    const header = head[i]?.v || '';
    if (!values.length && !formulas.length && !header) continue;
    out.push({
      index: i, header, name: norm(header), values, formulas,
      list: g.lists.find((l) => l.cols.includes(i))?.values,
      avg: values.reduce((n, v) => n + v.length, 0) / (values.length || 1),
      asks: share(values, (v) => /\?\s*$/.test(v) || ASKS.test(v)),
      numbers: share(values, (v) => /^-?\d+(\.\d+)?$/.test(v)),
      urls: share(values, (v) => /^https?:\/\//i.test(v)),
      distinct: new Set(values.map((v) => v.toLowerCase())).size,
    });
  }
  return out;
}

const byName = (p: Profile): Exclude<SheetField, ''> | 'ignore' | undefined => {
  if (!p.name) return undefined;
  for (const [field, exact] of NAMES) if (exact.includes(p.name)) return field;
  for (const [field, , words] of NAMES) if (words.some((w) => p.name.includes(w))) return field;
  return undefined;
};

/** Guess the kind of a worksheet and the field of every column. */
export function analyse(g: Grid): SheetPlan {
  const headerRow = findHeader(g);
  const cols = profiles(g, headerRow);
  const rowCount = g.rows.slice(headerRow).filter((r) => r?.some((c) => c?.v)).length;
  const notes: string[] = [];
  const field = new Map<number, { f: SheetField; why: string }>();
  const set = (p: Profile, f: SheetField, why: string) => field.set(p.index, { f, why });
  const free = (p: Profile) => !field.has(p.index);
  const taken = (f: SheetField) => [...field.values()].some((x) => x.f === f);

  // 1. Answer options, and the user's own input columns of a quiz.
  const options = cols.filter((p) => p.header && OPTION.test(p.header.trim()) && !/answer/i.test(p.header) && p.values.length);
  if (options.length >= 2) for (const p of options) set(p, 'option', `Named “${p.header}”, like an answer option`);

  // 2. Columns whose names say what they are.
  for (const p of cols) {
    if (!free(p)) continue;
    const f = byName(p);
    if (f === 'ignore') set(p, '', p.numbers > 0.9 ? 'Row numbers' : `“${p.header}” is not study material`);
    else if (f && !(f !== 'option' && taken(f) && !['sources', 'keyPoint', 'explanation'].includes(f))) set(p, f, `Named “${p.header}”`);
  }

  // 3. What the values look like, for columns without a telling name.
  for (const p of cols) {
    if (!free(p) && field.get(p.index)!.f !== '') continue;
    if (field.get(p.index)?.f === '' && byName(p) === 'ignore') continue;
    const vals = [...new Set([...(p.list || []), ...p.values])];
    const check = formulaIf(p.formulas[0]);
    if (!p.values.length && check && p.formulas.length >= rowCount * 0.5) {
      const tests = p.formulas.map(formulaIf).filter(Boolean);
      if (tests.length && share(tests.map((t) => t!.then), (t) => SAYS_RIGHT.test(t)) > 0.6) set(p, 'correct', 'Its formulas check for the right option');
      else if (!taken('explanation')) set(p, 'explanation', 'Its formulas hold an explanation');
      continue;
    }
    if (!p.values.length) continue;
    if (p.numbers > 0.95 && p.distinct > p.values.length * 0.9) set(p, '', 'Row numbers');
    else if (p.urls > 0.6) set(p, 'sources', 'Holds web links');
    else if (vals.length <= 8 && share(vals, (v) => !!statusFor(v)) >= 0.75 && !taken('status')) set(p, 'status', 'Holds progress words like “Learning” or “Done”');
    else if (vals.length <= 8 && share(vals, (v) => PRIORITY.test(v.trim())) >= 0.9 && p.avg < 12 && !taken('priority')) set(p, 'priority', 'Holds priorities like P0 or High');
    else if (vals.length <= 6 && share(vals, (v) => !!DIFFICULTY[v.trim().toLowerCase()]) >= 0.9 && !taken('difficulty')) set(p, 'difficulty', 'Holds Easy, Medium or Hard');
    else if (vals.length <= 6 && share(vals, (v) => LEVEL.some(([re]) => re.test(v))) >= 0.9 && !taken('levels')) set(p, 'levels', 'Holds seniority levels');
    else if (p.header && TERM_NAMES.includes(p.name) && !taken('question')) set(p, 'question', `“${p.header}” is a term to learn`);
  }
  // A status column named like a level ("Done?") but holding P0 etc. was handled above; a column named "Level" may be difficulty.
  for (const p of cols) {
    const f = field.get(p.index)?.f;
    if (f === 'levels' && share(p.values, (v) => !!DIFFICULTY[v.trim().toLowerCase()]) > 0.8) set(p, 'difficulty', `“${p.header}” holds Easy, Medium or Hard`);
  }

  // 4. The question, if no name said so: the text column that asks most, or failing that the first short text column.
  const text = cols.filter((p) => free(p) && p.values.length && p.numbers < 0.5 && p.urls < 0.5);
  if (!taken('question')) {
    const asking = [...text].sort((a, b) => b.asks - a.asks)[0];
    if (asking && asking.asks >= 0.4) set(asking, 'question', 'Most of its cells are questions');
    else {
      const term = text.find((p) => p.avg < 90 && p.distinct >= p.values.length * 0.8);
      if (term) set(term, 'question', 'Short, different text in each row: a term to learn');
    }
  }
  // 5. The answer: the longest remaining text.
  if (!taken('answer')) {
    const long = cols.filter((p) => free(p) && p.values.length && p.numbers < 0.5 && p.urls < 0.5 && p.avg >= 15).sort((a, b) => b.avg - a.avg)[0];
    if (long && !(options.length >= 2)) set(long, 'answer', 'The longest text in each row');
  }
  // 6. Short repeated text before the question is a topic or subject.
  const q = cols.find((p) => field.get(p.index)?.f === 'question');
  for (const p of cols) {
    if (!free(p) || !p.values.length || !q || p.index > q.index) continue;
    if (p.avg < 40 && p.distinct < Math.max(2, p.values.length * 0.6) && p.numbers < 0.5) {
      const f: SheetField = !taken('topic') ? 'topic' : !taken('technology') ? 'technology' : !taken('subtopic') ? 'subtopic' : '';
      if (f) set(p, f, 'Short text that repeats over many rows, like a group name');
    }
  }
  // 7. A choice tab without a correct column, whose answer column holds letters, uses it as the key.
  if (options.length >= 2 && !taken('correct')) {
    const letters = cols.find((p) => field.get(p.index)?.f === 'answer' && share(p.values, (v) => OPTION.test(v.trim()) || options.some((o) => o.values.includes(v))) > 0.8);
    if (letters) set(letters, 'correct', 'Holds the right option');
  }

  const fields = [...field.values()].map((x) => x.f);
  const hasQ = fields.includes('question');
  const hasA = fields.some((f) => ['answer', 'simple', 'explanation', 'keyPoint', 'internals', 'example'].includes(f));
  let kind: SheetKind = 'skip';
  if (!rowCount) notes.push('This tab has no rows to import.');
  else if (hasQ && options.length >= 2) kind = 'choice';
  else if (hasQ && hasA) kind = q && q.asks >= 0.4 ? 'qa' : 'cards';
  else if (!hasQ) notes.push('No column looks like a question or a term. Choose one below to import this tab.');
  else notes.push('No column looks like an answer. Choose one below to import this tab.');
  if (kind === 'choice' && !fields.includes('correct')) notes.push('Mockio could not find which option is right. Choose the column that holds it.');
  if (kind === 'cards') notes.push('These rows are terms, not questions. Each becomes a question such as “What should you remember about …?”.');
  if (!headerRow && rowCount) notes.push('This tab has no row of column names, so the columns are named by letter.');
  if (fields.includes('status')) notes.push('The status column sets your progress on questions that are new to Mockio. After that, your progress in Mockio counts.');

  const statusCol = cols.find((p) => field.get(p.index)?.f === 'status');
  const statusMap: Record<string, StudyConfidence> = {};
  for (const v of new Set([...(statusCol?.list || []), ...(statusCol?.values || [])])) statusMap[v] = statusFor(v) || 'not_started';

  const columns: SheetColumn[] = cols.map((p) => ({
    index: p.index, letter: colLetter(p.index), header: p.header || `Column ${colLetter(p.index)}`,
    samples: (p.values.length ? p.values : p.formulas.map((f) => `=${f}`)).slice(0, 3).map((v) => v.slice(0, 160)),
    field: field.get(p.index)?.f || '', why: field.get(p.index)?.why,
  }));
  const confident = kind !== 'skip' && (kind !== 'choice' || fields.includes('correct')) && (headerRow > 0) && cols.filter((p) => byName(p)).length >= 2;
  return { sheet: g.name, kind, headerRow, rowCount, columns, technology: g.name.slice(0, 60), topic: 'General', statusMap, confidence: confident ? 'high' : 'check', notes };
}

// ── Turning rows into questions ────────────────────────────────────────
/** Short lines that head a part of a cell ("How?", "Problem it solves") become bold, so the reader can scan them. */
export function tidy(s: string): string {
  const lines = s.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().split('\n');
  return lines
    .map((l, i) => {
      const t = l.trim();
      const alone = (i === 0 || !lines[i - 1].trim()) && i + 1 < lines.length && lines[i + 1].trim();
      return alone && t.length <= 40 && !/[.,;]$/.test(t) && !/^([-*•]|\d+[.)])\s/.test(t) && !/\*\*/.test(t) ? `**${t.replace(/:$/, '')}**` : l.replace(/^\s*•\s*/, '- ');
    })
    .join('\n');
}

function cardQuestion(term: string): string {
  const t = term.replace(/\s+/g, ' ').trim();
  if (/\?\s*$/.test(t) || ASKS.test(t)) return t;
  if (/\bvs\.?\b|\bversus\b/i.test(t)) return `${t}: what is the difference, and when do you choose each?`;
  return `What should you remember about ${t}?`;
}

function typeOf(question: string, kind: SheetKind): StudyType {
  if (kind === 'choice') return 'choice';
  if (/\bvs\.?\b|versus|difference|differ|compare|comparison/i.test(question)) return 'comparison';
  if (/\b(you need|you have|scenario|suppose|imagine|design|how would you|what would you|walk me through|tell me about a time)\b/i.test(question)) return 'scenario';
  return 'concept';
}

function levelsOf(v: string): string[] {
  return [...new Set(v.split(/[,/|&]+|\band\b/).flatMap((x) => LEVEL.filter(([re]) => re.test(x)).map(([, l]) => l)))];
}

interface Candidate {
  row: number;
  raw: Record<string, unknown>;
  confidence?: StudyConfidence;
}

/** The question of every data row of a worksheet, as loose fields for cleanStudyQuestion. Headings between groups set the topic. */
export function candidates(g: Grid, plan: SheetPlan): Candidate[] {
  if (plan.kind === 'skip') return [];
  const by = (f: SheetField) => plan.columns.filter((c) => c.field === f).map((c) => c.index);
  const qCol = by('question')[0];
  const options = by('option').sort((a, b) => a - b);
  const mapped = new Set(plan.columns.filter((c) => c.field).map((c) => c.index));
  const carry: Record<string, string> = {};
  let section = '';
  const out: Candidate[] = [];
  const header = (g.rows[plan.headerRow - 1] || []).map((c) => c?.v || '');
  for (let r = plan.headerRow; r < g.rows.length; r++) {
    const cells = g.rows[r] || [];
    const val = (i: number, f?: SheetField) => {
      const c = cells[i];
      if (c?.v) return c.v;
      const t = formulaIf(c?.f);
      return !t ? '' : f === 'correct' ? t.expected : SAYS_RIGHT.test(t.then) ? '' : t.then;
    };
    const filled = cells.map((c, i) => (c?.v ? i : -1)).filter((i) => i >= 0);
    if (!filled.length) continue;
    // The header repeated further down, as in a sheet pasted together from parts.
    if (filled.length > 1 && filled.every((i) => cells[i]!.v === header[i])) continue;
    // A row with only a short label is the heading of the rows under it.
    if (filled.length === 1 && cells[filled[0]]!.v.length <= 80 && !/\?\s*$/.test(cells[filled[0]]!.v) && !/^-?\d+(\.\d+)?$/.test(cells[filled[0]]!.v) && (filled[0] !== qCol || !mapped.has(filled[0]) || plan.kind === 'choice' || by('answer').some((i) => i !== qCol))) {
      section = cells[filled[0]]!.v;
      continue;
    }
    const get = (f: SheetField) => by(f).map((i) => val(i, f)).filter(Boolean).join('\n\n');
    for (const f of ['technology', 'topic', 'subtopic'] as const) {
      const v = get(f);
      if (v) carry[f] = v;
    }
    const term = qCol === undefined ? '' : val(qCol, 'question');
    const choices = options.map((i) => val(i));
    let correct: number | undefined;
    let answer = get('answer');
    const explanation = get('explanation');
    const keyPoint = get('keyPoint');
    let simple = get('simple');
    if (plan.kind === 'choice') {
      const k = get('correct').trim();
      const letter = k.match(/^(?:option\s*)?([a-h])\s*[).:]?$/i)?.[1];
      const digit = k.match(/^([1-8])$/)?.[1];
      correct = letter ? letter.toLowerCase().charCodeAt(0) - 97 : digit ? Number(digit) - 1 : k ? choices.findIndex((c) => c.toLowerCase() === k.toLowerCase()) : -1;
      while (choices.length && !choices[choices.length - 1]) choices.pop();
      const right = correct >= 0 && correct < choices.length ? `**${String.fromCharCode(65 + correct)}. ${choices[correct]}**` : '';
      answer = [right, explanation || answer].filter(Boolean).join('\n\n');
    } else if (explanation) {
      if (!answer) answer = explanation;
      else if (!simple) simple = explanation;
      else answer = `${answer}\n\n${explanation}`;
    }
    if (!answer && simple) [answer, simple] = [simple, ''];
    if (keyPoint) answer = answer ? `${answer}\n\n**Key point:** ${keyPoint}` : keyPoint;
    const question = plan.kind === 'cards' ? (term ? cardQuestion(term) : '') : term.replace(/\s+\n/g, '\n').trim();
    const status = get('status');
    const difficulty = get('difficulty').trim().toLowerCase();
    const type = get('type').trim().toLowerCase();
    const links = get('sources').match(URL_RE) || [];
    out.push({
      row: r + 1,
      confidence: status ? plan.statusMap[status] ?? statusFor(status) : undefined,
      raw: {
        technology: carry.technology || plan.technology || g.name,
        topic: carry.topic || section || plan.topic || 'General',
        subtopic: carry.subtopic || (carry.topic && section ? section : '') || 'General',
        question, answer: tidy(answer), simple: simple ? tidy(simple) : undefined,
        internals: get('internals') ? tidy(get('internals')) : undefined, example: get('example') ? tidy(get('example')) : undefined, code: get('code') || undefined, diagram: get('diagram') || undefined,
        pros: get('pros'), cons: get('cons'), alternatives: get('alternatives') || undefined, mistakes: get('mistakes'), followUps: get('followUps'),
        keywords: get('keywords'), sources: [...new Set(links)].slice(0, 10),
        difficulty: DIFFICULTY[difficulty] ? difficulty : undefined,
        levels: levelsOf(get('levels')),
        type: plan.kind === 'choice' ? 'choice' : ['concept', 'comparison', 'scenario'].includes(type) ? type : typeOf(question, plan.kind),
        priority: get('priority') || undefined,
        ...(plan.kind === 'choice' ? { choices, correct: correct !== undefined && correct >= 0 ? correct : undefined } : {}),
      },
    });
  }
  return out;
}

// ── Preview and save ───────────────────────────────────────────────────
const FIELDS = new Set(Object.keys(SHEET_FIELD_LABELS));
const KINDS: SheetKind[] = ['qa', 'cards', 'choice', 'skip'];

/** The plans as the browser sent them back, checked against the worksheets they describe. */
function checkPlans(b: Book, plans: unknown): { grid: Grid; plan: SheetPlan }[] {
  if (!Array.isArray(plans) || !plans.length) throw new Error('Choose at least one tab to import.');
  return plans.map((p: any) => {
    const grid = b.grids.find((g) => g.name === p?.sheet);
    if (!grid) throw new Error(`This spreadsheet has no tab named “${String(p?.sheet).slice(0, 60)}”.`);
    if (!KINDS.includes(p.kind)) throw new Error('Unknown kind of tab');
    const headerRow = Number.isInteger(p.headerRow) && p.headerRow >= 0 && p.headerRow <= grid.rows.length ? p.headerRow : 0;
    const columns = (Array.isArray(p.columns) ? p.columns : []).filter((c: any) => Number.isInteger(c?.index) && c.index >= 0 && c.index < 60).map((c: any) => ({ ...c, field: FIELDS.has(c.field) ? c.field : '' }));
    const statusMap: Record<string, StudyConfidence> = {};
    for (const [k, v] of Object.entries(p.statusMap && typeof p.statusMap === 'object' ? p.statusMap : {})) if (CONFIDENCE_CHOICES.includes(v as StudyConfidence)) statusMap[k] = v as StudyConfidence;
    const name = (v: unknown, d: string, n: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : d);
    const plan: SheetPlan = { ...p, headerRow, columns, statusMap, technology: name(p.technology, grid.name.slice(0, 60), 60), topic: name(p.topic, 'General', 80) };
    if (plan.kind !== 'skip' && !columns.some((c: SheetColumn) => c.field === 'question')) throw new Error(`Choose the question column for the tab “${grid.name}”.`);
    if (plan.kind === 'choice' && columns.filter((c: SheetColumn) => c.field === 'option').length < 2) throw new Error(`Choose at least two answer option columns for the tab “${grid.name}”.`);
    return { grid, plan };
  });
}

/** What a question says, to tell whether the sheet changed it. */
const content = (q: Partial<StudyQuestion>) =>
  JSON.stringify([q.technology, q.topic, q.subtopic, q.question, q.answer, q.simple, q.internals, q.example, q.code, q.diagram, q.pros, q.cons, q.alternatives, q.mistakes, q.followUps, q.difficulty, q.levels, q.type, q.keywords, q.sources, q.choices, q.correct, q.priority]);

interface Planned {
  row: ImportRow;
  question?: Omit<StudyQuestion, 'id' | 'verification' | 'origin'>;
  from?: StudySourceRef;
  existing?: StudyQuestion;
}

function plan(b: Book, plans: unknown): Planned[] {
  const sheets = checkPlans(b, plans);
  const known = allStudy();
  const mine = known.filter((q) => q.origin === 'import' && q.from?.book === b.ref);
  const pool = known.map((q) => ({ id: q.id as string | undefined, builtIn: q.origin === 'built-in', question: q.question, key: key(q.question), terms: terms(q.question) }));
  const claimed = new Set<string>();
  const out: Planned[] = [];
  let count = 0;
  for (const { grid, plan: p } of sheets) {
    for (const c of candidates(grid, p)) {
      if (++count > MAX_IMPORT) throw new Error(`Import at most ${MAX_IMPORT.toLocaleString()} questions at a time. Leave out some tabs.`);
      const { question: q, errors } = cleanStudyQuestion(c.raw, { answerOptional: true });
      const base = { key: `${grid.name}!${c.row}`, sheet: grid.name, row: c.row, technology: q.technology, topic: q.topic, question: q.question, answer: q.answer.slice(0, 400), type: q.type };
      if (errors.length) {
        out.push({ row: { ...base, status: 'invalid', errors } });
        continue;
      }
      const from: StudySourceRef = { book: b.ref, bookName: b.name, sheet: grid.name, row: c.row };
      const me = { key: key(q.question), terms: terms(q.question) };
      // The same row imported before: by its question, or by its place if the question was reworded.
      const earlier = mine.find((x) => !claimed.has(x.id) && x.from!.sheet === grid.name && key(x.question) === me.key)
        || mine.find((x) => !claimed.has(x.id) && x.from!.sheet === grid.name && x.from!.row === c.row && similarity(terms(x.question), me.terms) >= 0.5);
      if (earlier) {
        claimed.add(earlier.id);
        const status = earlier.edited ? 'kept' : content(earlier) === content(q) ? 'same' : 'update';
        out.push({ row: { ...base, status, matchId: earlier.id, matchQuestion: earlier.question }, question: q, from, existing: earlier });
        continue;
      }
      const exact = pool.find((k) => k.key === me.key);
      const near = exact ? undefined : me.terms.size > 1 ? pool.find((k) => similarity(k.terms, me.terms) >= 0.75) : undefined;
      const match = exact || near;
      out.push({
        row: { ...base, status: exact ? 'duplicate' : near ? 'similar' : 'new', matchId: match?.id, matchQuestion: match?.question, matchBuiltIn: match?.builtIn || undefined, // Every row that can be added keeps its status, also your own version of a starter pack question.
        confidence: c.confidence && c.confidence !== 'not_started' && (!exact || match?.builtIn) ? c.confidence : undefined },
        question: q, from,
      });
      if (!exact) pool.push({ id: undefined, builtIn: false, question: q.question, key: me.key, terms: me.terms });
    }
  }
  return out;
}

export function previewSheets(b: { bookId?: unknown; plans?: unknown }): StudyImportPreview {
  const rows = plan(book(b.bookId), b.plans).map((x) => x.row);
  return { rows, willAdd: rows.filter((r) => r.status === 'new').length, willUpdate: rows.filter((r) => r.status === 'update').length };
}

/** Write the chosen rows. New and close-match rows are added; changed ones are updated in place, keeping their progress. */
export function saveSheets(b: { bookId?: unknown; plans?: unknown; keys?: unknown }): StudyImportSaved {
  if (!Array.isArray(b.keys)) throw new Error('Choose the rows to import.');
  const keys = new Set(b.keys.filter((k): k is string => typeof k === 'string'));
  const planned = plan(book(b.bookId), b.plans);
  const write: StudyQuestion[] = [];
  const seed: [string, StudyConfidence][] = [];
  let added = 0;
  let updated = 0;
  for (const x of planned) {
    if (!keys.has(x.row.key) || !x.question) continue;
    if (x.row.status === 'update' && x.existing) {
      write.push({ ...x.question, id: x.existing.id, verification: 'unchecked', origin: 'import', from: x.from, updatedAt: Date.now() });
      updated++;
    } else if (x.row.status === 'new' || x.row.status === 'similar' || (x.row.status === 'duplicate' && x.row.matchBuiltIn)) {
      const id = uid('sq');
      write.push({ ...x.question, id, verification: 'unchecked', origin: 'import', from: x.from, updatedAt: Date.now() });
      if (x.row.confidence) seed.push([id, x.row.confidence]);
      added++;
    }
  }
  if (write.length) store.putMany('studyquestions', write);
  for (const [id, c] of seed) seedConfidence(id, c);
  return { added, updated, skipped: planned.length - added - updated };
}
