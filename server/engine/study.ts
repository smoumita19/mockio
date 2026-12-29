// Study Hub: the question bank (built-in files plus the user's imports),
// what the user knows, imports, and interviews on chosen questions.
// Studying never calls an AI; diagrams and AI-written cards are in studyExtras.ts.
import type { PracticeSource, QuizVerdict, Session, StudyAttempt, StudyConfidence, StudyImportResult, StudyProgress, StudyQuestion } from '../../shared/types.js';
import { CONFIDENCE_CHOICES, MASTERY_PASSES, MOCK_TECHNOLOGY } from '../../shared/types.js';
import { skillLabel } from '../content/skills.js';
import type { Question, SkillRef } from '../content/questions.js';
import { cleanStudyQuestion, loadStudyFiles } from '../content/studyFiles.js';
import { store, uid } from '../store.js';
import { getSettings, saveSettings } from '../settings.js';
import { getQuestion } from './bank.js';
import { answersFor } from './demo.js';
import { intervalDays, SR_MAX_BOX } from './progress.js';
import type { RoleRef } from './roles.js';

const DAY = 86400000;
const KEEP_ATTEMPTS = 50;

const builtIn = loadStudyFiles();
for (const p of builtIn.problems) console.warn('[study] left out:', p);
const BUILT_IN = new Map(builtIn.questions.map((q) => [q.id, q]));

/** The built-in questions are a starter pack the user can hide; hiding keeps the progress on them. */
const starterPack = () => getSettings().studyStarterPack !== false;
/** The questions the user sees. */
export const allStudy = () => [...(starterPack() ? BUILT_IN.values() : []), ...store.all<StudyQuestion>('studyquestions')];
export const getStudyQuestion = (id: string) => BUILT_IN.get(id) || store.get<StudyQuestion>('studyquestions', id);
const getProgress = (id: string): StudyProgress => store.get<StudyProgress>('studyprogress', id) || { id, confidence: 'not_started', attempts: [], passes: 0 };
const save = (p: StudyProgress) => store.put('studyprogress', p.id, p);

function need(id: string): StudyQuestion {
  const q = getStudyQuestion(id);
  if (!q) throw new Error('Question not found');
  return q;
}

export function studyOverview(): { questions: StudyQuestion[]; progress: Record<string, StudyProgress>; starterPack: boolean; hiddenBuiltIn: number } {
  const on = starterPack();
  return { questions: allStudy(), progress: Object.fromEntries(store.all<StudyProgress>('studyprogress').map((p) => [p.id, p])), starterPack: on, hiddenBuiltIn: on ? 0 : BUILT_IN.size };
}

export function setStarterPack(show: unknown): { starterPack: boolean } {
  if (typeof show !== 'boolean') throw new Error('Say whether to show the starter pack');
  saveSettings({ studyStarterPack: show });
  return { starterPack: show };
}

// ── What the user knows ────────────────────────────────────────────────
const due = (box: number) => Date.now() + intervalDays(box, getSettings()) * DAY;

/** Changes the user makes themselves: confidence, bookmark, and "I checked this answer". */
export function updateStudy(id: string, b: { confidence?: unknown; bookmarked?: unknown; verified?: unknown }): StudyProgress {
  need(id);
  const p = getProgress(id);
  if (b.confidence !== undefined) {
    const c = b.confidence as StudyConfidence;
    if (c === 'mastered') throw new Error(`"Mastered" is earned by passing ${MASTERY_PASSES} reviews, so it cannot be chosen.`);
    if (!CONFIDENCE_CHOICES.includes(c)) throw new Error('Unknown confidence level');
    if (p.confidence === 'mastered' || c === 'needs_revision' || c === 'not_started') p.passes = p.box = 0;
    p.confidence = c;
    p.dueAt = c === 'not_started' ? undefined : c === 'needs_revision' ? Date.now() : p.dueAt ?? due(c === 'confident' ? 1 : 0);
  }
  if (typeof b.bookmarked === 'boolean') p.bookmarked = b.bookmarked;
  if (typeof b.verified === 'boolean') p.verifiedAt = b.verified ? Date.now() : undefined;
  return save(p);
}

