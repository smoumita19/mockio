// One workbook per notes folder: an "All terms" tab with duplicates merged,
// then one tab per PDF.
import writeXlsxFile, { type Row } from 'write-excel-file/node';
import type { NoteDoc, NoteTerm } from '../shared/types.js';
import { mergeKey } from './engine/notes.js';

// Excel's cell limit is 32,767 characters.
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '').slice(0, 32000);

/** Tab names: 31 characters at most, no []:*?/\, unique ignoring case. */
export function tabName(raw: string, used: Set<string>): string {
  const base = clean(raw).replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').replace(/^[' ]+|[' ]+$/g, '') || 'PDF';
  // Cut between words, and do not leave a dangling dash or dot.
  const short = (max: number) => {
    if (base.length <= max) return base;
    const cut = base.slice(0, max + 1).lastIndexOf(' ');
    return base.slice(0, cut > max / 2 ? cut : max).replace(/[^\p{L}\p{N})+#]+$/u, '') || base.slice(0, max);
  };
  let name = short(31);
  for (let i = 2; used.has(name.toLowerCase()) || name.toLowerCase() === 'history'; i++) {
    const tail = ` (${i})`;
    name = short(31 - tail.length) + tail;
  }
  used.add(name.toLowerCase());
  return name;
}

const WIDTHS: [string, number][] = [
  ['Topic', 20], ['Term', 26], ['Definition', 52], ['Example', 52], ['Example from', 13], ['Likely question', 38], ['Interview answer', 75],
];

interface Line {
  t: NoteTerm;
  where: string;
}

function sheetRows(lines: Line[], whereLabel: string): Row[] {
  const head = [...WIDTHS.map(([h]) => h), whereLabel].map((value) => ({
    value, type: String, fontWeight: 'bold' as const, textColor: '#ffffff', backgroundColor: '#5443d6', alignVertical: 'center' as const, height: 24,
  }));
  const body = lines.map(({ t, where }) =>
    [t.topic, t.term, t.definition, t.example, t.example ? (t.exampleSource === 'pdf' ? 'The PDF' : 'AI-added') : '', t.question, t.answer, where].map((v, i) => ({
      value: clean(v) || undefined,
      type: String,
      wrap: true,
      alignVertical: 'top' as const,
      ...(i === 1 ? { fontWeight: 'bold' as const } : {}),
      // Amber marks the rows the app could not bring up to standard.
      ...(t.needsReview ? { backgroundColor: '#fdf0d6' } : {}),
    })),
  );
  return [head, ...body] as Row[];
}

/** The best version of a term: the user's own edit first, then one that passed the checks, then the fuller answer. */
function better(a: NoteTerm, b: NoteTerm): NoteTerm {
  if (!!a.edited !== !!b.edited) return a.edited ? a : b;
  if (!!a.needsReview !== !!b.needsReview) return a.needsReview ? b : a;
  return b.answer.length > a.answer.length ? b : a;
}

export function mergeAcross(docs: NoteDoc[]): Line[] {
  const groups: { t: NoteTerm; from: Map<string, Set<number>> }[] = [];
  const byKey = new Map<string, (typeof groups)[number]>();
  for (const d of docs)
    for (const t of d.terms) {
      const keys = mergeKey(t.term);
      let g = keys.map((k) => byKey.get(k)).find(Boolean);
      if (!g) groups.push((g = { t, from: new Map() }));
      else g.t = better(g.t, t);
      for (const k of keys) if (!byKey.has(k)) byKey.set(k, g);
      const pages = g.from.get(d.fileName) || new Set<number>();
      t.pages.forEach((p) => pages.add(p));
      g.from.set(d.fileName, pages);
    }
  return groups
    .map(({ t, from }) => ({
      t,
      where: [...from].map(([f, p]) => `${f}${p.size ? `, p. ${[...p].sort((a, b) => a - b).join(', ')}` : ''}`).join('\n'),
    }))
    .sort((a, b) => a.t.topic.localeCompare(b.t.topic) || a.t.term.localeCompare(b.t.term));
}

export async function folderWorkbook(docs: NoteDoc[]): Promise<Buffer> {
  const withTerms = docs.filter((d) => d.terms.length);
  if (!withTerms.length) throw new Error('This folder has no finished notes yet.');
  const used = new Set<string>();
  const sheet = (name: string, lines: Line[], where: string, whereWidth: number) => ({
    sheet: tabName(name, used),
    data: sheetRows(lines, where),
    columns: [...WIDTHS.map(([, width]) => ({ width })), { width: whereWidth }],
    stickyRowsCount: 1,
    stickyColumnsCount: 2,
    // Explicit range: the library cannot work it out when there are several sheets.
    autoFilter: { from: { row: 1, column: 1 }, to: { row: lines.length + 1, column: WIDTHS.length + 1 } },
    orientation: 'landscape' as const,
  });
  return writeXlsxFile(
    [
      sheet('All terms', mergeAcross(withTerms), 'Source', 34),
      ...withTerms.map((d) => sheet(d.fileName.replace(/\.pdf$/i, ''), d.terms.map((t) => ({ t, where: t.pages.join(', ') })), 'Page', 10)),
    ],
    { fontFamily: 'Calibri', fontSize: 11 },
  ).toBuffer();
}
