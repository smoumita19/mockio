// End-to-end checks for the Study Hub spreadsheet import, run from e2e-api.ts.
// Builds small workbooks in memory, and stands in for Google Sheets with a
// local server (the app is started with MOCKIO_GOOGLE_DOCS_URL pointing at it).
import http from 'node:http';

type Call = (method: string, url: string, body?: unknown) => Promise<any>;
type Ok = (cond: any, msg: string) => void;
type Cell = string | { v?: string; f?: string };

export const FAKE_GOOGLE_PORT = 5298;

// ── A minimal .xlsx writer (stored zip entries; the reader does not check CRCs) ──
function zip(files: Record<string, string>): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text, 'utf8');
    const n = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(n.length, 26);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt32LE(data.length, 20);
    dir.writeUInt32LE(data.length, 24);
    dir.writeUInt16LE(n.length, 28);
    dir.writeUInt32LE(at, 42);
    parts.push(local, n, data);
    central.push(dir, n);
    at += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, cd, end]);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const col = (i: number) => String.fromCharCode(65 + i);

interface SheetSpec {
  name: string;
  rows: Cell[][];
  lists?: { ref: string; values: string[] }[];
  merges?: string[];
}

export function xlsx(sheets: SheetSpec[]): Buffer {
  const files: Record<string, string> = {
    'xl/workbook.xml': `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`,
  };
  sheets.forEach((s, n) => {
    const rows = s.rows.map((r, i) => `<row r="${i + 1}">${r.map((c, j) => {
      const cell = typeof c === 'string' ? { v: c } : c;
      if (!cell.v && !cell.f) return '';
      const ref = `${col(j)}${i + 1}`;
      if (cell.f) return `<c r="${ref}" t="str"><f>${esc(cell.f)}</f><v>${esc(cell.v || '')}</v></c>`;
      return /^\d+(\.\d+)?$/.test(cell.v!) ? `<c r="${ref}"><v>${cell.v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${esc(cell.v!)}</t></is></c>`;
    }).join('')}</row>`).join('');
    const merges = s.merges?.length ? `<mergeCells>${s.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
    const lists = s.lists?.length ? `<dataValidations>${s.lists.map((l) => `<dataValidation type="list" sqref="${l.ref}"><formula1>"${esc(l.values.join(','))}"</formula1></dataValidation>`).join('')}</dataValidations>` : '';
    files[`xl/worksheets/sheet${n + 1}.xml`] = `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData>${merges}${lists}</worksheet>`;
  });
  return zip(files);
}

/** A workbook laid out like a real study sheet: a title above the column names, a status dropdown, a quiz whose answers are only in formulas, and revision cards. */
function studyBook(answer = 'It finds the bucket from the hash, then compares keys with equals().') {
  return xlsx([
    {
      name: 'Prep',
      rows: [
        ['MY INTERVIEW PREP'],
        ['Progress: 1 / 4'],
        ['No.', 'Topic', 'Priority', 'Interview question', 'Simple explanation', 'Interview-ready answer', 'Status'],
        ['1', 'Core Java', 'P0', 'How does a hash table resolve lookups in Java?', 'What?\nA map from keys to values.\n\nHow?\nHash, then bucket.', answer, 'Completed'],
        ['2', '', 'P1', 'Why must equals and hashCode agree?', '', 'Equal objects must land in the same bucket.', 'Needs Revision'],
        ['3', 'Kafka', 'P0', 'What is a consumer group in Kafka?', '', 'Consumers that share the partitions of a topic.', 'Learning'],
        ['4', 'Kafka', 'P2', 'Tell me about a Kafka outage you handled.', '', '', 'Not Started'],
      ],
      lists: [{ ref: 'G4:G100', values: ['Not Started', 'Learning', 'Completed', 'Needs Revision'] }],
      merges: ['A1:G1', 'B4:B5'],
    },
    {
      name: 'Quiz',
      rows: [
        ['PRACTICE QUIZ'],
        ['Question', 'A', 'B', 'C', 'D', 'Your answer', 'Result', 'Explanation', 'Difficulty'],
        ['Which list gives fast access by index?', 'LinkedList', 'ArrayList', 'TreeSet', 'HashMap', '', { f: 'IF(F3="","",IF(F3="B","Correct","Try again"))' }, { f: 'IF(F3="","",IF(F3="B","ArrayList is backed by an array.","Review it."))' }, 'Beginner'],
        ['Which map keeps keys sorted?', 'HashMap', 'LinkedHashMap', 'TreeMap', '', '', { f: 'IF(F4="","",IF(F4="C","Correct","Try again"))' }, { f: 'IF(F4="","",IF(F4="C","TreeMap is a red-black tree.","Review it."))' }, 'Advanced'],
      ],
    },
    {
      name: 'Revision',
      rows: [
        ['Comparison', 'What to remember', 'Key rule'],
        ['Stack vs Queue', 'A stack is last in, first out; a queue is first in, first out.', 'LIFO vs FIFO.'],
        ['Index scans', 'Reading an index instead of the whole table.', 'Selective filters only.'],
      ],
    },
    { name: 'Notes to self', rows: [['Remember to sleep before the interview.']] },
  ]);
}

export async function sheetChecks(call: Call, statusOf: (m: string, u: string, b?: unknown) => Promise<number>, ok: Ok) {
  const read = (buf: Buffer, fileName = 'My prep.xlsx') => call('POST', '/api/study/sheets/read', { fileName, data: buf.toString('base64') });
  const preview = (b: any, plans = b.sheets) => call('POST', '/api/study/sheets/preview', { bookId: b.bookId, plans });
  const byStatus = (rows: any[], s: string) => rows.filter((r) => r.status === s);

  // Each tab is read on its own terms.
  const book = await read(studyBook());
  const [prep, quiz, cards, notes] = book.sheets;
  const fieldOf = (p: any, header: string) => p.columns.find((c: any) => c.header === header)?.field;
  ok(book.source === 'xlsx' && book.name === 'My prep' && book.sheets.length === 4, 'an Excel file is opened and all its tabs are listed');
  ok(prep.kind === 'qa' && prep.headerRow === 3 && fieldOf(prep, 'No.') === '' && fieldOf(prep, 'Interview question') === 'question' && fieldOf(prep, 'Interview-ready answer') === 'answer' && fieldOf(prep, 'Simple explanation') === 'simple' && fieldOf(prep, 'Status') === 'status' && fieldOf(prep, 'Priority') === 'priority' && fieldOf(prep, 'Topic') === 'topic',
    'a question tab: the column names are found below a title, and each column is matched');
  ok(prep.statusMap.Completed === 'confident' && prep.statusMap['Needs Revision'] === 'needs_revision' && prep.statusMap.Learning === 'learning' && prep.statusMap['Not Started'] === 'not_started', 'status words, including the dropdown values, are matched to confidence levels');
  ok(quiz.kind === 'choice' && quiz.columns.filter((c: any) => c.field === 'option').length === 4 && fieldOf(quiz, 'Your answer') === '' && fieldOf(quiz, 'Result') === 'correct' && fieldOf(quiz, 'Explanation') === 'explanation', 'a quiz tab: options are found, and the right answer is read from its formulas');
  ok(cards.kind === 'cards' && fieldOf(cards, 'Comparison') === 'question' && fieldOf(cards, 'Key rule') === 'keyPoint', 'a revision tab of terms is read as cards');
  ok(notes.kind === 'skip' && notes.notes.length > 0, 'a tab with nothing to study is left out, with the reason');

  const p1 = await preview(book);
  const row = (q: RegExp) => p1.rows.find((r: any) => q.test(r.question));
  ok(p1.rows.length === 8 && byStatus(p1.rows, 'new').length === 8, 'the preview lists every row as new');
  ok(row(/equals and hashCode/).topic === 'Core Java', 'a topic merged over several rows belongs to each of them');
  ok(row(/outage/).answer === '' && row(/outage/).status === 'new', 'a question without an answer yet can still be imported');
  ok(row(/Stack vs Queue/).question === 'Stack vs Queue: what is the difference, and when do you choose each?' && row(/Index scans/).question === 'What should you remember about Index scans?', 'cards become questions');
  ok(row(/hash table/).confidence === 'confident' && !row(/outage/).confidence, 'the status a row would set is shown');

  const keys = p1.rows.map((r: any) => r.key).filter((k: string) => k !== 'Revision!3');
  const s1 = await call('POST', '/api/study/sheets/save', { bookId: book.bookId, plans: book.sheets, keys });
  const hub = await call('GET', '/api/study');
  const mine = hub.questions.filter((q: any) => q.from?.book === 'file:my prep');
  const find = (re: RegExp) => mine.find((q: any) => re.test(q.question));
  ok(s1.added === 7 && mine.length === 7 && !find(/Index scans/), 'only the chosen rows are imported');
  const mc = find(/fast access by index/);
  ok(mc.type === 'choice' && mc.choices.join() === 'LinkedList,ArrayList,TreeSet,HashMap' && mc.correct === 1 && /ArrayList is backed by an array/.test(mc.answer) && mc.difficulty === 1, 'a multiple-choice question keeps its options, right answer, explanation and difficulty');
  ok(find(/keeps keys sorted/).choices.length === 3 && find(/keeps keys sorted/).difficulty === 3, 'empty trailing options are dropped');
  const hash = find(/hash table/);
  ok(hash.priority === 'P0' && hash.simple.startsWith('**What?**') && hash.technology === 'Prep' && hash.from.sheet === 'Prep' && hash.origin === 'import' && hash.verification === 'unchecked', 'priority and source are kept, and headings inside a cell become bold');
  ok(hub.progress[hash.id]?.confidence === 'confident' && hub.progress[find(/hashCode agree/).id]?.confidence === 'needs_revision' && !hub.progress[find(/outage/).id], 'the status column sets progress on first import');

  // Importing again finds what came from the sheet and keeps the progress.
  await call('POST', `/api/study/questions/${hash.id}/attempt`, { result: 'wrong' });
  const again = await read(studyBook('Hash the key, pick the bucket, then compare keys with equals(). Collisions form a list or a tree.'));
  const p2 = await preview(again);
  ok(byStatus(p2.rows, 'update').length === 1 && byStatus(p2.rows, 'update')[0].matchId === hash.id && byStatus(p2.rows, 'same').length === 6 && byStatus(p2.rows, 'new').length === 1, 'a second import finds the changed row, the unchanged ones and the one left out before');
  await call('PUT', `/api/study/questions/${find(/consumer group/).id}/content`, { ...find(/consumer group/), answer: 'My own words.' });
  const p3 = await preview(again);
  ok(p3.rows.find((r: any) => /consumer group/.test(r.question)).status === 'kept', 'a question edited in Mockio is left alone');
  const s2 = await call('POST', '/api/study/sheets/save', { bookId: again.bookId, plans: again.sheets, keys: p3.rows.map((r: any) => r.key) });
  const after = await call('GET', '/api/study');
  const hash2 = after.questions.find((q: any) => q.id === hash.id);
  ok(s2.updated === 1 && s2.added === 1 && /Collisions/.test(hash2.answer) && after.progress[hash.id].confidence === 'needs_revision' && after.progress[hash.id].attempts.length === 1, 'the update keeps the id and the progress, and the sheet status does not overwrite it');
  const cg = after.questions.find((q: any) => q.from && /consumer group/.test(q.question));
  ok(cg.answer === 'My own words.', 'and the edit survives');

  // A reworded question in the same row is the same question.
  const reworded = xlsx([{ name: 'Prep', rows: [['Interview question', 'Interview-ready answer'], [''], [''], ['How does a Java hash table resolve lookups?', 'Same idea.']] }]);
  const p4 = await preview(await read(reworded));
  ok(p4.rows[0].status === 'update' && p4.rows[0].matchId === hash.id, 'a question reworded in its row updates the old one');

  // Duplicates of other material.
  const dup = await read(Buffer.from('question;answer;topic\nWhy must equals and hashCode agree?;Copy.;Java\nWhy must equals and hashCode agree in Java?;Close.;Java\nWhy must equals and hashCode agree?;Twice.;Java\n'), 'other.csv');
  ok(dup.source === 'csv' && dup.sheets[0].kind === 'qa' && dup.sheets[0].technology === 'other', 'a CSV with semicolons is read as one tab');
  const p5 = await preview(dup);
  ok(p5.rows.map((r: any) => r.status).join() === 'duplicate,similar,duplicate', 'questions already in the Study Hub from another sheet are found, exact or close');

  // CSV with group headings and no column names.
  const loose = await read(Buffer.from('Streams\nWhat is a lazy stream?,Nothing runs until a terminal operation.\nWhat does flatMap do?,It maps each item to a stream and joins them.\nOptional\nWhen should you use Optional?,As a return type that may be empty.\n'), 'loose.csv');
  const lp = loose.sheets[0];
  ok(lp.headerRow === 0 && lp.kind === 'qa' && lp.columns[0].field === 'question' && lp.columns[1].field === 'answer', 'a CSV without column names is read from what the cells hold');
  const p6 = await preview(loose);
  ok(p6.rows.length === 3 && p6.rows[2].topic === 'Optional' && p6.rows[0].topic === 'Streams', 'a heading row sets the topic of the rows under it');

  // The user corrects the guess.
  const fixed = await preview(book, book.sheets.map((s: any) => (s.sheet === 'Prep' ? { ...s, technology: 'Java prep', columns: s.columns.map((c: any) => (c.header === 'Simple explanation' ? { ...c, field: '' } : c)) } : s)));
  ok(fixed.rows.filter((r: any) => r.sheet === 'Prep').every((r: any) => r.technology === 'Java prep'), 'a changed subject is used');
  ok((await statusOf('POST', '/api/study/sheets/preview', { bookId: book.bookId, plans: [{ ...prep, columns: prep.columns.map((c: any) => ({ ...c, field: c.field === 'question' ? '' : c.field })) }] })) === 400, 'a tab without a question column is refused');
  ok((await statusOf('POST', '/api/study/sheets/preview', { bookId: 'gone', plans: book.sheets })) === 400, 'an expired workbook asks to open the file again');
  ok((await statusOf('POST', '/api/study/sheets/read', { fileName: 'x.xlsx', data: Buffer.from('not a zip').toString('base64') })) === 400 && (await statusOf('POST', '/api/study/sheets/read', { fileName: 'x.pdf', data: 'aGk=' })) === 400, 'files that are not spreadsheets are refused');

  // Google Sheets: shared sheets are downloaded as Excel, private ones explain how to share.
  const google = http.createServer((req, res) => {
    if (req.url === '/spreadsheets/d/1SharedSheetAbcdefghijklmnopqrstuvwxyz/export?format=xlsx') {
      res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="Prep.xlsx"; filename*=UTF-8''Interview%20Prep.xlsx` });
      res.end(studyBook());
    } else if (req.url?.startsWith('/spreadsheets/d/1PrivateSheet')) {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<html>Sign in</html>');
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise<void>((r) => google.listen(FAKE_GOOGLE_PORT, '127.0.0.1', () => r()));
  try {
    const g = await call('POST', '/api/study/sheets/read', { url: 'https://docs.google.com/spreadsheets/d/1SharedSheetAbcdefghijklmnopqrstuvwxyz/edit?gid=22#gid=22' });
    ok(g.source === 'google' && g.name === 'Interview Prep' && g.sheets[1].kind === 'choice', 'a shared Google Sheet is read with its formulas');
    const gp = await preview(g);
    ok(byStatus(gp.rows, 'duplicate').length === 8, 'it is its own source: rows already imported from a file are duplicates, not its own imports');
    const priv = await fetch('http://127.0.0.1:5299/api/study/sheets/read', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: 'https://docs.google.com/spreadsheets/d/1PrivateSheetAbcdefghijklmnopqrstuvwx/edit' }) }).then((r) => r.json());
    ok(/Anyone with the link/.test(priv.error), 'a private sheet explains how to share it');
    ok((await statusOf('POST', '/api/study/sheets/read', { url: 'https://example.com/sheet' })) === 400, 'other links are refused');
  } finally {
    google.close();
  }

  // A row that matches a starter pack question, added as the user's own version, keeps the sheet's status.
  const builtInQ = (await call('GET', '/api/study')).questions.find((q: any) => q.id === 'lru-cache').question;
  const own = await read(xlsx([{ name: 'Own', rows: [['Question', 'Answer', 'Status'], [builtInQ, 'My own answer about a hash map and a linked list.', 'Completed']] }]), 'Own version.xlsx');
  const ownRows = (await preview(own)).rows;
  await call('POST', '/api/study/sheets/save', { bookId: own.bookId, plans: own.sheets, keys: ownRows.map((r: any) => r.key) });
  const ownHub = await call('GET', '/api/study');
  const ownQ = ownHub.questions.find((q: any) => q.from?.book === 'file:own version');
  ok(ownRows[0].matchBuiltIn && ownQ && ownHub.progress[ownQ.id]?.confidence === 'confident', 'your own version of a starter pack question keeps the status from the sheet');

  // Diagrams in a sheet, and workbooks whose XML names every element with a prefix (<x:sheet>), as the .NET Open XML SDK writes them.
  const pic = await read(xlsx([{ name: 'Visual', rows: [
    ['Question', 'Answer', 'Diagram'],
    ['How does a request reach the database in a layered app?', 'Controller, then service, then repository.', 'flowchart LR\n  A["Controller"] --> B["Service"] --> C["Repository"]'],
    ['What does a load balancer sit in front of?', 'A pool of identical servers.', 'https://example.com/lb.png'],
  ] }]), 'Visual prep.xlsx');
  ok(fieldOf(pic.sheets[0], 'Diagram') === 'diagram', 'a Diagram column is recognised');
  const picRows = (await preview(pic)).rows;
  await call('POST', '/api/study/sheets/save', { bookId: pic.bookId, plans: pic.sheets, keys: picRows.map((r: any) => r.key) });
  const drawn = (await call('GET', '/api/study')).questions.filter((q: any) => q.from?.book === 'file:visual prep');
  ok(drawn.length === 2 && drawn.some((q: any) => q.diagram?.startsWith('flowchart LR\n')) && drawn.some((q: any) => q.diagram === 'https://example.com/lb.png'), 'and its diagrams are imported with the questions');
  const prefixed = xlsx([{ name: 'Guide', rows: [['Question', 'Answer'], ['What is a thread pool for?', 'Reusing threads instead of making one per task.']] }]);
  const files = new Map<string, string>();
  { // Rewrite the workbook with x: prefixes on every element.
    const z = prefixed;
    let at = z.readUInt32LE(z.lastIndexOf(Buffer.from('PK\x05\x06')) + 16);
    while (z.readUInt32LE(at) === 0x02014b50) {
      const [size, nameLen, local] = [z.readUInt32LE(at + 20), z.readUInt16LE(at + 28), z.readUInt32LE(at + 42)];
      const start = local + 30 + z.readUInt16LE(local + 26);
      files.set(z.toString('utf8', at + 46, at + 46 + nameLen), z.toString('utf8', start, start + size));
      at += 46 + nameLen;
    }
  }
  const px = (x: string) => x.replace(/<(\/?)(?!\?)([A-Za-z]\w*)/g, '<$1x:$2').replace(/ xmlns=/, ' xmlns:x=');
  const rewritten = zip(Object.fromEntries([...files].map(([n, t]) => [n, n.endsWith('.rels') ? t : px(t)])));
  const pb = await read(rewritten, 'Prefixed.xlsx');
  ok(pb.sheets.length === 1 && pb.sheets[0].kind === 'qa' && (await preview(pb)).rows.length === 1, 'a workbook with prefixed XML elements opens');

  // Questions the user writes, and the starter pack.
  const mineQ = await call('POST', '/api/study/questions', { technology: 'System design', topic: 'Caching', question: 'Which cache policy evicts the least recently used item?', choices: ['FIFO', 'LRU', 'LFU'], correct: 1, answer: 'LRU drops the item unused for longest.' });
  ok(mineQ.origin === 'manual' && mineQ.type === 'choice' && mineQ.correct === 1, 'a question can be written by hand, also as multiple choice');
  ok((await statusOf('POST', '/api/study/questions', { technology: 'X', topic: 'Y', question: 'Which cache policy evicts the least recently used item?', answer: 'Again' })) === 400 && (await statusOf('POST', '/api/study/questions', { technology: 'X', topic: 'Y', question: 'Pick one', choices: ['a', 'b'], answer: 'a' })) === 400, 'a copy, or a choice question without its right option, is refused');
  const edited = await call('PUT', `/api/study/questions/${mineQ.id}/content`, { technology: 'System design', topic: 'Caching', question: 'What does an LRU cache evict?', answer: 'The least recently used item.', type: 'concept' });
  ok(edited.type === 'concept' && edited.choices === undefined && edited.question === 'What does an LRU cache evict?', 'and changed, also from multiple choice to a normal question');
  ok((await statusOf('PUT', '/api/study/questions/lru-cache/content', { technology: 'a', topic: 'b', question: 'c', answer: 'd' })) === 400, 'built-in questions cannot be changed');
  const interview = await call('POST', '/api/sessions', { role: 'backend', format: 'drill', mode: 'mock', source: { kind: 'study', questionIds: [mc.id], label: 'Quiz' } });
  ok(/A\. LinkedList\nB\. ArrayList/.test(interview.questions[0].prompt), 'an interview reads out the options of a multiple-choice question');
  await call('DELETE', `/api/sessions/${interview.session.id}`);

  const total = hub.questions.length;
  const off = await call('PUT', '/api/study/starter-pack', { show: false });
  const hidden = await call('GET', '/api/study');
  ok(off.starterPack === false && hidden.starterPack === false && hidden.hiddenBuiltIn > 100 && hidden.questions.every((q: any) => q.origin !== 'built-in'), 'the starter pack can be hidden');
  ok(!!hidden.progress['lru-cache'] || !!hidden.progress.deadlock, 'and its progress is kept');
  await call('PUT', '/api/study/starter-pack', { show: true });
  ok((await call('GET', '/api/study')).questions.length >= total, 'and shown again');
}
