// Reads an Excel workbook (.xlsx) into plain rows of text. Written here
// instead of using a library because the Study Hub import needs what most
// readers drop: formulas (a quiz tab may keep its right answers only in them),
// merged cells and the values of dropdown lists. Only reads; never runs anything.
import zlib from 'node:zlib';

export interface Cell {
  /** The value as text ('' when empty). Numbers are written plainly: "1", not "1.0". */
  v: string;
  /** The formula, without the leading "=", when the cell has one. */
  f?: string;
}

export interface Grid {
  name: string;
  /** rows[0] is spreadsheet row 1; cells[0] is column A. Rows and cells may be missing. */
  rows: Cell[][];
  /** Dropdown lists: the columns they apply to and their values. */
  lists: { cols: number[]; values: string[] }[];
  hidden?: boolean;
}

const MAX_UNZIPPED = 200 * 1024 * 1024;
const MAX_ROWS = 20000;
const MAX_COLS = 60;

// ── Zip ────────────────────────────────────────────────────────────────
function unzip(buf: Buffer): Map<string, Buffer> {
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--)
    if (buf.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) throw new Error('This is not an Excel (.xlsx) file.');
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const out = new Map<string, Buffer>();
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) throw new Error('The Excel file is damaged.');
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const extra = buf.readUInt16LE(at + 30);
    const comment = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLen);
    at += 46 + nameLen + extra + comment;
    // Only the parts the reader uses are unpacked.
    if (!/^xl\/(workbook\.xml|sharedStrings\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/.test(name)) continue;
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw new Error('The Excel file is damaged.');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    const left = MAX_UNZIPPED - total;
    const body = method === 0 ? data : method === 8 ? zlib.inflateRawSync(data, { maxOutputLength: Math.max(1, left) }) : null;
    if (!body) throw new Error('The Excel file uses a compression Mockio cannot read.');
    total += body.length;
    if (total >= MAX_UNZIPPED) throw new Error('The Excel file is too large.');
    out.set(name, body);
  }
  return out;
}

