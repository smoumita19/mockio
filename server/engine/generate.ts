// AI-written questions. Claude can search the web for what candidates report
// being asked recently (for a company, a JD or just the role), then writes
// questions in the bank's own format so rubric grading, progress tracking and
// retests work unchanged. Generated questions are saved and reused.
import type { CustomRole, GeneratedMeta, Language, Role, RoundType } from '../../shared/types.js';
import { ROLE_ROUNDS, ROUND_LABELS, roundLabel } from '../../shared/types.js';
import { sameSource, sourcePrompt, sourceSkills, type WrittenSource } from './sources.js';
import { store, uid } from '../store.js';
import { SKILLS } from '../content/skills.js';
import { QUESTIONS, type Question, type SkillRef } from '../content/questions.js';
import { PROFILES, profileFor } from '../content/profiles.js';
import type { CaseSpec, CodingProblem } from '../content/coding.js';
import { bankRole, fitsRole, roleLabel, roleNote, type RoleRef } from './roles.js';
import { runProblem } from '../codeRunner.js';
import { callModel as callClaude } from './llm.js';
import { allQuestions, analyzeJd, defaultLoop, skillIds } from './bank.js';

export const GENERATABLE: RoundType[] = ['recruiter', 'coding', 'technical', 'system_design', 'project', 'behavioral'];

export interface GenerateOpts {
  role: Role;
  customRole?: CustomRole;
  round: RoundType;
  count: number;
  model: string;
  web: boolean;
  jd?: string;
  company?: string;
  profileId?: string;
  targetSkill?: string;
  background?: string;
  /** Ask only about this material. */
  source?: WrittenSource;
  /** A weakness to come back to, for drills on a source. */
  about?: string;
}

const CROSS = ['tradeoffs', 'evidence', 'ownership', 'clarify', 'reflection'];

/** Skills a question in this round may be graded on: those the seeded bank already uses for it, plus cross-cutting ones. */
export function allowedSkills(round: RoundType, r: RoleRef): string[] {
  // A custom role can be any job, so it may use every role's skills plus a general one.
  const custom = r.role === 'custom';
  const used = QUESTIONS.filter((q) => q.round === round && (custom || fitsRole(q, r))).flatMap(skillIds);
  return [...new Set([...(custom && ['technical', 'system_design', 'project'].includes(round) ? ['role-knowledge'] : []), ...used, ...CROSS])].filter((id) => SKILLS[id]);
}

