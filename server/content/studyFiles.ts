// Reads the built-in Study Hub content: one Markdown file per topic in
// study/<technology>/. Adding a technology or topic means adding a file, with
// no code changes. The same cleaning is used for imported questions.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { StudyLevel, StudyQuestion, StudyType } from '../../shared/types.js';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'study');
const LEVELS: StudyLevel[] = ['junior', 'mid', 'senior'];
const TYPES: StudyType[] = ['concept', 'comparison', 'scenario', 'choice'];
export const DIFFICULTY: Record<string, 1 | 2 | 3> = {
  '1': 1, '2': 2, '3': 3, easy: 1, medium: 2, hard: 3, beginner: 1, basic: 1, intermediate: 2, moderate: 2, advanced: 3, expert: 3, difficult: 3,
};
const MAX = 8000;

const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');
const list = (v: unknown, sep = /\r?\n|\s*\|\s*/) =>
  (Array.isArray(v) ? v.map(text) : text(v).split(sep)).map((s) => s.replace(/^[-*]\s+/, '').trim()).filter(Boolean);

function followUps(v: unknown): StudyQuestion['followUps'] {
  if (Array.isArray(v)) return v.map((f) => ({ question: text(f?.question), answer: text(f?.answer) })).filter((f) => f.question && f.answer);
  return list(v).map((s) => s.split(/\s*::\s*/)).filter((p) => p[0] && p[1]).map(([question, ...answer]) => ({ question, answer: answer.join(' ') }));
}

function sources(v: unknown, errors: string[]): StudyQuestion['sources'] {
  return (Array.isArray(v) ? v : list(v)).flatMap((s: any) => {
    const raw = typeof s === 'string' ? (s.match(/^\[(.+)\]\((.+)\)$/)?.slice(1) ?? [s, s]) : [text(s?.title) || text(s?.url), text(s?.url)];
    if (!/^https?:\/\/[^\s]+$/i.test(raw[1])) {
      errors.push(`Source is not a web address: ${raw[1].slice(0, 80) || '(empty)'}`);
      return [];
    }
    return [{ title: raw[0].slice(0, 200), url: raw[1] }];
  });
}

/** Turn loose fields (any letter case, spaces or dashes in the names) into a question, with the reasons it cannot be used. */
/** `answerOptional`: a spreadsheet may list questions whose answers are still to be written. */
export function cleanStudyQuestion(input: unknown, opts: { answerOptional?: boolean } = {}): { question: Omit<StudyQuestion, 'id' | 'verification' | 'origin'>; errors: string[] } {
  const errors: string[] = [];
  const raw: Record<string, unknown> = {};
  if (input && typeof input === 'object' && !Array.isArray(input)) for (const [k, v] of Object.entries(input)) raw[k.toLowerCase().replace(/[^a-z]/g, '')] = v;
  else errors.push('Not a question record');
  for (const [k, label] of [['technology', 'technology'], ['topic', 'topic'], ['question', 'question'], ...(opts.answerOptional ? [] : [['answer', 'answer']])]) if (!text(raw[k])) errors.push(`Missing ${label}`);
  for (const [k, v] of Object.entries(raw)) if (typeof v === 'string' && v.length > MAX) errors.push(`${k} is longer than ${MAX} characters`);
  const difficulty = text(raw.difficulty).toLowerCase() || '2';
  if (!DIFFICULTY[difficulty]) errors.push(`Difficulty must be easy, medium or hard (or 1 to 3), not "${difficulty.slice(0, 20)}"`);
  const choices = Array.isArray(raw.choices) ? raw.choices.map(text) : list(raw.choices);
  const type = (text(raw.type).toLowerCase() || (choices.length ? 'choice' : 'concept')) as StudyType;
  if (!TYPES.includes(type)) errors.push(`Type must be ${TYPES.join(', ')}, not "${type.slice(0, 20)}"`);
  const correct = text(raw.correct) ? Number(raw.correct) : NaN;
  if (type === 'choice') {
    if (choices.length < 2 || choices.length > 8 || choices.some((c) => !c)) errors.push('A multiple-choice question needs 2 to 8 options, none of them empty');
    else if (!Number.isInteger(correct) || correct < 0 || correct >= choices.length) errors.push('Say which option is right');
  }
  const levels = list(raw.levels, /[,|\n]/).map((l) => l.toLowerCase()) as StudyLevel[];
  const badLevel = levels.find((l) => !LEVELS.includes(l));
  if (badLevel) errors.push(`Level must be ${LEVELS.join(', ')}, not "${badLevel.slice(0, 20)}"`);
  const opt = (k: string) => text(raw[k]) || undefined;
  return {
    errors,
    question: {
      technology: text(raw.technology).slice(0, 60), topic: text(raw.topic).slice(0, 80), subtopic: text(raw.subtopic).slice(0, 80) || 'General',
      type, difficulty: DIFFICULTY[difficulty] || 2, levels: levels.length ? levels : ['mid', 'senior'],
      question: text(raw.question), answer: text(raw.answer),
      simple: opt('simple') || opt('simpleexplanation'), internals: opt('internals') || opt('internalworking'), example: opt('example') || opt('practicalexample'),
      code: (opt('code') || opt('codeexample'))?.replace(/^```\w*\n|\n```$/g, ''),
      ...(opt('diagram') ? { diagram: opt('diagram')!.replace(/^```\w*\n|\n```$/g, '') } : {}),
      pros: list(raw.pros ?? raw.advantages), cons: list(raw.cons ?? raw.disadvantages), alternatives: opt('alternatives'), mistakes: list(raw.mistakes ?? raw.commonmistakes),
      followUps: followUps(raw.followups), keywords: list(raw.keywords, /[,|\n]/).map((k) => k.toLowerCase()), sources: sources(raw.sources ?? [], errors),
      ...(type === 'choice' ? { choices: choices.map((c) => c.slice(0, 500)), correct } : {}),
      ...(text(raw.priority) ? { priority: text(raw.priority).slice(0, 20) } : {}),
    },
  };
}