// ── XML helpers (the parts of SpreadsheetML used here are simple and regular) ──
/** Some writers (the .NET Open XML SDK, for one) prefix every element: <x:sheet>, <x:row>. Drop element prefixes so one set of patterns reads both. */
const unprefix = (xml: string) => xml.replace(/<(\/?)[A-Za-z_][\w.-]*:(?=[A-Za-z_])/g, '<$1');
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[e.toLowerCase()]);
const attr = (tag: string, name: string) => {
  const m = tag.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`));
  return m ? decode(m[1]) : undefined;
};
/** All the text of an element, without phonetic hints (<rPh>). */
const textOf = (xml: string) => decode([...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>|<t\b[^>]*\/>/g)].map((m) => m[1] || '').join(''));

/** "AB12" → [col 27 (0-based), row 12]. */
export function cellRef(ref: string): [number, number] {
  const m = ref.match(/^\$?([A-Z]+)\$?(\d+)$/i);
  if (!m) return [-1, -1];
  let col = 0;
  for (const ch of m[1].toUpperCase()) col = col * 26 + ch.charCodeAt(0) - 64;
  return [col - 1, Number(m[2])];
}
export const colLetter = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : colLetter(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)));

const plainNumber = (v: string) => (/^-?\d+(\.\d+)?(E[-+]?\d+)?$/i.test(v) && Number.isFinite(Number(v)) ? String(Number(v)) : v);

function readSheet(xml: string, strings: string[]): Omit<Grid, 'name'> {
  const rows: Cell[][] = [];
  for (const m of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const r = Number(attr(m[1], 'r'));
    if (!r || r > MAX_ROWS || !m[2]) continue;
    const cells: Cell[] = [];
    let next = 0;
    for (const c of m[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = attr(c[1], 'r');
      const col = ref ? cellRef(ref)[0] : next;
      next = col + 1;
      if (col < 0 || col >= MAX_COLS || !c[2]) continue;
      const t = attr(c[1], 't');
      const raw = c[2].match(/<v>([\s\S]*?)<\/v>/)?.[1];
      const f = c[2].match(/<f\b[^>]*>([\s\S]*?)<\/f>/)?.[1];
      let v = '';
      if (t === 's') v = strings[Number(raw)] ?? '';
      else if (t === 'inlineStr') v = textOf(c[2].match(/<is>([\s\S]*?)<\/is>/)?.[1] || '');
      else if (t === 'b') v = raw === '1' ? 'TRUE' : raw === '0' ? 'FALSE' : '';
      else if (t === 'e') v = '';
      else v = raw === undefined ? '' : t === 'str' ? decode(raw) : plainNumber(decode(raw));
      const cell: Cell = { v: v.replace(/\r\n?/g, '\n').trim() };
      if (f) cell.f = decode(f);
      if (cell.v || cell.f) cells[col] = cell;
    }
    rows[r - 1] = cells;
  }
  // A cell merged down over several rows (a topic beside its questions) belongs to each of them.
  for (const m of xml.matchAll(/<mergeCell\b[^>]*ref="([A-Z]+\d+):([A-Z]+\d+)"/gi)) {
    const [c1, r1] = cellRef(m[1]);
    const [c2, r2] = cellRef(m[2]);
    const top = rows[r1 - 1]?.[c1];
    if (!top?.v || r2 === r1 || r2 - r1 > MAX_ROWS) continue;
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= Math.min(c2, MAX_COLS - 1); c++) if (r !== r1 || c !== c1) (rows[r - 1] ||= [])[c] = { v: top.v };
  }
  const lists: Grid['lists'] = [];
  for (const m of xml.matchAll(/<dataValidation\b([^>]*)>([\s\S]*?)<\/dataValidation>/g)) {
    if (attr(m[1], 'type') !== 'list') continue;
    const f = m[2].match(/<formula1>([\s\S]*?)<\/formula1>/)?.[1];
    const literal = f && decode(f).match(/^"([\s\S]*)"$/)?.[1];
    if (!literal) continue;
    const cols = new Set<number>();
    for (const range of (attr(m[1], 'sqref') || '').split(/\s+/)) {
      const [a, b = a] = range.split(':');
      const [c1] = cellRef(a);
      const [c2] = cellRef(b);
      for (let c = c1; c >= 0 && c <= c2 && c < MAX_COLS; c++) cols.add(c);
    }
    lists.push({ cols: [...cols], values: literal.split(',').map((s) => s.trim()).filter(Boolean) });
  }
  return { rows, lists };
}

/** Every worksheet of an .xlsx file, in workbook order. Chart sheets are skipped. */
export function readXlsx(buf: Buffer): Grid[] {
  const files = unzip(buf);
  const raw = files.get('xl/workbook.xml')?.toString('utf8');
  const read = (name: string) => unprefix(files.get(name)?.toString('utf8') || '');
  if (!raw) throw new Error('This is not an Excel (.xlsx) file.');
  const wb = unprefix(raw);
  const strings = [...read('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]));
  const rels = new Map([...read('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b([^>]*)\/?>/g)].map((m) => [attr(m[1], 'Id'), attr(m[1], 'Target')]));
  const out: Grid[] = [];
  for (const m of wb.matchAll(/<sheet\b([^>]*)\/?>/g)) {
    const target = rels.get(attr(m[1], 'r:id'));
    if (!target) continue;
    const file = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
    const xml = read(file);
    if (!xml) continue;
    out.push({ name: attr(m[1], 'name') || `Sheet ${out.length + 1}`, ...readSheet(xml, strings), hidden: !!attr(m[1], 'state') && attr(m[1], 'state') !== 'visible' });
  }
  if (!out.length) throw new Error('The workbook has no worksheets.');
  return out;
}
