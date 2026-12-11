// Question selection, rubric resolution and JD analysis.
import type { Role, RoundType, Session } from '../../shared/types.js';
import { QUESTIONS, QUESTION_MAP, BRIEFS, type Question } from '../content/questions.js';
import { CODING_MAP } from '../content/coding.js';
import { SKILLS } from '../content/skills.js';
import { store } from '../store.js';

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
  return QUESTION_MAP[id];
}

export function rubricFor(q: Question): RubricPoint[] {
  return q.skills.map((ref) => {
    const [id, extra] = typeof ref === 'string' ? [ref, []] : ref;
    const s = SKILLS[id];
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
const ROUND_COUNTS: Record<RoundType, number> = {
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

function score(q: Question, jd: JdProfile, recent: Set<string>, targetSkill?: string): number {
  let sc = Math.random();
  const skillIds = q.skills.map((r) => (typeof r === 'string' ? r : r[0]));
  if (targetSkill && skillIds.includes(targetSkill)) sc += 20;
  for (const sid of skillIds) if (jd.skills.includes(sid)) sc += 2;
  if (q.tags?.some((t) => jd.words.includes(t))) sc += 3;
  if (q.tags?.some((t) => ['ai', 'llm', 'rag', 'genai', 'openai', 'agent'].includes(t)) && !jd.ai) sc -= 1.5;
  if (jd.senior && q.difficulty === 3) sc += 1.5;
  if (!jd.senior && jd.words.length && q.difficulty === 3) sc -= 0.5;
  if (recent.has(q.id)) sc -= 6;
  return sc;
}

export function selectPlan(opts: {
  role: Role;
  round: RoundType;
  format: 'drill' | 'round';
  jd?: string;
  targetSkill?: string;
  exclude?: string[];
}): string[] {
  const jd = analyzeJd(opts.jd);
  const recent = recentQuestionIds();
  const exclude = new Set(opts.exclude || []);
  let pool = QUESTIONS.filter((q) => q.round === opts.round && q.roles.includes(opts.role) && !exclude.has(q.id));
  if (opts.targetSkill) {
    const withSkill = pool.filter((q) => q.skills.some((r) => (typeof r === 'string' ? r : r[0]) === opts.targetSkill));
    if (withSkill.length) pool = withSkill;
  }
  if (!pool.length) pool = QUESTIONS.filter((q) => q.round === opts.round && q.roles.includes(opts.role));

  if (opts.round === 'customer') {
    // Pick one brief and run its stages in order; a drill runs two stages.
    const ranked = [...pool].sort((a, b) => score(b, jd, recent, opts.targetSkill) - score(a, jd, recent, opts.targetSkill));
    const briefId = ranked[0].briefId!;
    const stages = QUESTIONS.filter((q) => q.briefId === briefId && !exclude.has(q.id));
    if (opts.format === 'round') return stages.map((q) => q.id);
    const first = ranked[0];
    const idx = stages.findIndex((q) => q.id === first.id);
    return stages.slice(Math.max(0, idx), Math.max(0, idx) + 2).map((q) => q.id);
  }

  const n = opts.format === 'drill' ? 1 : ROUND_COUNTS[opts.round];
  const ranked = [...pool].sort((a, b) => score(b, jd, recent, opts.targetSkill) - score(a, jd, recent, opts.targetSkill));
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
export function defaultLoop(role: Role): RoundType[] {
  switch (role) {
    case 'backend':
      return ['recruiter', 'coding', 'technical', 'system_design', 'project', 'behavioral'];
    case 'sde2':
      return ['recruiter', 'coding', 'coding', 'technical', 'system_design', 'behavioral'];
    case 'fde':
      return ['recruiter', 'coding', 'technical', 'customer', 'system_design', 'behavioral'];
  }
}

export const STARTER_NOTES = `About [N] years of software engineering, mainly Java, Spring Boot, REST APIs, PostgreSQL and Azure.
- Example Co: assessment scheduling with Quartz, notifications, RBAC, Microsoft Entra ID integration, AI-assisted summaries using FastAPI and Azure OpenAI.
- AI assistant project: FastAPI, Azure OpenAI, Azure AI Search, Azure App Service.
- Personal projects: side project; side project (system design).
(Starter notes — edit them. Interviewers should ask what I personally owned, how I decided, and how I measured outcomes. No metrics or customer-facing experience should be assumed.)`;