/** Add an attempt. A pass moves the schedule only when a review is due, so repeating a question in one sitting cannot earn "mastered". */
function attempt(p: StudyProgress, a: Omit<StudyAttempt, 'ts' | 'counted'>, trusted = true) {
  const now = Date.now();
  const counted = trusted && (a.result !== 'right' || !p.passes || (p.dueAt ?? 0) <= now);
  p.attempts = [...p.attempts, { ...a, ts: now, counted }].slice(-KEEP_ATTEMPTS);
  p.lastStudiedAt = now;
  if (counted && a.result === 'right') {
    p.passes += 1;
    p.box = Math.min(SR_MAX_BOX, (p.box ?? 0) + 1);
    p.dueAt = due(p.box);
    p.confidence = p.passes >= MASTERY_PASSES ? 'mastered' : p.passes > 1 || p.confidence === 'confident' ? 'confident' : 'learning';
  } else if (counted && a.result === 'partly') {
    p.dueAt = due(0);
    p.confidence = 'learning';
  } else if (counted) {
    p.passes = p.box = 0;
    p.dueAt = due(0);
    p.confidence = 'needs_revision';
  }
}

/** The user answered from memory, revealed the answer and rated themselves. */
/** The confidence a spreadsheet's status column gives a question that has no progress yet. */
export function seedConfidence(id: string, c: StudyConfidence) {
  if (c === 'not_started' || store.get<StudyProgress>('studyprogress', id)) return;
  save({ ...getProgress(id), confidence: c === 'mastered' ? 'confident' : c, dueAt: c === 'needs_revision' ? Date.now() : due(c === 'learning' ? 0 : 1) });
}

export function rateStudy(id: string, result: unknown): StudyProgress {
  need(id);
  if (!['right', 'partly', 'wrong'].includes(result as string)) throw new Error('Unknown rating');
  const p = getProgress(id);
  attempt(p, { result: result as QuizVerdict, via: 'recall' });
  return save(p);
}

/** After the user taught a question to the end. */
export function recordTeaching(id: string, result: QuizVerdict, teachingId: string) {
  if (!getStudyQuestion(id)) return;
  const p = getProgress(id);
  attempt(p, { result, via: 'teach', sessionId: teachingId });
  save(p);
}

/** After an interview on Study Hub questions is graded. A re-grade only corrects the recorded result. */
export function recordInterview(s: Session) {
  const changed: StudyProgress[] = [];
  for (const r of s.feedback?.perQuestion || []) {
    const id = getQuestion(r.questionId)?.generated?.studyId;
    if (!id || !getStudyQuestion(id) || !answersFor(s, r.questionId).length) continue;
    const knows = r.points.filter((x) => x.skill === 'study-knowledge').every((x) => x.met);
    const helped = s.mode === 'coaching' || s.hints.some((h) => h.questionId === r.questionId);
    const result: QuizVerdict = !knows ? 'wrong' : helped || !r.points.every((x) => x.met) ? 'partly' : 'right';
    const p = getProgress(id);
    const before = p.attempts.find((a) => a.sessionId === s.id);
    if (before) before.result = result;
    // Without AI the grader only looks for keywords, which is too weak to change the schedule.
    else attempt(p, { result, via: 'interview', sessionId: s.id }, s.feedback!.source === 'ai');
    changed.push(p);
  }
  if (changed.length) store.putMany('studyprogress', changed);
}

