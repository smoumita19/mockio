// Session lifecycle: start, answer, follow-up, hint, end + grade.
import fs from 'node:fs';
import path from 'node:path';
import type {
  CustomRole, PracticeSource, AiStatus, AudioMetrics, Feedback, HintKind, Loop, Mode, ProgressItem, Role, RoundType, Session, Settings, Story, Turn,
} from '../../shared/types.js';
import type { Language } from '../../shared/types.js';
import { LANGUAGE_LABELS, ROLE_ROUNDS, ROUND_LABELS, isUnfilled, roundLabel } from '../../shared/types.js';
import { store, uid } from '../store.js';
import { roleLabel, roleNote } from './roles.js';
import { runtimes } from '../codeRunner.js';
import { getQuestion, rubricFor, selectPlan, briefFor, skillIds, ROUND_COUNTS, ROUND_MINUTES, MAX_FOLLOWUPS } from './bank.js';
import { getProblem, languagesFor, starterFor } from '../content/coding.js';
import { profileFor } from '../content/profiles.js';
import { generateQuestions, GENERATABLE } from './generate.js';
import { plainQuestions, sourceAvailable, SOURCE_COUNT, SOURCE_ROUND } from './sources.js';
import { SKILLS } from '../content/skills.js';
import type { Question } from '../content/questions.js';
import { callModel as callClaude, providerStatus, webSearchAvailable } from './llm.js';
import { getSettings } from '../settings.js';
import { candidateBackground } from './resume.js';
import {
  answersFor, demoCoachNote, demoFollowup, demoGrade, demoHint, evidenceText, helpSummary, matchPoint, pacingNotes, questionResults,
  bestText, isClarifyingQuestion,
} from './demo.js';
import { applyFeedbackToProgress, canPractice } from './progress.js';
import { recordInterview } from './study.js';
import { transcribe, pendingFor, whisperStatus } from '../whisper.js';
import { ruleDelivery, deliveryAnswers } from './delivery.js';

// ── Audio files ────────────────────────────────────────────────────────
const ID_RE = /^[a-z0-9]{6,40}$/i;
export function audioPath(sessionId: string, audioId: string): string {
  if (!ID_RE.test(sessionId) || !ID_RE.test(audioId)) throw new Error('Bad audio id');
  return path.join(path.dirname(store.file), 'audio', sessionId, `${audioId}.wav`);
}
export function saveAudio(sessionId: string, wav: Buffer): string {
  if (!store.get('sessions', sessionId)) throw new Error('Session not found');
  if (wav.length < 44 || wav.subarray(0, 4).toString() !== 'RIFF') throw new Error('Expected a WAV recording');
  const id = uid('a');
  const p = audioPath(sessionId, id);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, wav);
  return id;
}
/** Transcribe now (used by "Re-transcribe with Whisper" before submitting). */
export async function transcribeAudio(sessionId: string, audioId: string) {
  const p = audioPath(sessionId, audioId);
  if (!fs.existsSync(p)) throw new Error('Recording not found');
  return transcribe(p);
}

// ── Settings / AI status ───────────────────────────────────────────────
export { getSettings };

export function aiStatus(): AiStatus {
  return providerStatus(getSettings());
}

// ── Helpers ────────────────────────────────────────────────────────────
function turn(t: Omit<Turn, 'id' | 'ts'>): Turn {
  return { id: uid('t'), ts: Date.now(), ...t };
}

function currentQuestion(s: Session): Question | undefined {
  return s.phase === 'question' ? getQuestion(s.plan[s.qIndex]) : undefined;
}

function personaFor(q: Question): string | undefined {
  return q.persona;
}

function save(s: Session) {
  return store.put('sessions', s.id, s);
}

function questionText(q: Question, first: boolean, s: Session): string {
  if (q.round === 'customer' && first) {
    const b = briefFor(q)!;
    return `[${b.title} — see the Brief tab] ${q.prompt}`;
  }
  if (q.problemId) return `${q.prompt} The editor has a starter file and tests you can run.`;
  return q.prompt;
}

const NO_BACKGROUND = '(none given: ask what they personally owned, and assume no projects, metrics or customer-facing experience)';

function context(s: Session, q?: Question, story?: Story): string {
  const lines = [
    `ROLE: ${roleLabel(s)}`,
    `ROUND: ${roundLabel(s)} (${s.mode === 'mock' ? 'mock interview' : 'coaching'})`,
    `CANDIDATE BACKGROUND NOTES (candidate-written; do not embellish):\n${candidateBackground() || NO_BACKGROUND}`,
  ];
  if (s.jd) lines.push(`JOB DESCRIPTION (excerpt):\n${s.jd.slice(0, 2500)}`);
  if (q) {
    lines.push(`CURRENT QUESTION [${q.id}]: ${q.prompt}`);
    lines.push(`RUBRIC POINTS: ${rubricFor(q).map((p) => `${p.skill} (${p.label})`).join('; ')}`);
    lines.push(`REFERENCE OUTLINE (for you only, never reveal unless giving the final explanation): ${q.outline}`);
    const b = briefFor(q);
    if (b) lines.push(`CUSTOMER BRIEF: ${b.text}\nYou speak as: ${q.persona}`);
    const qTurns = s.turns.filter((t) => t.questionId === q.id);
    lines.push('TRANSCRIPT FOR THIS QUESTION:\n' + qTurns.map((t) => `${t.who === 'candidate' ? 'CANDIDATE' : t.who.toUpperCase()}: ${t.text}`).join('\n'));
    if (q.round === 'coding' && s.artifacts.code) {
      lines.push(`CANDIDATE CODE (${LANGUAGE_LABELS[s.artifacts.language || 'java']}):\n${s.artifacts.code.slice(0, 5000)}`);
      const r = s.artifacts.lastRun;
      lines.push(r ? `LAST TEST RUN: ${r.compiled ? `${r.passed}/${r.total} passed` : 'compile error'}` : 'TESTS NOT RUN YET');
    }
    if (q.round === 'system_design') lines.push(`CANDIDATE DESIGN NOTES:\n${evidenceText(s, q).slice(0, 4000)}`);
    if (q.round === 'customer' && s.artifacts.briefNotes) lines.push(`CANDIDATE BRIEF NOTES:\n${s.artifacts.briefNotes.slice(0, 2000)}`);
  }
  if (story) {
    const part = (v: string) => (isUnfilled(v) ? '(not written down yet)' : v);
    lines.push(
      `STORY THE CANDIDATE IS USING ("${story.title}", used ${story.usedIn.length} time(s) before):\nSituation: ${part(story.situation)}\nResponsibility: ${part(story.responsibility)}\nDecision: ${part(story.decision)}\nTrade-offs: ${part(story.tradeoffs)}\nOutcome: ${part(story.outcome)}`,
    );
  }
  return lines.join('\n\n');
}