const fields = (src: string) => Object.fromEntries([...src.matchAll(/^([a-z]+):[ \t]*(.*)$/gm)].map((m) => [m[1], m[2].trim()]));

/** Split on headings of one level, leaving fenced code alone. */
function sections(src: string, mark: string): { head: string; body: string }[] {
  const out: { head: string; body: string[] }[] = [];
  let fenced = false;
  for (const line of src.split('\n')) {
    if (line.startsWith('```')) fenced = !fenced;
    if (!fenced && line.startsWith(mark + ' ')) out.push({ head: line.slice(mark.length + 1).trim(), body: [] });
    else if (out.length) out[out.length - 1].body.push(line);
  }
  return out.map((s) => ({ head: s.head, body: s.body.join('\n').trim() }));
}

export function parseStudyFile(src: string): { questions: StudyQuestion[]; problems: string[] } {
  const problems: string[] = [];
  const [, top = '', rest = ''] = src.replace(/\r\n?/g, '\n').match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) || [];
  const file = fields(top);
  const questions = sections(rest, '#').flatMap(({ head, body }): StudyQuestion[] => {
    const meta = fields(body.split(/^## /m)[0]);
    const part = Object.fromEntries(sections(body, '##').map((s) => [s.head.toLowerCase().replace(/[^a-z]/g, ''), s.body]));
    const { question, errors } = cleanStudyQuestion({
      ...part, ...meta, technology: file.technology, topic: file.topic, question: head,
      followUps: sections(part.followups || '', '###').map((f) => ({ question: f.head, answer: f.body })),
    });
    if (!/^[a-z0-9-]+$/.test(meta.id || '')) errors.push('Missing or bad id');
    if (!question.sources.length) errors.push('No sources');
    if (errors.length) {
      problems.push(`${head}: ${errors.join('; ')}`);
      return [];
    }
    return [{ ...question, id: meta.id, verification: file.checked ? 'checked' : 'unchecked', checkedOn: file.checked || undefined, origin: 'built-in' }];
  });
  if (!questions.length && !problems.length) problems.push('No questions found');
  return { questions, problems };
}

/** Every built-in question, in file order. A broken question is reported and left out instead of stopping the app. */
export function loadStudyFiles(dir = DIR): { questions: StudyQuestion[]; problems: string[] } {
  const questions: StudyQuestion[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();
  const dirs = fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort() : [];
  for (const d of dirs)
    for (const f of fs.readdirSync(path.join(dir, d)).filter((x) => x.endsWith('.md')).sort()) {
      const r = parseStudyFile(fs.readFileSync(path.join(dir, d, f), 'utf8'));
      problems.push(...r.problems.map((p) => `${d}/${f}: ${p}`));
      for (const q of r.questions) {
        if (seen.has(q.id)) problems.push(`${d}/${f}: the id ${q.id} is used twice`);
        else questions.push(q);
        seen.add(q.id);
      }
    }
  return { questions, problems };
}