// ── Interviews ─────────────────────────────────────────────────────────
/** Questions not asked before come first, then the ones that most need work, in random order within each group. */
export function pickForInterview(ids: string[], count: number, asked: string[] = []): StudyQuestion[] {
  const rank = (id: string) => {
    const p = getProgress(id);
    return (asked.includes(`study-${id}`) ? 10 : 0) + (p.confidence === 'needs_revision' ? 0 : (p.dueAt ?? Infinity) <= Date.now() ? 1 : p.confidence === 'mastered' ? 3 : 2);
  };
  return ids
    .map((id) => ({ q: getStudyQuestion(id), rank: rank(id), r: Math.random() }))
    .filter((x): x is typeof x & { q: StudyQuestion } => !!x.q)
    .sort((a, b) => a.rank - b.rank || a.r - b.r)
    .slice(0, count)
    .map((x) => x.q);
}

/** A Study Hub question in the form the interview engine asks and grades. */
export function studySession(q: StudyQuestion, ref: RoleRef, source: PracticeSource): Question {
  const right = q.choices && q.correct !== undefined ? q.choices[q.correct] : undefined;
  const skills: SkillRef[] = [['study-knowledge', q.keywords.length ? q.keywords : [...terms(right || q.question)]]];
  if (q.alternatives) skills.push('tradeoffs');
  // Asked aloud, a multiple-choice question reads its options and asks for the reason too.
  const prompt = q.choices ? `${q.question}\n\n${q.choices.map((c, i) => `${String.fromCharCode(65 + i)}. ${c}`).join('\n')}\n\nWhich one, and why?` : q.question;
  return {
    id: `study-${q.id}`, roles: [ref.role], round: 'technical', prompt, skills, difficulty: q.difficulty, tags: [],
    nudge: 'Start with a one-sentence answer, then explain how it works.',
    outline: [q.answer, q.followUps.length ? `Good follow-ups: ${q.followUps.map((f) => f.question).join(' ')}` : ''].filter(Boolean).join('\n\n'),
    generated: { at: Date.now(), by: 'study', studyId: q.id, basis: `${q.technology}, ${q.topic}`, urls: q.sources.map((x) => x.url), source, roleTitle: ref.role === 'custom' ? ref.customRole?.title : undefined },
  };
}