// For lines that are said to the candidate (not for grading).
const SPOKEN =
  ' This line is read aloud, so write it the way a real person talks across the table: contractions, short sentences, plain words, no lists or formatting. Open with a brief, neutral reaction to something specific they said (a few words, such as "Okay, so you put Kafka in front of it"), and vary how you open. A reaction is not a verdict: never say whether the answer was good, right or wrong unless the task asks you to.';

const MOVE_ON = ['Okay, let\'s move on.', 'Alright, next one.', 'Okay, let\'s switch gears.', 'Got it. Here\'s another one.'];

function system(s: Session): string {
  const p = profileFor(s.profileId);
  return [
    `You are a realistic, rigorous interviewer for a ${roleLabel(s)} role, running ${s.source ? (s.source.kind === 'resume' ? 'an interview about their resume' : 'a technical interview on topics they studied') : `the ${ROUND_LABELS[s.round]} round`}.`,
    'Be direct and concise like a real interviewer: one question at a time, spoken style, no praise padding.',
    roleNote(s),
    p.interviewer,
    s.company ? `The candidate is preparing for ${s.company}: probe the way ${s.company} interviewers are known to, but never claim to work there.` : '',
    'Ground everything in what the candidate actually said or wrote. Never invent facts about the candidate: do not assume metrics, responsibilities, team sizes or customer-facing experience they did not state.',
    'When they make an unsupported claim (a number, "improved", "scalable"), ask how they know. When they skip a trade-off, ask what they gave up.',
    'Respond with a single JSON object only, no other text.',
  ].join(' ');
}

async function withFallback<T>(s: Session, ai: () => Promise<T>, demo: () => T): Promise<{ value: T; source: 'ai' | 'demo' }> {
  if (s.demo) return { value: demo(), source: 'demo' };
  try {
    return { value: await ai(), source: 'ai' };
  } catch (e: any) {
    console.warn('[ai] falling back to demo:', e.message);
    return { value: demo(), source: 'demo' };
  }
}

// ── Lifecycle ──────────────────────────────────────────────────────────
export interface StartOpts {
  role: Role;
  customRole?: CustomRole;
  round: RoundType;
  format: 'drill' | 'round';
  mode: Mode;
  jd?: string;
  interviewDate?: string;
  loopId?: string;
  loopRoundIndex?: number;
  targetSkill?: string;
  progressItemId?: string;
  isRetest?: boolean;
  /** Ask about the user's resume or notes instead of drawing from the bank. Checked by the caller. */
  source?: PracticeSource;
  profileId?: string;
  company?: string;
  /** Generate new questions (web search / JD) instead of drawing from the bank. */
  fresh?: boolean;
  language?: Language;
  /** Use exactly these questions (immediate retry). */
  plan?: string[];
  retryOf?: { sessionId: string; questionId: string };
}

/** Pick the coding language for a problem: the requested one if it is offered and installed, else the first that is. */
async function initCode(s: Session, problemId: string, wanted?: Language) {
  const p = getProblem(problemId);
  if (!p) return;
  const langs = languagesFor(p);
  const installed = await runtimes();
  const usable = langs.filter((l) => installed[l]);
  const lang = wanted && usable.includes(wanted) ? wanted : usable[0] || langs[0] || 'java';
  s.artifacts.language = lang;
  s.artifacts.code = starterFor(p, lang);
  s.artifacts.codeByLang = { [lang]: s.artifacts.code };
}