const str = (v: unknown, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const urls = (v: unknown) =>
  (Array.isArray(v) ? v : [])
    .map((u) => str(u, 500))
    .filter((u) => /^https?:\/\/[^\s]+$/i.test(u))
    .slice(0, 5);

function context(o: GenerateOpts): string {
  const p = profileFor(o.profileId);
  const avoid = allQuestions()
    .filter((q) => (o.source ? sameSource(q.generated?.source, o.source) : q.round === o.round && fitsRole(q, o)))
    .map((q) => `- ${q.prompt.slice(0, 140)}`)
    .slice(-40);
  return [
    `ROLE: ${roleLabel(o)}`,
    roleNote(o),
    `ROUND: ${roundLabel(o)}`,
    o.company ? `TARGET COMPANY: ${o.company}` : '',
    p.id !== 'general' ? `INTERVIEW STYLE: ${p.label}: ${p.interviewer}` : '',
    o.jd ? `JOB DESCRIPTION (excerpt):\n${o.jd.slice(0, 3000)}` : '',
    o.targetSkill && SKILLS[o.targetSkill] ? `EVERY QUESTION MUST PRIMARILY TEST: ${o.targetSkill} (${SKILLS[o.targetSkill].label})` : '',
    o.source ? sourcePrompt(o.source, o.about).material : '',
    !o.source && ['project', 'behavioral', 'recruiter'].includes(o.round) && o.background ? `CANDIDATE BACKGROUND (you may refer to these projects; never invent facts about them):\n${o.background.slice(0, 6000)}` : '',
    avoid.length ? `ALREADY IN THE BANK — do not repeat or lightly reword these:\n${avoid.join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function research(o: GenerateOpts): string {
  if (o.source) return sourcePrompt(o.source).task;
  if (!o.web) return o.jd ? 'Base the questions on the job description: its stack, responsibilities and seniority.' : 'Use your knowledge of what is commonly asked in this round today.';
  const who = o.company ? `${o.company} ${roleLabel(o)}` : `${roleLabel(o)} roles${o.jd ? ' like the job description' : ''}`;
  return `RESEARCH FIRST: use WebSearch (at most 4 searches, WebFetch at most 2 pages) to find questions candidates report being asked in the last 12-18 months in ${ROUND_LABELS[o.round]} interviews for ${who}. Good sources: Glassdoor and Blind interview reviews, LeetCode Discuss interview experiences, Reddit (r/cscareerquestions, r/ExperiencedDevs), engineering blogs and interview-prep write-ups. Prefer questions reported by several candidates. Paraphrase; do not copy long text. If the search finds little, fall back to what is typical for this round and say so in "basis".`;
}

function meta(o: GenerateOpts, basis: string, sourceUrls: string[]): GeneratedMeta {
  return {
    at: Date.now(),
    roleTitle: o.role === 'custom' ? o.customRole?.title : undefined,
    source: o.source,
    by: o.source ? o.source.kind : o.web ? 'web' : o.jd ? 'jd' : 'ai',
    company: o.company?.trim() || undefined,
    profileId: o.profileId && o.profileId !== 'general' ? o.profileId : undefined,
    basis: basis || (o.web ? 'Web search' : o.jd ? 'Job description' : 'AI-written'),
    urls: sourceUrls,
  };
}

// ── Spoken-round questions ─────────────────────────────────────────────
async function generateSpoken(o: GenerateOpts): Promise<Question[]> {
  const allowed = o.source ? sourceSkills(o.source, allowedSkills('technical', o.source.kind === 'notes' ? { role: 'custom' } : o), allowedSkills('project', o)) : allowedSkills(o.round, o);
  const prompt = `${context(o)}

${research(o)}

TASK: Write ${o.count} distinct interview question(s) for this round that a real interviewer would ask aloud. One question each (two short parts at most), under 60 words, no preamble. Vary the topics. ${o.round === 'behavioral' ? 'Behavioral: "Tell me about a time…" style, each testing a different competency.' : ''}${o.round === 'system_design' ? 'System design: a concrete product or component to design, with a hint of scale.' : ''}

For grading, give each question 2-4 rubric skills chosen ONLY from these ids (first = the main thing it tests):
${allowed.map((id) => `${id} = ${SKILLS[id].label}`).join('\n')}
For each skill add 3-6 short evidence keywords a strong answer would contain.

JSON:
{"questions": [{"prompt": "...", "skills": [{"id": "...", "keywords": ["..."]}], "difficulty": 1|2|3, "nudge": "<one-sentence first hint, no answer>", "outline": "<what a strong answer covers, 40-90 words>", "tags": ["<lowercase stack/topic words>"], "basis": "<where this comes from, e.g. 'Reported by several candidates on Glassdoor, 2026' or 'From the JD: event-driven Kafka pipelines'; name the JD only if a job description is given above>", "sourceUrls": ["<urls you actually read, or empty>"]}]}`;
  const r = await callClaude(
    'You write realistic, current interview questions for a mock-interview app. Ground them in what interviewers actually ask. Respond with a single JSON object only.',
    prompt,
    o.model,
    o.web ? 300000 : 150000,
    { web: o.web, effort: 'high' },
  );
  const out: Question[] = [];
  for (const raw of (Array.isArray(r.questions) ? r.questions : []).slice(0, o.count)) {
    const text = str(raw.prompt, 600);
    if (text.length < 15) continue;
    let skills: SkillRef[] = (Array.isArray(raw.skills) ? raw.skills : [])
      .filter((x: any) => allowed.includes(x?.id))
      .slice(0, 4)
      .map((x: any) => [x.id, (Array.isArray(x.keywords) ? x.keywords : []).map((k: unknown) => str(k, 40).toLowerCase()).filter(Boolean).slice(0, 6)] as SkillRef);
    if (o.targetSkill && SKILLS[o.targetSkill] && !skills.some((x) => (typeof x === 'string' ? x : x[0]) === o.targetSkill)) skills.unshift(o.targetSkill);
    // Behavioral questions lead with 'star'; their competency comes second (see selectPlan).
    if (o.round === 'behavioral') skills = ['star', ...skills.filter((x) => (typeof x === 'string' ? x : x[0]) !== 'star')];
    if (!skills.length) skills = [allowed[0]];
    const d = Math.round(Number(raw.difficulty));
    out.push({
      id: uid('g'),
      roles: [o.role],
      round: o.round,
      prompt: text,
      skills,
      difficulty: (d === 1 || d === 3 ? d : 2) as 1 | 2 | 3,
      tags: (Array.isArray(raw.tags) ? raw.tags : []).map((t: unknown) => str(t, 30).toLowerCase()).filter(Boolean).slice(0, 8),
      nudge: str(raw.nudge, 300) || 'Start with the headline, then give one concrete example.',
      outline: str(raw.outline, 900) || 'A strong answer is specific, structured and states its trade-offs.',
      storyPrompt: ['behavioral', 'project'].includes(o.round) || undefined,
      generated: meta(o, str(raw.basis, 200), urls(raw.sourceUrls)),
    });
  }
  return out;
}

// ── Coding problems (validated by running a reference solution) ────────
function cleanSpec(raw: any): CaseSpec | null {
  if (raw?.kind === 'fn' && /^[A-Za-z_]\w*$/.test(raw.method) && Array.isArray(raw.cases) && raw.cases.length >= 3) {
    return {
      kind: 'fn',
      method: raw.method,
      cases: raw.cases.slice(0, 20).map((c: any, i: number) => ({
        name: str(c.name, 80) || `case ${i + 1}`,
        args: Array.isArray(c.args) ? c.args : [],
        expected: c.expected ?? null,
        compare: c.compare === 'sorted' ? 'sorted' : 'exact',
      })),
    };
  }
  if (raw?.kind === 'class' && /^[A-Za-z_]\w*$/.test(raw.className) && Array.isArray(raw.scenarios) && raw.scenarios.length) {
    return {
      kind: 'class',
      className: raw.className,
      scenarios: raw.scenarios.slice(0, 8).map((sc: any, i: number) => ({
        name: str(sc.name, 80) || `scenario ${i + 1}`,
        ctor: Array.isArray(sc.ctor) ? sc.ctor : [],
        calls: (Array.isArray(sc.calls) ? sc.calls : []).slice(0, 30).map((c: any) => ({ method: String(c.method), args: Array.isArray(c.args) ? c.args : [], ...('expected' in c ? { expected: c.expected } : {}) })),
      })),
    };
  }
  return null;
}

async function generateCoding(o: GenerateOpts): Promise<Question> {
  const prompt = `${context(o)}

${research(o)}

TASK: Write ONE coding interview problem (LeetCode-style difficulty ${bankRole(o) === 'fresher' ? 'easy' : profileFor(o.profileId).difficultyBias > 0 ? 'medium-hard' : 'medium'}) that this company/role really asks or closely resembles what candidates report. The candidate solves it in Java, Python or JavaScript, so define it language-neutrally: one method on class Solution ("fn"), or a class with methods ("class", e.g. a cache or limiter). Inputs/outputs must be JSON values (numbers, strings, booleans, arrays, objects). Give 6-10 test cases including edge cases; use "compare": "sorted" when any order is accepted.

You must also give a correct reference solution in each language (it is run against your tests to validate them; a problem whose reference fails is discarded) and starter code with the same signatures and a TODO body.
Java harness: write the BODY of a static main() that uses these helpers: check(String name, Object expected, Object actual) compares String.valueOf(expected) with String.valueOf(actual); run(String name, Runnable r) catches exceptions; sorted(int[] a) returns Arrays.toString of a sorted copy. For arrays use Arrays.toString / Arrays.deepToString, for maps wrap in new TreeMap<>(…). java.util.* is imported. Example: Solution s = new Solution(); run("case 1", () -> check("case 1", 3, s.lengthOf("abc")));

JSON:
{"title": "...", "prompt": "<problem statement, 40-120 words, name the method/class to implement, include one example>", "difficulty": 2,
 "spec": {"kind": "fn", "method": "...", "cases": [{"name": "...", "args": [...], "expected": ..., "compare": "exact"}]}
   or {"kind": "class", "className": "...", "scenarios": [{"name": "...", "ctor": [...], "calls": [{"method": "...", "args": [...], "expected": ...}]}]},
 "starters": {"java": "...", "python": "...", "javascript": "..."},
 "reference": {"java": "...", "python": "...", "javascript": "..."},
 "javaHarness": "...",
 "pattern": "<hint: names the pattern and which constraint points to it>", "strategy": "<hint: implementation strategy, no code>", "explanation": "<full explanation with time and space complexity and edge cases, max 110 words>",
 "patternWords": ["<keywords for the pattern, e.g. 'sliding window'>"],
 "basis": "<where this comes from>", "sourceUrls": ["..."]}`;
  const r = await callClaude(
    'You write correct, well-tested coding interview problems. Your reference solutions must pass your own tests. Respond with a single JSON object only.',
    prompt,
    o.model,
    o.web ? 360000 : 240000,
    { web: o.web, effort: 'high' },
  );
  const spec = cleanSpec(r.spec);
  const title = str(r.title, 120);
  if (!title || !str(r.prompt)) throw new Error('Generated problem was incomplete');
  const problem: CodingProblem = {
    id: uid('gp'),
    title,
    prompt: str(r.prompt, 1500),
    starter: str(r.starters?.java, 4000),
    harness: str(r.javaHarness, 8000),
    starters: { python: str(r.starters?.python, 4000) || undefined, javascript: str(r.starters?.javascript, 4000) || undefined },
    spec: spec || undefined,
    pattern: str(r.pattern, 400),
    strategy: str(r.strategy, 500),
    explanation: str(r.explanation, 1000),
    difficulty: 2,
    generated: meta(o, str(r.basis, 200), urls(r.sourceUrls)),
  };
  // Keep only the languages whose reference solution passes the tests.
  const validated: Language[] = [];
  const reasons: string[] = [];
  for (const lang of ['python', 'javascript', 'java'] as Language[]) {
    const ref = str(r.reference?.[lang], 8000);
    if (!ref || (lang === 'java' ? !problem.harness || !problem.starter : !spec || !problem.starters?.[lang])) continue;
    const res = await runProblem(problem, lang, ref);
    if (res.ok && res.total >= 3) validated.push(lang);
    else reasons.push(`${lang}: ${res.compiled ? `${res.passed}/${res.total}` : 'did not compile'}`);
  }
  if (!validated.length) throw new Error(`Generated problem failed validation (${reasons.join('; ') || 'no reference solutions'})`);
  problem.generated!.validated = validated;
  store.put('problems', problem.id, problem);
  const patternWords = (Array.isArray(r.patternWords) ? r.patternWords : []).map((w: unknown) => str(w, 40).toLowerCase()).filter(Boolean).slice(0, 6);
  const d = Math.round(Number(r.difficulty));
  return {
    id: uid('g'),
    roles: [o.role],
    round: 'coding',
    difficulty: (d === 1 || d === 3 ? d : 2) as 1 | 2 | 3,
    problemId: problem.id,
    prompt: `${problem.title}. ${problem.prompt}`,
    skills: ['clarify', ['dsa-pattern', patternWords], 'dsa-correctness', 'dsa-edge-cases', 'dsa-complexity', 'testing'],
    tags: [],
    nudge: 'Before coding: what do the constraints (contiguous? sorted? "top k"? connected?) suggest about the data structure?',
    outline: problem.explanation,
    generated: { ...problem.generated! },
  };
}

/** Generate, save and return new questions. Throws if nothing usable came back. */
export async function generateQuestions(o: GenerateOpts): Promise<Question[]> {
  if (!GENERATABLE.includes(o.round)) throw new Error(`${ROUND_LABELS[o.round]} questions come from the built-in briefs and cannot be generated yet`);
  const count = Math.max(1, Math.min(o.round === 'coding' ? 2 : 6, Math.round(o.count)));
  let qs: Question[];
  if (o.round === 'coding') {
    qs = [];
    for (let i = 0; i < count; i++) qs.push(await generateCoding(o));
  } else qs = await generateSpoken({ ...o, count });
  if (!qs.length) throw new Error('The model returned no usable questions');
  for (const q of qs) store.put('questions', q.id, q);
  return qs;
}

/** Retire a generated question: it is never picked again, but past sessions that used it still render. */
export function deleteGenerated(id: string) {
  const q = store.get<Question>('questions', id);
  if (!q) throw new Error('Not an AI-generated question');
  store.put('questions', id, { ...q, retired: true });
}

// ── Loop from a job description ────────────────────────────────────────
export interface LoopSuggestion {
  rounds: RoundType[];
  focusSkills: string[];
  profileId: string;
  company: string;
  summary: string;
  source: 'ai' | 'demo';
}

export function demoLoopSuggestion(r: RoleRef, jd: string): LoopSuggestion {
  const p = analyzeJd(jd);
  const rounds = defaultLoop(r);
  const profileId = /payment|bank|fintech|ledger|compliance/i.test(jd) ? 'enterprise' : /startup|seed|series [ab]|founding/i.test(jd) ? 'startup' : r.role === 'fde' ? 'customer' : 'general';
  return {
    rounds,
    focusSkills: p.skills.slice(0, 6),
    profileId,
    company: '',
    summary: p.skills.length ? `The JD emphasises ${p.skills.slice(0, 4).map((s) => SKILLS[s].label.toLowerCase()).join(', ')}. Standard loop for this role.` : 'No specific skills detected; standard loop for this role.',
    source: 'demo',
  };
}

export async function suggestLoop(ref: RoleRef, jd: string, model: string): Promise<LoopSuggestion> {
  const allowed = ROLE_ROUNDS[ref.role];
  const r = await callClaude(
    'You plan realistic interview loops from job descriptions. Respond with a single JSON object only.',
    `ROLE FAMILY: ${roleLabel(ref)}
${roleNote(ref)}
JOB DESCRIPTION:
${jd.slice(0, 5000)}

TASK: Plan the interview loop this company most likely runs for this job (4-7 rounds, in order), chosen from these round ids: ${allowed.join(', ')} (a round may repeat, e.g. two coding rounds). Pick the skills the JD emphasises most (up to 6) from: ${Object.keys(SKILLS).join(', ')}. Pick the interview style that fits best from: ${PROFILES.map((p) => `${p.id} (${p.label})`).join(', ')}. Extract the company name if the JD names it.
JSON: {"rounds": ["..."], "focusSkills": ["..."], "profileId": "...", "company": "<name or empty>", "summary": "<2 sentences: what this loop will test and why>"}`,
    model,
    90000,
  );
  const rounds = (Array.isArray(r.rounds) ? r.rounds : []).filter((x: any) => allowed.includes(x)).slice(0, 8) as RoundType[];
  return {
    rounds: rounds.length >= 2 ? rounds : defaultLoop(ref),
    focusSkills: (Array.isArray(r.focusSkills) ? r.focusSkills : []).filter((x: any) => SKILLS[x]).slice(0, 6),
    profileId: PROFILES.some((p) => p.id === r.profileId) ? r.profileId : 'general',
    company: str(r.company, 80),
    summary: str(r.summary, 400),
    source: 'ai',
  };
}
