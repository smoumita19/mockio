// Question selection, rubric resolution and JD analysis.
import type { CustomRole, Profile, Role, RoundType, Session } from '../../shared/types.js';
import { QUESTIONS, QUESTION_MAP, BRIEFS, type Question } from '../content/questions.js';
import { CODING_MAP } from '../content/coding.js';
import { SKILLS } from '../content/skills.js';
import { profileFor } from '../content/profiles.js';
import { store } from '../store.js';
import { bankRole, fitsRole, type RoleRef } from './roles.js';

// Fill coding question text from the problem definitions.
for (const q of QUESTIONS) {
  if (q.problemId) {
    const p = CODING_MAP[q.problemId];
    q.prompt = `${p.title}. ${p.prompt}`;
    q.nudge = 'Before coding: what do the constraints (contiguous? sorted? "top k"? connected?) suggest about the data structure?';
    q.outline = p.explanation;
  }
}

export interface RubricPoint {
  skill: string;
  label: string;
  keywords: string[];
  probe: string;
  drill: string;
  kind: 'domain' | 'reasoning' | 'communication';
}

export function getQuestion(id: string): Question | undefined {
  return QUESTION_MAP[id] || store.get<Question>('questions', id);
}

/** Seeded bank plus AI-generated questions saved in the store. */
export function allQuestions(): Question[] {
  return [...QUESTIONS, ...store.all<Question>('questions').filter((q) => !q.retired)];
}

export const skillIds = (q: Question) => q.skills.map((r) => (typeof r === 'string' ? r : r[0]));

export function rubricFor(q: Question): RubricPoint[] {
  return q.skills.map((ref) => {
    const [id, extra] = typeof ref === 'string' ? [ref, []] : ref;
    const s = SKILLS[id] || SKILLS.tradeoffs;
    return {
      skill: id,
      label: s.label,
      keywords: [...extra, ...s.keywords],
      probe: s.probe,
      drill: s.drill,
      kind: s.kind,
    };
  });
}

export function briefFor(q: Question) {
  return q.briefId ? BRIEFS.find((b) => b.id === q.briefId) : undefined;
}

// ── Job description analysis ───────────────────────────────────────────
export interface JdProfile {
  skills: string[]; // skills whose JD keywords appear
  senior: boolean;
  ai: boolean;
  words: string[];
}