export async function startSession(o: StartOpts): Promise<Session> {
  const settings = getSettings();
  const item = o.progressItemId ? store.get<ProgressItem>('progress', o.progressItemId) : undefined;
  if (item?.skill === 'study-knowledge' && !canPractice(item)) throw new Error('The Study Hub questions this came from were removed. You can delete it on the Progress page.');
  if (item?.skill === 'notes-knowledge' && !canPractice(item)) throw new Error('The notes this came from were deleted, so it can no longer be practiced. You can delete it on the Progress page.');
  const source = o.source || (item?.source && sourceAvailable(item.source) ? item.source : undefined);
  if (source) o = { ...o, round: SOURCE_ROUND[source.kind] };
  if (!ROLE_ROUNDS[o.role]?.includes(o.round) && !(o.plan?.length || item)) throw new Error('This role does not have that round');
  const customRole = o.role === 'custom' ? o.customRole || settings.customRole : undefined;
  if (o.role === 'custom' && !customRole) throw new Error('Describe your role first');
  const exclude = item ? item.usedQuestionIds : [];
  let plan = o.plan?.length ? o.plan : source ? [] : selectPlan({
    role: o.role,
    customRole,
    round: o.round,
    format: o.format,
    jd: o.jd,
    targetSkill: o.targetSkill,
    exclude,
    profileId: o.profileId,
    company: o.company,
  });
  // Generate when asked to, or when a retest/drill has run out of unused questions for its skill.
  const first = plan.length ? getQuestion(plan[0]) : undefined;
  const outOfQuestions = !!o.targetSkill && (!first || !skillIds(first).includes(o.targetSkill) || exclude.includes(first.id));
  const ai = aiStatus().active === 'ai';
  // The built-in bank cannot know the user's own job, so its job-specific rounds are always written for it.
  const written = !!customRole && ['technical', 'system_design', 'project'].includes(o.round);
  let freshNote = '';
  let fresh = false;
  if (source && !o.plan?.length) {
    const count = item ? 1 : SOURCE_COUNT[o.format];
    const about = item ? `${item.originalQuestion}\nWhat was missing: ${item.stuck}` : undefined;
    let qs: Question[] = [];
    if (source.kind === 'study') qs = plainQuestions(source, { role: o.role, customRole }, count, about, exclude);
    else if (ai)
      try {
        qs = await generateQuestions({ role: o.role, customRole, round: o.round, count, model: settings.model, web: false, jd: source.kind === 'resume' ? o.jd : undefined, company: o.company, profileId: o.profileId, targetSkill: o.targetSkill, source, about });
      } catch (e: any) {
        console.warn('[generate] using plain questions:', e.message);
        freshNote = `The AI could not write questions (${e.message.slice(0, 160)}), so these are simple ones.`;
      }
    else freshNote = 'Without an AI provider, these are simple questions.';
    if (!qs.length) qs = plainQuestions(source, { role: o.role, customRole }, count, about);
    if (o.targetSkill) for (const q of qs) if (!skillIds(q).includes(o.targetSkill)) store.put('questions', q.id, Object.assign(q, { skills: [o.targetSkill, ...q.skills] }));
    plan = qs.map((q) => q.id);
  } else if (!o.plan?.length && ai && GENERATABLE.includes(o.round) && (o.fresh || outOfQuestions || written)) {
    try {
      const qs = await generateQuestions({
        role: o.role,
        customRole,
        round: o.round,
        count: o.format === 'drill' ? 1 : ROUND_COUNTS[o.round],
        model: settings.model,
        web: webSearchAvailable(settings) && (!!o.fresh || !written),
        jd: o.jd,
        company: o.company,
        profileId: o.profileId,
        targetSkill: o.targetSkill,
        background: candidateBackground(),
      });
      plan = qs.map((q) => q.id);
      fresh = true;
      const g = qs[0].generated!;
      freshNote = `Fresh question${qs.length > 1 ? 's' : ''} (${g.by === 'web' ? 'from a web search of recent interview reports' : g.by === 'jd' ? 'tailored to your job description' : 'AI-written'}): ${g.basis}`;
    } catch (e: any) {
      console.warn('[generate] falling back to the bank:', e.message);
      freshNote = `Could not generate fresh questions (${e.message.slice(0, 160)}). Using the question bank instead.`;
    }
  } else if (written && !ai && !o.plan?.length) freshNote = `Questions for "${customRole.title}" need an AI provider; this round uses general software questions.`;
  else if (o.fresh && !ai) freshNote = 'Fresh questions need an AI provider; demo mode uses the question bank.';
  else if (o.fresh) freshNote = `${ROUND_LABELS[o.round]} questions come from the built-in briefs; using the bank.`;
  const s: Session = {
    id: uid('s'),
    role: o.role,
    customRole,
    round: o.round,
    format: o.format,
    mode: o.isRetest ? 'mock' : o.mode,
    jd: o.jd,
    interviewDate: o.interviewDate,
    loopId: o.loopId,
    loopRoundIndex: o.loopRoundIndex,
    targetSkill: o.targetSkill,
    progressItemId: o.progressItemId,
    isRetest: o.isRetest,
    source,
    retryOf: o.retryOf,
    profileId: o.profileId && o.profileId !== 'general' ? o.profileId : undefined,
    company: o.company?.trim() || undefined,
    fresh: fresh || undefined,
    plan,
    qIndex: 0,
    followups: {},
    probesAsked: {},
    phase: 'question',
    turns: [],
    hints: [],
    coachNotes: 0,
    artifacts: {},
    storyIds: [],
    status: 'active',
    demo: aiStatus().active === 'demo',
    startedAt: Date.now(),
    durationMin: o.format === 'drill' ? 15 : ROUND_MINUTES[o.round],
  };
  const q = getQuestion(plan[0])!;
  if (q.problemId) await initCode(s, q.problemId, o.language || settings.codeLanguage);
  const intro =
    o.retryOf
      ? 'Retry: same question as before. Use the feedback — headline first, then the parts you missed. Mock rules, no hints.'
      : o.isRetest
      ? `Retest: ${SKILLS[o.targetSkill!]?.label}. ${exclude.includes(plan[0]) ? 'You have seen every question on this skill, so this one comes back.' : 'This is a fresh question,'} ${exclude.includes(plan[0]) ? 'Mock' : 'mock'} rules — no hints. Take your time.`
      : `${roundLabel({ round: o.round, source })} — ${o.format === 'drill' ? '15-minute drill' : `about ${s.durationMin} minutes`}, ${s.mode === 'mock' ? 'mock mode: feedback comes at the end' : 'coaching mode: ask for a hint any time'}.`;
  const style = [s.profileId ? profileFor(s.profileId).label + ' style' : '', s.company ? `targeting ${s.company}` : ''].filter(Boolean).join(', ');
  s.turns.push(turn({ who: 'system', kind: 'info', text: intro + (style ? ` (${style}.)` : '') }));
  if (freshNote) s.turns.push(turn({ who: 'system', kind: 'info', text: freshNote }));
  const hello = q.persona || o.retryOf ? '' : "Hi, thanks for making the time. I'll be your interviewer today, so let's get started. ";
  s.turns.push(turn({ who: 'interviewer', kind: 'question', text: hello + questionText(q, true, s), questionId: q.id, persona: personaFor(q), source: 'demo' }));
  if (o.loopId) {
    const loop = store.get<Loop>('loops', o.loopId);
    if (loop && o.loopRoundIndex !== undefined && loop.rounds[o.loopRoundIndex]) {
      loop.rounds[o.loopRoundIndex].status = 'in_progress';
      loop.rounds[o.loopRoundIndex].sessionId = s.id;
      store.put('loops', loop.id, loop);
    }
  }
  return save(s);
}

