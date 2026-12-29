// Tiny JSON-file store. Single user, so every collection lives in memory and
// is flushed atomically (write temp file, then rename) after each change.
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = process.env.DATA_DIR || path.resolve(process.cwd(), 'data');
const FILE = path.join(DATA_DIR, 'db.json');

type Collections = 'sessions' | 'loops' | 'progress' | 'stories' | 'settings' | 'questions' | 'problems' | 'notefolders' | 'notes' | 'notechats' | 'resume' | 'quizzes' | 'studyquestions' | 'studyprogress' | 'studyextras' | 'studycards' | 'teachings';
type DB = Record<Collections, Record<string, any>>;

let db: DB = load();

function empty(): DB {
  return { sessions: {}, loops: {}, progress: {}, stories: {}, settings: {}, questions: {}, problems: {}, notefolders: {}, notes: {}, notechats: {}, resume: {}, quizzes: {}, studyquestions: {}, studyprogress: {}, studyextras: {}, studycards: {}, teachings: {} };
}

function load(): DB {
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    return { ...empty(), ...raw };
  } catch {
    return empty();
  }
}

function flush() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
  fs.renameSync(tmp, FILE);
}

export const store = {
  all<T>(c: Collections): T[] {
    return Object.values(db[c]) as T[];
  },
  get<T>(c: Collections, id: string): T | undefined {
    return db[c][id] as T | undefined;
  },
  put<T>(c: Collections, id: string, value: T): T {
    db[c][id] = value;
    flush();
    return value;
  },
  /** Save many records with one write to disk. */
  putMany<T extends { id: string }>(c: Collections, values: T[]) {
    for (const v of values) db[c][v.id] = v;
    flush();
  },
  remove(c: Collections, id: string) {
    delete db[c][id];
    flush();
  },
  exportAll(): DB {
    return JSON.parse(JSON.stringify(db));
  },
  importAll(data: Partial<DB>) {
    db = { ...empty(), ...data } as DB;
    flush();
  },
  file: FILE,
};

export function uid(prefix = ''): string {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