export function analyzeJd(jd?: string): JdProfile {
  const text = (jd || '').toLowerCase();
  if (!text.trim()) return { skills: [], senior: false, ai: false, words: [] };
  const skills = Object.values(SKILLS)
    .filter((s) => s.jd.some((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(text)))
    .map((s) => s.id);
  return {
    skills,
    senior: /\b(senior|staff|lead|principal|sr\.?)\b/.test(text),
    ai: skills.includes('applied-ai'),
    words: text.split(/[^a-z0-9+#.]+/).filter((w) => w.length > 2),
  };
}

// ── Selection ──────────────────────────────────────────────────────────
export const ROUND_COUNTS: Record<RoundType, number> = {
  recruiter: 3,
  coding: 1,
  technical: 3,
  system_design: 1,
  project: 2,
  behavioral: 3,
  customer: 4,
};

export const ROUND_MINUTES: Record<RoundType, number> = {
  recruiter: 20,
  coding: 45,
  technical: 40,
  system_design: 45,
  project: 40,
  behavioral: 35,
  customer: 45,
};

export const MAX_FOLLOWUPS: Record<RoundType, number> = {
  recruiter: 1,
  coding: 4,
  technical: 2,
  system_design: 4,
  project: 2,
  behavioral: 2,
  customer: 1,
};

function recentQuestionIds(limit = 40): Set<string> {
  const sessions = store.all<Session>('sessions').sort((a, b) => b.startedAt - a.startedAt).slice(0, 12);
  const ids = new Set<string>();
  for (const s of sessions) for (const id of s.plan) if (ids.size < limit) ids.add(id);
  return ids;
}

interface ScoreCtx {
  jd: JdProfile;
  recent: Set<string>;
  targetSkill?: string;
  profile: Profile;
  company?: string;
  role: Role;
}

function score(q: Question, c: ScoreCtx): number {
  const { jd, recent, targetSkill, profile } = c;
  let sc = Math.random();
  const ids = skillIds(q);
  if (targetSkill && ids.includes(targetSkill)) sc += 20;
  for (const sid of ids) if (jd.skills.includes(sid)) sc += 2;
  sc += Math.min(3, ids.filter((sid) => profile.boostSkills.includes(sid)).length * 1.2);
  if (q.tags?.some((t) => profile.boostTags.includes(t))) sc += 1;
  if (profile.difficultyBias > 0) sc += q.difficulty === 3 ? 1.5 : q.difficulty === 1 ? -1 : 0;
  if (profile.difficultyBias < 0) sc += q.difficulty === 1 ? 1 : q.difficulty === 3 ? -1 : 0;
  // Generated questions for the company being targeted are the most relevant.
  const gen = q.generated;
  if (gen && c.company && gen.company && gen.company.toLowerCase() === c.company.toLowerCase()) sc += 4;
  else if (gen?.roleTitle) sc += 4; // written for this custom role
  else if (gen && gen.profileId && gen.profileId === profile.id) sc += 1;
  if (q.tags?.some((t) => jd.words.includes(t))) sc += 3;
  if (q.tags?.some((t) => ['ai', 'llm', 'rag', 'genai', 'openai', 'agent'].includes(t)) && !jd.ai && c.role !== 'ai') sc -= 1.5;
  if (jd.senior && q.difficulty === 3) sc += 1.5;
  if (!jd.senior && jd.words.length && q.difficulty === 3) sc -= 0.5;
  if (recent.has(q.id)) sc -= 6;
  return sc;
}

function rank(pool: Question[], ctx: ScoreCtx): Question[] {
  const scored = pool.map((q) => [q, score(q, ctx)] as const);
  return scored.sort((a, b) => b[1] - a[1]).map(([q]) => q);
}

export function selectPlan(opts: {
  role: Role;
  customRole?: CustomRole;
  round: RoundType;
  format: 'drill' | 'round';
  jd?: string;
  targetSkill?: string;
  exclude?: string[];
  profileId?: string;
  company?: string;
}): string[] {
  const ctx: ScoreCtx = { jd: analyzeJd(opts.jd), recent: recentQuestionIds(), targetSkill: opts.targetSkill, profile: profileFor(opts.profileId), company: opts.company, role: bankRole(opts) };
  const exclude = new Set(opts.exclude || []);
  const QUESTIONS = allQuestions();
  let pool = QUESTIONS.filter((q) => q.round === opts.round && fitsRole(q, opts) && !exclude.has(q.id));
  if (opts.targetSkill) {
    const onSkill = (q: Question) => skillIds(q).includes(opts.targetSkill!);
    const unused = pool.filter(onSkill);
    // Out of unused questions: repeat one on this skill, because any other question could not test it.
    const withSkill = unused.length ? unused : QUESTIONS.filter((q) => q.round === opts.round && fitsRole(q, opts) && onSkill(q));
    if (withSkill.length) pool = withSkill;
  }
  if (!pool.length) pool = QUESTIONS.filter((q) => q.round === opts.round && fitsRole(q, opts));

  if (opts.round === 'customer') {
    // Pick one brief and run its stages in order; a drill runs two stages.
    const ranked = rank(pool, ctx);
    const briefId = ranked[0].briefId!;
    const stages = QUESTIONS.filter((q) => q.briefId === briefId && !exclude.has(q.id));
    if (opts.format === 'round') return stages.map((q) => q.id);
    const first = ranked[0];
    const idx = stages.findIndex((q) => q.id === first.id);
    return stages.slice(Math.max(0, idx), Math.max(0, idx) + 2).map((q) => q.id);
  }

  const n = opts.format === 'drill' ? 1 : ROUND_COUNTS[opts.round];
  const ranked = rank(pool, ctx);
  // Prefer covering different primary skills within a round.
  const chosen: Question[] = [];
  const seenPrimary = new Set<string>();
  for (const q of ranked) {
    // Behavioral questions list 'star' first; their competency is second.
    const ref = q.round === 'behavioral' ? q.skills[1] : q.skills[0];
    const key = typeof ref === 'string' ? ref : ref[0];
    if (seenPrimary.has(key) && ranked.length > n * 2) continue;
    seenPrimary.add(key);
    chosen.push(q);
    if (chosen.length >= n) break;
  }
  for (const q of ranked) if (chosen.length < n && !chosen.includes(q)) chosen.push(q);
  return chosen.map((q) => q.id);
}

/** Default loop rounds per role; the JD can add an Applied AI emphasis but rounds stay the same. */
export function defaultLoop(r: RoleRef): RoundType[] {
  switch (bankRole(r)) {
    case 'fresher':
      return ['recruiter', 'coding', 'technical', 'project', 'behavioral'];
    case 'sde2':
      return r.role === 'custom' ? ['recruiter', 'technical', 'system_design', 'project', 'behavioral'] : ['recruiter', 'coding', 'coding', 'technical', 'system_design', 'behavioral'];
    case 'fde':
      return ['recruiter', 'coding', 'technical', 'customer', 'system_design', 'behavioral'];
    default:
      return ['recruiter', 'coding', 'technical', 'system_design', 'project', 'behavioral'];
  }
}