/** `bridge`: the interviewer's own words for leaving the last question. */
async function advance(s: Session, bridge?: string) {
  s.qIndex += 1;
  if (s.qIndex >= s.plan.length) {
    s.phase = 'closing';
    s.reachedClosing = true;
    const persona = s.round === 'customer' ? getQuestion(s.plan[s.plan.length - 1])?.persona : undefined;
    s.turns.push(
      turn({
        who: 'interviewer',
        kind: 'closing',
        persona,
        text: 'Okay, that\'s everything from my side. Do you have any questions for me? (Answer, or end the round for feedback.)',
      }),
    );
    return;
  }
  const q = getQuestion(s.plan[s.qIndex])!;
  if (q.problemId && !s.artifacts.code) await initCode(s, q.problemId, getSettings().codeLanguage);
  s.turns.push(turn({ who: 'interviewer', kind: 'question', text: `${bridge || MOVE_ON[s.qIndex % MOVE_ON.length]} ${questionText(q, !q.briefId || s.qIndex === 0, s)}`, questionId: q.id, persona: personaFor(q), source: 'demo' }));
}

export async function submitAnswer(
  id: string,
  body: { text: string; durationSec?: number; viaVoice?: boolean; storyId?: string; audioId?: string; metrics?: AudioMetrics },
): Promise<Session> {
  const s = store.get<Session>('sessions', id);
  if (!s || s.status !== 'active') throw new Error('Session not active');
  if (s.pausedAt) throw new Error('Session is paused. Resume it first.');
  const text = (body.text || '').trim();
  if (!text) throw new Error('Empty answer');
  const q = currentQuestion(s);
  const story = body.storyId ? store.get<Story>('stories', body.storyId) : undefined;
  const answerTurn = turn({ who: 'candidate', kind: 'answer', text, questionId: q?.id, durationSec: body.durationSec, viaVoice: body.viaVoice, storyId: story?.id });
  s.turns.push(answerTurn);
  if (body.audioId && ID_RE.test(body.audioId) && fs.existsSync(audioPath(s.id, body.audioId))) {
    const wavPath = audioPath(s.id, body.audioId);
    const audio = (answerTurn.audio = { id: body.audioId, metrics: body.metrics, whisper: { status: whisperStatus().available ? 'pending' : 'unavailable' } as const });
    if (whisperStatus().available)
      transcribe(wavPath).then((r) => {
        (audio as any).whisper = r;
        save(s);
      });
  }
  if (story && q) {
    if (!s.storyIds.includes(story.id)) s.storyIds.push(story.id);
  }

  if (s.phase === 'closing') {
    const asked = s.turns.filter((t) => t.who === 'candidate' && !t.questionId).length;
    const persona = s.round === 'customer' ? getQuestion(s.plan[s.plan.length - 1])?.persona : undefined;
    const { value, source } = await withFallback(
      s,
      async () => {
        const transcript = s.turns
          .filter((t) => t.who === 'interviewer' || t.who === 'candidate')
          .slice(-14)
          .map((t) => `${t.who.toUpperCase()}: ${t.who === 'candidate' ? bestText(t) : t.text}`)
          .join('\n');
        const r = await callClaude(
          system(s) + SPOKEN,
          `${context(s)}\n\nRECENT TRANSCRIPT:\n${transcript}\n\nThe interview is over and the candidate is asking you a question: "${text}"\n\nTASK: Answer it the way a thoughtful real interviewer would, in spoken style, max 90 words. If they ask how they did or what to improve, give one or two honest, specific observations from this round (quote them briefly) without a hire verdict, and say detailed feedback follows. If they ask about the company, team or role, answer as a generic interviewer for this kind of role and say plainly that you are a practice interviewer and cannot speak for a real company. Do not invent facts about a real company.${persona ? ` Stay in character as ${persona}.` : ''} JSON: {"text": "..."}`,
          getSettings().model,
        );
        return String(r.text);
      },
      () =>
        /how did i|how was|improve|better|feedback/i.test(text)
          ? 'Fair question — I would rather not give a verdict here, but the detailed feedback after this round covers exactly that, with what to change.'
          : 'Good question. In a real interview, use this time to learn about the team, how success is measured and what the first months look like.',
    );
    s.turns.push(turn({ who: 'interviewer', kind: 'info', persona, text: value, source }));
    if (asked >= 2) {
      s.phase = 'wrapup';
      s.turns.push(turn({ who: 'system', kind: 'info', text: 'That is the end of the round. Click “End round & get feedback”.' }));
    } else s.turns.push(turn({ who: 'system', kind: 'info', text: 'Ask another question, or click “End round & get feedback”.' }));
    return save(s);
  }
  if (s.phase !== 'question' || !q) return save(s);

  if (s.mode === 'coaching') {
    const { value, source } = await withFallback(
      s,
      async () => {
        const r = await callClaude(
          system(s) + ' You are in COACHING mode: be supportive but honest.' + SPOKEN,
          `${context(s, q, story)}\n\nTASK: Briefly coach the candidate on their latest attempt (max 70 words): what it covered, the single most important thing missing (if any), and invite a retry. Do not give the full answer. JSON: {"text": "..."}`,
          getSettings().model,
        );
        return String(r.text);
      },
      () => demoCoachNote(s, q),
    );
    s.coachNotes += 1;
    s.turns.push(turn({ who: 'coach', kind: 'coach_note', text: value, questionId: q.id, source }));
    recordStoryUse(story, s, q);
    return save(s);
  }

  // Mock mode: follow up or move on.
  const asked = s.followups[q.id] || 0;
  const max = (s.format === 'drill' ? MAX_FOLLOWUPS[q.round] + 1 : MAX_FOLLOWUPS[q.round]) + profileFor(s.profileId).followupDelta;
  let next: { text: string; probe: string } | null = null;
  let source: 'ai' | 'demo' = 'demo';
  let bridge: string | undefined;
  if (asked < max) {
    const r = await withFallback(
      s,
      async () => {
        const out = await callClaude(
          system(s) + SPOKEN,
          `${context(s, q, story)}\n\nFollow-ups already asked on this question: ${asked} of max ${max}. Probes used: ${(s.probesAsked[q.id] || []).join(', ') || 'none'}.\n\nTASK: Decide whether to ask ONE follow-up on the current question or move on. Priorities: (1) an unsupported claim in their latest answer — quote it and ask how they know; (2) an unexplained trade-off; (3) an uncovered rubric point. ${q.round === 'coding' ? 'For coding, probe how they spotted the pattern from the constraints, why the approach is correct, which edge cases matter, and how they derived BOTH time and space complexity. ' : ''}${story ? 'They are using a saved story: probe it from an angle not yet covered (ownership, decision, trade-off, substantiated outcome, what they would change). ' : ''}${q.persona ? `Stay in character as ${q.persona}. ` : ''}When you quote or paraphrase the candidate, stay faithful to what they actually said (prefer quoting); never attribute a claim or design they did not state. If their latest message is a clarifying question, answer it briefly as an interviewer would (state reasonable assumptions) instead of probing. If the answer already covers the rubric well, move on. JSON: {"action": "followup" | "next", "text": "<follow-up: the short reaction, then the question, max 45 words. When moving on: only a short bridge to the next topic, max 15 words, no question and no verdict>", "probe": "<rubric skill id, or 'claim' or 'tradeoff'>"}`,
          getSettings().model,
        );
        if (out.action === 'followup' && out.text) return { text: String(out.text), probe: String(out.probe || 'ai') };
        const line = typeof out.text === 'string' ? out.text.trim() : '';
        if (line && line.length <= 160 && !line.includes('?')) bridge = line;
        return null;
      },
      () => demoFollowup(s, q, text, story),
    );
    next = r.value;
    source = r.source;
  }
  recordStoryUse(story, s, q);
  if (next) {
    s.followups[q.id] = asked + 1;
    s.probesAsked[q.id] = [...(s.probesAsked[q.id] || []), next.probe];
    s.turns.push(turn({ who: 'interviewer', kind: 'followup', text: next.text, questionId: q.id, persona: personaFor(q), source }));
  } else {
    await advance(s, bridge);
  }
  return save(s);
}