// ── Import ─────────────────────────────────────────────────────────────
export const STOP = new Set('a an and are as at be by can do does explain for from give how in into is it its me of on or tell that the their them then there they this to use used uses using was we what whats when where which who why will with would you your difference between describe about'.split(' '));
const stem = (w: string) => (w.length > 4 ? w.replace(/(ally|al|ly|ing|ed|es|s)$/, '') : w);
/** The words that make a question what it is. */
export function terms(s: string): Set<string> {
  return new Set((s.toLowerCase().match(/[\p{L}\p{N}+#@]+/gu) || []).filter((w) => !STOP.has(w)).map(stem));
}
export const key = (s: string) => (s.toLowerCase().match(/[\p{L}\p{N}+#@=!<>]+/gu) || []).join(' ');
export function similarity(a: Set<string>, b: Set<string>): number {
  const both = [...a].filter((x) => b.has(x)).length;
  return both / (a.size + b.size - both || 1);
}

export function parseCsv(src: string, sep = ','): string[][] {
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  const s = src.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') cell += s[++i];
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === sep || c === '\n') {
      rows[rows.length - 1].push(cell);
      cell = '';
      if (c === '\n') rows.push([]);
    } else cell += c;
  }
  if (quoted) throw new Error('The CSV has a quote that is never closed.');
  rows[rows.length - 1].push(cell);
  return rows;
}

function records(format: unknown, src: string): { row: number; data: unknown }[] {
  if (format === 'csv') {
    const [head, ...rows] = parseCsv(src);
    if (!head.some((h) => /^question$/i.test(h.trim()))) throw new Error('The first row of the CSV must hold the column names, including technology, topic, question and answer.');
    return rows.map((r, i) => ({ row: i + 2, data: Object.fromEntries(head.map((h, n) => [h, r[n] ?? ''])), blank: r.every((c) => !c.trim()) })).filter((r) => !r.blank);
  }
  if (format !== 'json') throw new Error('Choose a CSV or JSON file.');
  let data: any;
  try {
    data = JSON.parse(src.replace(/^﻿/, ''));
  } catch (e: any) {
    throw new Error(`This is not valid JSON: ${e.message}`);
  }
  const all = Array.isArray(data) ? data : data?.questions;
  if (!Array.isArray(all)) throw new Error('The JSON must be a list of questions, or an object with a "questions" list.');
  return all.map((d, i) => ({ row: i + 1, data: d }));
}

/** Check every row and add the good ones. `dryRun` only reports; `allowSimilar` adds near-duplicates too, but never exact ones. */
export function importStudy(b: { format?: unknown; text?: unknown; dryRun?: unknown; allowSimilar?: unknown }): StudyImportResult {
  const src = typeof b.text === 'string' ? b.text : '';
  if (!src.trim()) throw new Error('The file is empty.');
  const rows = records(b.format, src);
  if (!rows.length) throw new Error('There are no questions in this file.');
  if (rows.length > 5000) throw new Error('Import at most 5,000 questions at a time.');
  const known = allStudy().map((q) => ({ question: q.question, key: key(q.question), terms: terms(q.question) }));
  const out: StudyImportResult = { added: 0, duplicates: [], invalid: [] };
  const add: StudyQuestion[] = [];
  for (const { row, data } of rows) {
    const { question: q, errors } = cleanStudyQuestion(data);
    if (errors.length) {
      out.invalid.push({ row, question: q.question, errors });
      continue;
    }
    const me = { question: q.question, key: key(q.question), terms: terms(q.question) };
    const exact = known.find((k) => k.key === me.key);
    const same = exact || (!b.allowSimilar && me.terms.size > 1 ? known.find((k) => similarity(k.terms, me.terms) >= 0.75) : undefined);
    if (same) {
      out.duplicates.push({ row, question: q.question, sameAs: same.question, exact: !!exact });
      continue;
    }
    known.push(me);
    add.push({ ...q, id: uid('sq'), verification: 'unchecked', origin: 'import' });
  }
  out.added = add.length;
  if (!b.dryRun && add.length) store.putMany('studyquestions', add);
  return out;
}

// ── Questions the user writes or changes ───────────────────────────────
const EDITABLE = ['technology', 'topic', 'subtopic', 'question', 'answer', 'simple', 'example', 'diagram', 'difficulty', 'type', 'priority', 'keywords', 'choices', 'correct'] as const;
function input(b: unknown): Record<string, unknown> {
  const src = (b && typeof b === 'object' ? b : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of EDITABLE) if (src[k] !== undefined) out[k] = src[k];
  return out;
}
function cleaned(raw: Record<string, unknown>, answerOptional = false) {
  const { question, errors } = cleanStudyQuestion(raw, { answerOptional });
  if (errors.length) throw new Error(errors.join('. '));
  return question;
}

export function createStudyQuestion(b: unknown): StudyQuestion {
  const q = cleaned(input(b));
  const same = allStudy().find((x) => key(x.question) === key(q.question));
  if (same) throw new Error(`This question is already in the Study Hub: “${same.question}”`);
  const out: StudyQuestion = { ...q, id: uid('sq'), verification: 'unchecked', origin: 'manual', updatedAt: Date.now() };
  return store.put('studyquestions', out.id, out);
}

/** Change a question that is not built in. The fields the form does not show are kept; an imported one is then left alone by later imports. */
export function editStudyQuestion(id: string, b: unknown): StudyQuestion {
  const old = need(id);
  if (old.origin === 'built-in') throw new Error('Built-in questions cannot be changed. Write your own version with “New question”.');
  const patch = input(b);
  const choice = patch.type === 'choice' || (patch.type === undefined && Array.isArray(patch.choices) && patch.choices.length > 0);
  const { choices: _c, correct: _r, ...rest } = old;
  const q = cleaned({ ...rest, ...(choice ? {} : { type: patch.type && patch.type !== 'choice' ? patch.type : old.type === 'choice' ? 'concept' : old.type }), ...patch, ...(choice ? { type: 'choice' } : { choices: undefined, correct: undefined }) }, !old.answer);
  const same = allStudy().find((x) => x.id !== id && key(x.question) === key(q.question));
  if (same) throw new Error(`Another question already says this: “${same.question}”`);
  const out: StudyQuestion = { ...q, id, verification: old.verification, origin: old.origin, from: old.from, fromSession: old.fromSession, edited: old.origin === 'import' ? true : old.edited, updatedAt: Date.now() };
  return store.put('studyquestions', id, out);
}

export function deleteStudyQuestion(id: string) {
  if (need(id).origin === 'built-in') throw new Error('Built-in questions cannot be deleted.');
  store.remove('studyquestions', id);
  store.remove('studyprogress', id);
}

// ── Saving from a mock interview review ────────────────────────────────
const firstSkill = (q?: Question): { id: string; keywords: string[] } | undefined => {
  const r = q?.skills.find((x) => (typeof x === 'string' ? x : x[0]) !== 'study-knowledge');
  return r ? (typeof r === 'string' ? { id: r, keywords: [] } : { id: r[0], keywords: r[1] || [] }) : undefined;
};

/** Which questions of a graded session are already in the Study Hub (saved earlier, or the same question). */
export function savedFromSession(sessionId: string): Record<string, string> {
  const s = store.get<Session>('sessions', sessionId);
  if (!s?.feedback) return {};
  const known = allStudy().map((q) => ({ id: q.id, key: key(q.question), from: q.fromSession }));
  const out: Record<string, string> = {};
  for (const r of s.feedback.perQuestion) {
    const k = key(r.prompt);
    const hit = known.find((x) => x.from?.sessionId === sessionId && x.from.questionId === r.questionId) || known.find((x) => x.key === k);
    if (hit) out[r.questionId] = hit.id;
  }
  return out;
}

/** Save the questions (and model answers) of a graded session to the Study Hub, grouped under "Mock interview questions" by skill. */
export function saveFromSession(sessionId: string, questionIds?: string[]): { added: number; skipped: number; saved: Record<string, string> } {
  const s = store.get<Session>('sessions', sessionId);
  if (!s?.feedback) throw new Error('This session has no feedback yet.');
  const already = savedFromSession(sessionId);
  const add: StudyQuestion[] = [];
  let skipped = 0;
  for (const r of s.feedback.perQuestion) {
    if (questionIds && !questionIds.includes(r.questionId)) continue;
    if (already[r.questionId]) {
      skipped++;
      continue;
    }
    const answer = r.modelAnswer?.trim();
    if (!answer) {
      skipped++;
      continue;
    }
    const bank = getQuestion(r.questionId);
    const skill = firstSkill(bank);
    const id = uid('sq');
    add.push({
      id, technology: MOCK_TECHNOLOGY, topic: skill ? skillLabel(skill.id) : 'General', subtopic: 'General',
      type: 'scenario', difficulty: bank?.difficulty ?? 2, levels: ['mid', 'senior'],
      question: r.prompt, answer: answer.slice(0, 8000), pros: [], cons: [], mistakes: [],
      followUps: (r.followupAnswers || []).filter((f) => f.question && f.answer).map((f) => ({ question: f.question, answer: f.answer })),
      keywords: skill?.keywords.map((k) => k.toLowerCase()) ?? [], sources: [], verification: 'unchecked', origin: 'mock',
      fromSession: { sessionId, questionId: r.questionId },
    });
    already[r.questionId] = id;
  }
  if (add.length) store.putMany('studyquestions', add);
  return { added: add.length, skipped, saved: already };
}