function recordStoryUse(story: Story | undefined, s: Session, q: Question) {
  if (!story) return;
  if (!story.usedIn.some((u) => u.sessionId === s.id && u.questionId === q.id)) {
    story.usedIn.push({ sessionId: s.id, questionId: q.id, ts: Date.now() });
    store.put('stories', story.id, story);
  }
}

export async function nextQuestion(id: string): Promise<Session> {
  const s = store.get<Session>('sessions', id);
  if (!s || s.status !== 'active') throw new Error('Session not active');
  if (s.pausedAt) throw new Error('Session is paused. Resume it first.');
  if (s.phase === 'question') await advance(s);
  return save(s);
}

export async function requestHint(id: string): Promise<Session> {
  const s = store.get<Session>('sessions', id);
  if (!s || s.status !== 'active') throw new Error('Session not active');
  if (s.pausedAt) throw new Error('Session is paused. Resume it first.');
  if (s.mode !== 'coaching') throw new Error('Hints are only available in Coaching mode');
  const q = currentQuestion(s);
  if (!q) throw new Error('No active question');
  const prev = s.hints.filter((h) => h.questionId === q.id);
  const level = Math.min(4, prev.length + 1);
  if (prev.length >= 4) {
    s.turns.push(turn({ who: 'coach', kind: 'hint', text: 'You have seen the full explanation. Try a clean answer in your own words, then move on.', questionId: q.id }));
    return save(s);
  }
  if (level === 4) {
    // Retry before explanation: require an answer after the last hint.
    const lastHintTs = prev[prev.length - 1]?.ts || 0;
    const retried = s.turns.some((t) => t.who === 'candidate' && t.questionId === q.id && t.ts > lastHintTs);
    if (!retried) {
      s.turns.push(turn({ who: 'coach', kind: 'hint', text: 'Try once more using the last hint first — after that attempt I can show the full explanation.', questionId: q.id }));
      return save(s);
    }
  }
  const kinds: HintKind[] = ['nudge', 'pattern', 'strategy', 'explanation'];
  const kind = kinds[level - 1];
  const problem = q.problemId ? getProblem(q.problemId) : undefined;
  const instructions: Record<number, string> = {
    1: 'Give a small nudge (one or two sentences, ideally a guiding question). Do NOT name the algorithm or pattern and do NOT give the answer.',
    2: problem
      ? `Name the DSA pattern and which constraint points to it, in two sentences. Reference: ${problem.pattern}`
      : 'Name the single most important area their answer is missing and why it matters, in two sentences.',
    3: problem
      ? `Give the implementation strategy in 2-3 sentences, no code. Reference: ${problem.strategy}`
      : 'Give a structure for a strong answer (3-5 short bullet-like phrases), without writing the answer for them.',
    4: 'Give the full explanation of a strong answer, concisely (max 120 words), based on the reference outline.',
  };
  const { value, source } = await withFallback(
    s,
    async () => {
      const r = await callClaude(system(s) + ' You are in COACHING mode.' + SPOKEN, `${context(s, q)}\n\nTASK (hint level ${level}/4): ${instructions[level]} JSON: {"text": "..."}`, getSettings().model);
      return String(r.text);
    },
    () => demoHint(s, q, level),
  );
  s.hints.push({
    questionId: q.id,
    level,
    kind,
    namedPattern: !!problem && level >= 2,
    gaveStrategy: !!problem && level >= 3,
    ts: Date.now(),
  });
  const label = { nudge: 'Hint (nudge)', pattern: problem ? 'Hint (pattern named)' : 'Hint (focus area)', strategy: problem ? 'Hint (implementation strategy)' : 'Hint (structure)', explanation: 'Explanation' }[kind];
  s.turns.push(turn({ who: 'coach', kind: 'hint', text: `${label}: ${value}`, questionId: q.id, hintLevel: level, hintKind: kind, source }));
  return save(s);
}

// ── Grading ────────────────────────────────────────────────────────────
const ROUND_CRITERIA: Record<RoundType, string> = {
  recruiter: 'Technical accuracy = factual, consistent career facts and realistic logistics. Reasoning = clear motivation and fit argument. Clarity = concise, under 2 minutes per answer.',
  coding: 'Technical accuracy = working, correct code (test results count heavily) and correct complexity. Reasoning = spotting the pattern from constraints, correctness argument, edge cases, deriving time AND space complexity. Clarity = clarifying first and thinking aloud.',
  technical: 'Technical accuracy = correct fundamentals and production realism. Reasoning = trade-offs, debugging method, evidence. Clarity = structured, headline first.',
  system_design: 'Technical accuracy = sound architecture, data model, failure handling. Reasoning = requirements-driven choices and explicit trade-offs. Clarity = drove the discussion, clear structure.',
  project: 'Technical accuracy = credible technical depth of their own work. Reasoning = how decisions were made and outcomes substantiated. Clarity = clear separation of "I" vs "we".',
  behavioral: 'Technical accuracy = the story directly answers the competency asked. Reasoning = reflection and judgment. Clarity = STAR structure, concise, first person.',
  customer: 'Technical accuracy = sound discovery, success metrics and rollout. Reasoning = trade-offs and risk. Clarity = tailoring the message to engineering lead vs business sponsor.',
};

async function aiGrade(s: Session): Promise<Omit<Feedback, 'createdProgressIds' | 'retestOutcome'>> {
  const qs = s.plan.map((id) => getQuestion(id)!).filter((q) => answersFor(s, q.id).length || (q.round === 'coding' && s.artifacts.code));
  const line = (t: Turn) => {
    const clarifying = t.who === 'candidate' && isClarifyingQuestion(bestText(t));
    const head = `${t.who.toUpperCase()}${t.hintKind ? ` [${t.hintKind}]` : ''}${clarifying ? ' [CLARIFYING QUESTION]' : ''}${t.viaVoice ? ' [spoken; browser speech-to-text, may contain misheard words]' : ''}`;
    const w = t.audio?.whisper;
    const verbatim = w?.status === 'done' && w.text ? `\n  VERBATIM (local Whisper, fillers kept): ${w.text}` : '';
    return `${head}: ${t.text}${verbatim}`;
  };
  const blocks = qs.map((q) => {
    const ts = s.turns.filter((t) => t.questionId === q.id);
    return `QUESTION [${q.id}]: ${q.prompt}\nRUBRIC: ${rubricFor(q).map((p) => `${p.skill} = ${p.label}`).join('; ')}\nREFERENCE OUTLINE: ${q.outline}\nTRANSCRIPT:\n${ts.map(line).join('\n')}`;
  });
  const delivery = deliveryAnswers(s);
  const answered = s.plan.filter((id) => answersFor(s, id).length).length;
  const extras: string[] = [];
  if (s.round === 'coding' && s.artifacts.code) {
    const r = s.artifacts.lastRun;
    extras.push(`FINAL CODE (${LANGUAGE_LABELS[s.artifacts.language || 'java']}):\n${s.artifacts.code.slice(0, 6000)}\nTEST RESULT: ${r ? (r.compiled ? `${r.passed}/${r.total} passed` : 'did not compile') : 'never run'}`);
  }
  if (s.round === 'system_design') extras.push(`DESIGN WORK:\n${JSON.stringify(s.artifacts.design || {}).slice(0, 4000)}\nSKETCH: ${JSON.stringify(s.artifacts.sketch || {}).slice(0, 1500)}`);
  if (s.round === 'customer' && s.artifacts.briefNotes) extras.push(`BRIEF NOTES:\n${s.artifacts.briefNotes.slice(0, 2000)}`);
  const closing = s.turns.filter((t) => t.who === 'candidate' && !t.questionId).map((t) => t.text).join(' ');
  const spoken = s.turns.some((t) => t.viaVoice);
  const prompt = [
    `ROLE: ${roleLabel(s)}. ROUND: ${roundLabel(s)}. MODE: ${s.mode}.`,
    roleNote(s),
    s.jd ? `JOB DESCRIPTION (excerpt): ${s.jd.slice(0, 2000)}` : '',
    `CANDIDATE BACKGROUND NOTES: ${candidateBackground() || NO_BACKGROUND}`,
    `CRITERIA FOR THIS ROUND: ${ROUND_CRITERIA[s.round]}`,
    profileFor(s.profileId).bar ? `GRADING BAR (${profileFor(s.profileId).label}): ${profileFor(s.profileId).bar}` : '',
    s.company ? `The candidate is preparing for ${s.company}; calibrate the hire signal to that company's known bar.` : '',
    s.targetSkill ? `This session targets the skill "${s.targetSkill}" (${SKILLS[s.targetSkill]?.label}). Be strict on those rubric points.` : '',
    `HELP RECEIVED: ${helpSummary(s)}`,
    answered < s.plan.length
      ? `PARTIAL ROUND: the candidate ended early and answered ${answered} of ${s.plan.length} planned questions. Grade only what was answered, say clearly that the verdict is provisional, and do not penalise questions that were never asked.`
      : '',
    spoken
      ? 'SPOKEN ANSWERS: answers marked [spoken] were transcribed by browser speech recognition, which often mishears technical terms (e.g. "DV" for "DB"). Do NOT penalise transcription errors or odd words that are plausibly misheard; judge clarity on structure, directness and whether a listener could follow the point. If a VERBATIM transcript is present, prefer it for what was actually said.'
      : '',
    ...blocks,
    ...extras,
    delivery.length
      ? `DELIVERY METRICS (measured from recordings; rough norms: 130-160 wpm, under 5 fillers/min, pitch variation above ~2 semitones is not monotone):\n${delivery
          .map((d, i) => `Answer ${i + 1}: ${d.durationSec}s, ${d.wpm ?? '?'} wpm, thinking ${d.thinkingSec ?? '?'}s, fillers/min ${d.fillersPerMin ?? 'not measured'}, long pauses ${d.longPauses}, pitch variation ${d.pitchVarSemitones ?? '?'} st, trailing off ${d.trailingOff}`)
          .join('\n')}`
      : '',
    s.reachedClosing ? `CANDIDATE'S QUESTIONS FOR THE INTERVIEWER: ${closing || '(none)'}` : 'The round ended before the "questions for the interviewer" stage; do not comment on it.',
    `FAIRNESS RULES:
- A short clarifying question before answering (marked [CLARIFYING QUESTION]) is good interview practice. Never call it a thin or weak answer, never advise against asking it, and count it as evidence of clarifying requirements.
- The interviewer's follow-ups sometimes paraphrase the candidate imperfectly. Judge the candidate ONLY against their own words (prefer the VERBATIM transcript). If the candidate corrects a paraphrase and the correction matches what they actually said, the correction is accurate and must not be counted against them; you may still note if they then did not answer the substance of the follow-up.`,
    `TASK: Grade the round. Mark a rubric point met ONLY if the candidate's own words or work demonstrate it, and give a short exact quote as evidence (or "Not addressed"). Scores are 1-4 where 4 = strong hire at this level. Choose up to 2 improvements with the biggest impact; each must use one of the rubric skill ids above, quote the candidate, say concretely what was missing, give 2-4 ordered steps to fix it (each starts with a verb and is specific to this question, not generic advice), an example of exactly how the missing part could be said, and a short retry or drill. Then list the top 3 things to do differently next session, each specific enough to check afterwards.
For EVERY question, also write a model answer: what a strong ${roleLabel(s)} candidate would say aloud, first person, headline first, structured, 120-220 words${s.round === 'coding' ? ' (explain clarifications, approach, why it is correct, complexity, edge cases and testing; no code)' : ''}. Use the candidate's background only where they actually stated it, and write numbers they would need to supply as placeholders like [X ms] instead of inventing metrics. Then write a strong answer (40-100 words) to each follow-up the interviewer actually asked on that question, quoting the follow-up. Be direct and concise. Do not invent anything the candidate did not say. The candidate reads this themselves: in every field speak to them as "you", never "the candidate" or "they".
JSON:
{"summary": "<2 sentences>", "signal": "Strong hire|Lean hire|Lean no hire|No hire",
 "technical": {"score": 1, "why": "..."}, "reasoning": {"score": 1, "why": "..."}, "clarity": {"score": 1, "why": "..."},
 "perQuestion": [{"questionId": "...", "points": [{"skill": "...", "met": true, "evidence": "..."}], "wentWell": "<one specific thing they did well, or empty>", "modelAnswer": "...", "followupAnswers": [{"question": "<follow-up as asked>", "answer": "..."}]}],
 "improvements": [{"skill": "...", "questionId": "...", "missing": "...", "quote": "...", "steps": ["..."], "example": "...", "drill": "..."}],
 "nextActions": ["...", "...", "..."],
 "interviewerQuestions": "<one sentence on the questions they asked at the end, or empty string if that stage was not reached>"${delivery.length ? `,
 "delivery": {"score": 1, "why": "<how they sounded: pace, fillers, pauses, structure of spoken answers>", "tips": ["<max 2 concrete speaking tips; never discourage clarifying questions>"]}` : ''}}`,
  ]
    .filter(Boolean)
    .join('\n\n');
  const r = await callClaude(
    'You are a calibrated, strict interview grader. Ground every judgment in quoted evidence from the candidate. Respond with a single JSON object only.',
    prompt,
    getSettings().model,
    240000,
    { effort: 'high' },
  );

  // Validate and merge with deterministic structure.
  const base = questionResults(s);
  const perQuestion = base.map((bq) => {
    const aq = (r.perQuestion || []).find((x: any) => x.questionId === bq.questionId);
    const list = (v: any) => (Array.isArray(v) ? v : []);
    return {
      ...bq,
      wentWell: typeof aq?.wentWell === 'string' && aq.wentWell.trim() ? aq.wentWell.trim() : undefined,
      modelAnswer: typeof aq?.modelAnswer === 'string' && aq.modelAnswer.trim() ? aq.modelAnswer.trim() : undefined,
      modelAnswerSource: typeof aq?.modelAnswer === 'string' && aq.modelAnswer.trim() ? ('ai' as const) : undefined,
      followupAnswers: list(aq?.followupAnswers)
        .filter((x: any) => x && typeof x.question === 'string' && typeof x.answer === 'string')
        .slice(0, 6)
        .map((x: any) => ({ question: x.question.trim(), answer: x.answer.trim() })),
      points: bq.points.map((bp) => {
        const ap = aq?.points?.find((p: any) => p.skill === bp.skill);
        return ap ? { ...bp, met: !!ap.met, evidence: String(ap.evidence || (ap.met ? '' : 'Not addressed.')) } : bp;
      }),
    };
  });
  const dim = (d: any, fallback: string) => ({ score: Math.max(1, Math.min(4, Math.round(Number(d?.score) || 1))), why: String(d?.why || fallback) });
  const signals = ['Strong hire', 'Lean hire', 'Lean no hire', 'No hire'];
  const improvements = (r.improvements || [])
    .filter((i: any) => SKILLS[i.skill])
    .slice(0, 2)
    .map((i: any) => ({
      skill: i.skill,
      skillLabel: SKILLS[i.skill].label,
      questionId: getQuestion(i.questionId) ? i.questionId : qs[0]?.id,
      missing: String(i.missing || ''),
      quote: String(i.quote || answersFor(s, i.questionId).join(' ').slice(0, 260) || 'No answer recorded.'),
      drill: String(i.drill || SKILLS[i.skill].drill),
      steps: (Array.isArray(i.steps) ? i.steps : []).map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 5),
      example: typeof i.example === 'string' && i.example.trim() ? i.example.trim() : undefined,
    }));
  return {
    source: 'ai',
    summary: String(r.summary || ''),
    signal: signals.includes(r.signal) ? r.signal : 'Lean no hire',
    technical: dim(r.technical, ''),
    reasoning: dim(r.reasoning, ''),
    clarity: dim(r.clarity, ''),
    perQuestion,
    improvements,
    pacing: pacingNotes(s),
    interviewerQuestions: s.reachedClosing && r.interviewerQuestions ? String(r.interviewerQuestions) : undefined,
    helpSummary: helpSummary(s),
    nextActions: (Array.isArray(r.nextActions) ? r.nextActions : []).map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 3),
    aiDelivery: r.delivery,
  } as any;
}

export async function endSession(id: string): Promise<Session> {
  const s = store.get<Session>('sessions', id);
  if (!s) throw new Error('Not found');
  if (s.status === 'completed') return s;
  s.endedAt = Date.now();
  const feedback = await grade(s);

  // Retest / targeted drill outcome.
  if (s.progressItemId && s.targetSkill) {
    const pts = feedback.perQuestion.flatMap((q) => q.points.filter((p) => p.skill === s.targetSkill));
    let passed = pts.length > 0 && pts.every((p) => p.met);
    let reason = pts.length ? `${pts.filter((p) => p.met).length}/${pts.length} “${SKILLS[s.targetSkill].label}” rubric points met` : 'The target skill was not assessed (no answer).';
    if (s.round === 'coding') {
      const run = s.artifacts.lastRun;
      const testsOk = !!run && run.ok;
      passed = passed && testsOk;
      reason += testsOk ? '; all tests pass' : '; tests not passing';
    }
    const independent = s.mode === 'mock' && s.hints.length === 0 && s.coachNotes === 0;
    reason += independent ? '; no hints or coaching.' : '; help was used, so it does not count as independent.';
    feedback.retestOutcome = { itemId: s.progressItemId, skill: s.targetSkill, passed, independent, reason };
  }

  s.feedback = feedback;
  s.status = 'completed';
  s.phase = 'done';
  feedback.createdProgressIds = applyFeedbackToProgress(s, getSettings());
  recordInterview(s);
  return finishLoop(s);
}

/** Wait (bounded) for this session's Whisper jobs, then grade with AI or demo rules. */
async function grade(s: Session): Promise<Feedback> {
  const pending = pendingFor(path.join(path.dirname(store.file), 'audio', s.id) + path.sep);
  if (pending.length) await Promise.race([Promise.all(pending), new Promise((r) => setTimeout(r, 5 * 60_000))]);
  const { value } = await withFallback(s, () => aiGrade(s), () => demoGrade(s));
  const { aiDelivery, ...rest } = value as any;
  const feedback: Feedback = { ...rest, createdProgressIds: [] };
  // Demo grading (or a sparse AI reply): fall back to the bank's reference outline and drills.
  for (const q of feedback.perQuestion) {
    if (!q.modelAnswer) {
      const outline = getQuestion(q.questionId)?.outline;
      if (outline) Object.assign(q, { modelAnswer: outline, modelAnswerSource: 'outline' });
    }
  }
  for (const imp of feedback.improvements) if (!imp.steps?.length) imp.steps = [SKILLS[imp.skill]?.probe ? `Answer this before moving on: ${SKILLS[imp.skill].probe}` : '', imp.drill].filter(Boolean);
  if (!feedback.nextActions?.length) feedback.nextActions = feedback.improvements.map((i) => i.drill).slice(0, 3);
  const answered = s.plan.filter((id) => answersFor(s, id).length).length;
  if (answered < s.plan.length) {
    feedback.partial = { answered, total: s.plan.length };
    if (!/provisional|partial/i.test(feedback.summary))
      feedback.summary = `Partial round (${answered} of ${s.plan.length} questions answered) — provisional verdict. ${feedback.summary}`;
  }
  const delivery = ruleDelivery(s);
  if (delivery) {
    if (aiDelivery?.score) {
      delivery.score = { score: Math.max(1, Math.min(4, Math.round(Number(aiDelivery.score) || delivery.score!.score))), why: String(aiDelivery.why || delivery.score!.why) };
      for (const tip of (aiDelivery.tips || []).slice(0, 2)) delivery.notes.unshift(String(tip));
    }
    feedback.delivery = delivery;
  }
  return feedback;
}

/** Re-grade a completed session with the current grader (e.g. after grading improvements). */
export async function regradeSession(id: string): Promise<Session> {
  const s = store.get<Session>('sessions', id);
  if (!s || s.status !== 'completed') throw new Error('Only completed sessions can be re-graded');
  const old = s.feedback;
  const feedback = await grade(s);
  if (s.progressItemId && s.targetSkill && old?.retestOutcome) {
    const pts = feedback.perQuestion.flatMap((q) => q.points.filter((p) => p.skill === s.targetSkill));
    feedback.retestOutcome = { ...old.retestOutcome, passed: pts.length > 0 && pts.every((p) => p.met) && (s.round !== 'coding' || !!s.artifacts.lastRun?.ok) };
  }
  s.feedback = feedback;
  feedback.createdProgressIds = applyFeedbackToProgress(s, getSettings());
  recordInterview(s);
  return save(s);
}

function finishLoop(s: Session): Session {

  if (s.loopId) {
    const loop = store.get<Loop>('loops', s.loopId);
    if (loop && s.loopRoundIndex !== undefined && loop.rounds[s.loopRoundIndex]) {
      loop.rounds[s.loopRoundIndex].status = 'done';
      loop.rounds[s.loopRoundIndex].sessionId = s.id;
      if (loop.rounds.every((r) => r.status === 'done' || r.status === 'skipped')) loop.status = 'completed';
      store.put('loops', loop.id, loop);
    }
  }
  return save(s);
}

/** Stop the clock (coaching only). Calling it again while paused only updates the saved draft. */
export function pauseSession(id: string, draft?: string): Session {
  const s = store.get<Session>('sessions', id);
  if (!s || s.status !== 'active') throw new Error('Session not active');
  if (s.mode !== 'coaching') throw new Error('Pause is only available in Coaching mode');
  s.pausedAt ??= Date.now();
  if (typeof draft === 'string') s.pausedDraft = draft;
  return save(s);
}

export function resumeSession(id: string): Session {
  const s = store.get<Session>('sessions', id);
  if (!s || s.status !== 'active') throw new Error('Session not active');
  if (s.pausedAt) s.pausedMs = (s.pausedMs || 0) + Date.now() - s.pausedAt;
  delete s.pausedAt;
  delete s.pausedDraft;
  return save(s);
}

export function updateArtifacts(id: string, patch: Partial<Session['artifacts']>): Session {
  const s = store.get<Session>('sessions', id);
  if (!s) throw new Error('Not found');
  s.artifacts = { ...s.artifacts, ...patch };
  return save(s);
}

export { matchPoint };
