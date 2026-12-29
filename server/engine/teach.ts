// "Teach it": the user explains a Study Hub question to an AI learner. The
// learner secretly knows the answer and asks questions aimed at what is missing
// or wrong. The AI judges each explanation; the rules (tries, help, when it is
// finished, and the result) are decided here, not by the AI.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { QuizVerdict, StudyProgress, StudyQuestion, Teaching, TeachMistake, TeachPoint, TeachSummary, TeachView, Turn, WhisperResult } from '../../shared/types.js';
import { getSettings } from '../settings.js';
import { store, uid } from '../store.js';
import { transcribe } from '../whisper.js';
import { callModel, providerStatus } from './llm.js';
import { allStudy, getStudyQuestion, recordTeaching, similarity, terms } from './study.js';

/** Failed tries at a mistake before the learner explains it. */
const MAX_TRIES = 2;
const MAX_HELP = 3;
const MAX_TEXT = 8000;

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const save = (t: Teaching) => store.put('teachings', t.id, t);
const say = (t: Teaching, x: Omit<Turn, 'id' | 'ts'>) => t.turns.push({ id: uid('t'), ts: Date.now(), ...x });
const learner = (t: Teaching, text: string, kind: Turn['kind'] = 'info') => say(t, { who: 'interviewer', persona: 'Learner', kind, text, source: 'ai' });
const openPoints = (t: Teaching) => t.points.filter((p) => p.status === 'open');
const openMistake = (t: Teaching) => t.mistakes.find((m) => m.state === 'open');

function need(id: string): Teaching {
  const t = store.get<Teaching>('teachings', id);
  if (!t) throw new Error('This teaching session was not found.');
  return t;
}
function needActive(id: string): Teaching {
  const t = need(id);
  if (t.status !== 'active') throw new Error('This teaching session is over.');
  if (t.pausedAt) throw new Error('This session is paused. Resume it first.');
  return t;
}
function needAi() {
  if (providerStatus().active !== 'ai') throw new Error('Teaching needs an AI provider. Connect one in Settings.');
}

// One AI request at a time per session or question: a double click must not send two.
const busy = new Set<string>();
async function once<T>(key: string, fn: () => Promise<T>): Promise<T> {
  if (busy.has(key)) throw new Error('Still working on the last request.');
  busy.add(key);
  try {
    return await fn();
  } finally {
    busy.delete(key);
  }
}
/** After waiting for the AI: the session may have been stopped, paused or deleted meanwhile. */
const still = (t: Teaching) => needActive(t.id);

/** What the page gets: the points not explained yet keep their names to themselves. */
function view(t: Teaching): TeachView {
  if (t.status === 'completed') return { teaching: t, related: related(t) };
  return { teaching: { ...t, reference: '', mistakes: [], points: t.points.map((p) => (p.status === 'open' ? { ...p, label: '', followUp: undefined, core: undefined } : p)) } };
}

/** The closest question of the same topic that the user does not know well yet. */
function related(t: Teaching): TeachView['related'] {
  const q = getStudyQuestion(t.studyId);
  if (!q) return undefined;
  const mine = terms(q.question);
  const best = allStudy()
    .filter((x) => x.id !== q.id && x.type !== 'choice' && x.technology === q.technology && x.topic === q.topic)
    .map((x) => {
      const c = store.get<StudyProgress>('studyprogress', x.id)?.confidence;
      return { x, score: similarity(mine, terms(x.question)) + (x.subtopic === q.subtopic ? 0.3 : 0) - (c === 'mastered' || c === 'confident' ? 1 : 0) };
    })
    .sort((a, b) => b.score - a.score)[0];
  return best && { id: best.x.id, question: best.x.question };
}

// ── Starting ───────────────────────────────────────────────────────────
function material(q: StudyQuestion): string {
  const part = (name: string, v: string | undefined, max: number) => (v ? `${name}:\n${v.slice(0, max)}` : '');
  return [
    part('ANSWER', q.answer, 4000),
    part('IN PLAIN WORDS', q.simple, 800),
    part('HOW IT WORKS INSIDE', q.internals, 1500),
    part('EXAMPLE', q.example, 1000),
    part('ALTERNATIVES', q.alternatives, 1000),
    part('COMMON MISTAKES', q.mistakes.map((m) => `- ${m}`).join('\n'), 1200),
  ].filter(Boolean).join('\n\n');
}

export function startTeaching(studyId: string): Promise<TeachView> {
  const q = getStudyQuestion(studyId);
  if (!q) throw new Error('Question not found');
  if (q.type === 'choice') throw new Error('Multiple-choice questions cannot be taught yet.');
  const going = store.all<Teaching>('teachings').find((t) => t.studyId === studyId && t.status === 'active');
  if (going) return Promise.resolve(view(going));
  needAi();
  return once(`start-${studyId}`, async () => {
    const given = q.followUps.slice(0, 3);
    const r = await callModel(
      'You prepare a teaching exercise for a software engineer. Be accurate. Respond with a single JSON object only.',
      `QUESTION: ${q.question}\nSUBJECT: ${q.technology}, ${q.topic}\n\n${material(q) || 'There is no saved answer.'}\n\n${given.length ? `FOLLOW-UPS:\n${given.map((f, i) => `${i}. ${f.question}\n   ${f.answer.slice(0, 800)}`).join('\n')}` : 'There are no saved follow-ups.'}

TASK: The user will explain this question aloud to a beginner. List the KEY POINTS a complete spoken explanation needs.
- "points": 3 to 5 separate ideas from the ANSWER, most important first. The first one is the main idea, without which nothing is explained. Each label is a short statement of the idea (4 to 12 words), checkable against what somebody says. Leave out side details.
- "followUps": ${given.length ? 'for each follow-up above, in the same order, "label" = the one idea its answer must contain (4 to 12 words).' : 'write 2 or 3 natural follow-up questions on this topic, each with "question", "answer" (1 to 3 sentences) and "label" (the one idea the answer must contain, 4 to 12 words).'}
${q.answer ? '' : '- "answer": a correct spoken interview answer to the question, 100 to 180 words. Take the points from it.\n'}JSON: {"points": ["..."], "followUps": [{${given.length ? '' : '"question": "...", "answer": "...", '}"label": "..."}]${q.answer ? '' : ', "answer": "..."'}}`,
      getSettings().model,
      90000,
      { effort: 'low' },
    );
    const labels = list(r.points).map((x) => str(typeof x === 'string' ? x : x?.label, 200)).filter(Boolean).slice(0, 5);
    const reference = q.answer || str(r.answer, 4000);
    if (labels.length < 2 || !reference) throw new Error('The AI could not prepare this question. Please try again.');
    const written = list(r.followUps);
    const follow = (given.length ? given.map((f, i) => ({ ...f, label: str(written[i]?.label, 200) || f.question })) : written.slice(0, 3).map((f) => ({ question: str(f?.question, 300), answer: str(f?.answer, 1000), label: str(f?.label, 200) })))
      .filter((f) => f.question && f.answer && f.label);
    if (!getStudyQuestion(studyId)) throw new Error('Question not found');
    const points: TeachPoint[] = [
      ...labels.map((label, i) => ({ id: `p${i + 1}`, label, core: i === 0 || undefined, status: 'open' as const, help: 0 })),
      ...follow.map((f, i) => ({ id: `f${i + 1}`, label: f.label, followUp: f.question, status: 'open' as const, help: 0 })),
    ];
    const t: Teaching = {
      id: uid('te'), studyId, question: q.question, topic: `${q.technology} › ${q.topic}`, reference,
      aiReference: !q.answer, aiFollowUps: !given.length && follow.length > 0,
      points, mistakes: [], turns: [], phase: 'teach', status: 'active', startedAt: Date.now(),
    };
    const labelled = [t.aiReference && 'has no saved answer, so the AI wrote one to compare with', t.aiFollowUps && 'has no saved follow-ups, so the AI wrote them'].filter(Boolean);
    if (labelled.length) say(t, { who: 'system', kind: 'info', text: `This question ${labelled.join(', and ')}. Check anything important yourself.` });
    learner(t, `Hi! I keep hearing about this, and I don't really get it: ${q.question} Could you explain it to me from the start, as if it's all new to me?`, 'question');
    save(t);
    return view(t);
  });
}

// ── Teaching ───────────────────────────────────────────────────────────
const LEARNER = [
  'You play a curious, friendly beginner whom the user is teaching, so that they find out whether they really understand a topic.',
  'You secretly know the reference material and use it only to choose what to ask. Judge correctness by it and by well-established facts; other correct wording or extra correct facts are never mistakes.',
  'The user mostly speaks: their words come from speech recognition, which mishears technical terms. Never treat a likely mishearing, a filler or a slip of grammar as a mistake.',
  'Respond with a single JSON object only.',
].join(' ');
const SPOKEN = 'It is read aloud: one to three short, natural sentences, at most 45 words, no lists or formatting, exactly one question. React to something specific they said, and vary how you start. Do not praise, do not grade, and do not say whether they were right. Never name or give away an idea that is still open.';

const transcript = (t: Teaching) =>
  t.turns.filter((x) => x.who !== 'system').slice(-16).map((x) => `${x.who === 'candidate' ? 'USER' : x.who === 'coach' ? 'HINT' : 'LEARNER'}: ${x.text.slice(0, 2500)}`).join('\n');

function context(t: Teaching): string {
  const q = getStudyQuestion(t.studyId);
  const point = (p: TeachPoint) => `[${p.id}] ${p.label}${p.followUp ? ` (answers the follow-up "${p.followUp}")` : ''}: ${p.status === 'open' ? 'OPEN' : 'done'}`;
  const saved = q?.answer ? material(q) : `ANSWER:\n${t.reference}`;
  return `TOPIC QUESTION: ${t.question}\n\nREFERENCE (secret):\n${saved}\n\nKEY POINTS (secret):\n${t.points.map(point).join('\n')}\n\nCONVERSATION:\n${transcript(t)}`;
}

function mistakeRules(m?: TeachMistake): string {
  if (!m) return `- "wrong": if the latest message says something clearly false about the topic, {"said": "<their words, short>", "truth": "<what is true, one sentence>", "pointId": "<the key point it concerns, or empty>"}; otherwise null. Something missing or vague is not wrong. If there is one, "reply" must be a concrete question or situation in which their claim leads to a visibly wrong result, so that they can notice it themselves. Do not say that it is wrong.`;
  const last = m.tries + 1 >= MAX_TRIES;
  return `- They earlier said something false: "${m.said}". The truth: ${m.truth} You asked about it.
- "fixed": true only if their latest message now shows the correct idea, false otherwise.
- If it is not fixed, "reply" must ${last ? 'now explain it: say kindly that you looked it up, give the correct idea in one or two plain sentences, and ask them to say it back in their own words (up to 70 words are fine)' : 'come at it from another angle: a different concrete situation that shows the problem. Do not give the truth away'}.
- "wrong": null.`;
}

export function answerTeaching(id: string, b: { text?: unknown; durationSec?: unknown; viaVoice?: unknown }): Promise<TeachView> {
  const t = needActive(id);
  const text = str(b.text, MAX_TEXT);
  if (!text) throw new Error('Say or type something first.');
  needAi();
  const seconds = typeof b.durationSec === 'number' && b.durationSec > 0 ? Math.round(Math.min(b.durationSec, 7200)) : undefined;
  const turn = { who: 'candidate' as const, kind: 'answer' as const, text, durationSec: seconds, viaVoice: !!b.viaVoice || undefined };
  return once(id, () => (t.phase === 'final' ? grade(t, turn) : teach(t, turn)));
}

/** Nothing is saved until the AI has replied, so a failed request leaves the user's words in the box. */
async function teach(t: Teaching, turn: Omit<Turn, 'id' | 'ts'>): Promise<TeachView> {
  const m = openMistake(t);
  const r = await callModel(
    LEARNER,
    `${context(t)}\nUSER (latest message): ${turn.text}

TASK: Judge the latest message, then reply as the learner.
- "covered": the OPEN key points that the user has now explained correctly in their own words, here or together with earlier messages: [{"id": "...", "quote": "<their exact words, short>"}]. A keyword alone, a guess, or "yes" to your question does not count. Repeating a hint word for word does not count.
${mistakeRules(m)}
- "reply": what the learner says next. ${SPOKEN} Unless a mistake decides the reply, ask what helps most, in this order: the main idea; the other open points without a follow-up; a concrete example, if they have given none; a "what if" situation. Only when all of those are done, ask an open follow-up in your own words. If they ask you for the answer, say that you are the one learning, and suggest the "I'm stuck" button.
JSON: {"covered": [{"id": "p1", "quote": "..."}], "wrong": null${m ? ', "fixed": false' : ''}, "reply": "..."}`,
    getSettings().model,
    90000,
    { effort: 'low' },
  );
  const reply = str(r.reply, 1200);
  if (!reply) throw new Error('The learner did not answer. Please send it again.');
  t = still(t);
  say(t, turn);

  if (m) {
    if (r.fixed === true) m.state = 'fixed';
    else if (++m.tries >= MAX_TRIES) {
      explained(t, m);
    }
  }
  const pointId = str(r.wrong?.pointId, 10);
  const wrong: TeachMistake | undefined = !m && str(r.wrong?.said, 400) && str(r.wrong?.truth, 600)
    ? { said: str(r.wrong.said, 400), truth: str(r.wrong.truth, 600), pointId: t.points.some((p) => p.id === pointId) ? pointId : undefined, tries: 0, state: 'open' }
    : undefined;
  if (wrong) t.mistakes.push(wrong);
  // A point they are wrong about, or were only just told, is not explained yet.
  const blocked = wrong?.pointId || (m && m.state !== 'fixed' ? m.pointId : undefined);
  for (const c of list(r.covered)) {
    const p = t.points.find((x) => x.id === c?.id && x.status === 'open');
    if (!p || p.id === blocked) continue;
    p.status = p.help ? 'helped' : 'explained';
    p.quote = str(c.quote, 400) || undefined;
  }
  const justExplained = m?.state === 'explained';
  if (!openPoints(t).length && !openMistake(t) && !justExplained) toFinal(t, 'That makes sense to me now, thank you!');
  else learner(t, reply);
  save(t);
  return view(t);
}

/** The mistake was explained to them, so its point can only count as explained with help. */
function explained(t: Teaching, m: TeachMistake) {
  m.state = 'explained';
  const p = t.points.find((x) => x.id === m.pointId);
  if (!p) return;
  p.help = MAX_HELP;
  if (p.status === 'explained') p.status = 'helped';
}

function toFinal(t: Teaching, lead: string) {
  t.phase = 'final';
  learner(t, `${lead} Last thing: pretend I'm the interviewer, and give me the whole answer in about 60 seconds. ${t.question}`, 'question');
}

/** "I'm stuck": help on one open point, a little more each time. The point then counts as explained with help. */
export function hintTeaching(id: string): Promise<TeachView> {
  const t0 = needActive(id);
  if (t0.phase !== 'teach') throw new Error('Hints are only for the teaching part.');
  needAi();
  return once(id, async () => {
    const m = openMistake(t0);
    const p = openPoints(t0).find((x) => x.id === m?.pointId) || openPoints(t0)[0];
    if (!p && !m) throw new Error('Every point is explained already. Reply to the learner, or give your interview answer.');
    // Stuck on something they got wrong that no open point covers: explain it.
    const level = p ? Math.min(MAX_HELP, p.help + 1) : MAX_HELP;
    const how = [
      'Give a small nudge: one guiding question or everyday comparison. Do not name the idea.',
      'Give a clear clue: name the area or the key term, and say why it matters, but let them explain how it works.',
      'Explain the idea fully in two or three plain sentences, then ask them to teach it back in their own words.',
    ][level - 1];
    const r = await callModel(
      'You are a friendly coach helping someone who is explaining a topic and got stuck. Be accurate. Respond with a single JSON object only.',
      `${context(t0)}\n\nTASK: They are stuck. ${p ? `Help with this one point only: "${p.label}"${p.followUp ? `, which answers "${p.followUp}"` : ''}.` : ''}${m ? ` They said something false: "${m.said}". The truth: ${m.truth}` : ''} ${how} It is read aloud: at most 60 words, plain spoken sentences, no lists. JSON: {"text": "..."}`,
      getSettings().model,
      60000,
      { effort: 'low' },
    );
    const text = str(r.text, 1200);
    if (!text) throw new Error('No hint came back. Please try again.');
    const t = still(t0);
    if (p) p.help = level;
    if (m && level === MAX_HELP) explained(t, m);
    say(t, { who: 'coach', kind: 'hint', text, hintLevel: level, source: 'ai' });
    save(t);
    return view(t);
  });
}

/** Go to the closing answer without covering everything. */
export function finalTeaching(id: string): TeachView {
  const t = needActive(id);
  if (busy.has(id)) throw new Error('Still working on the last request.');
  if (t.phase !== 'teach') throw new Error('You are already at the interview answer.');
  if (!t.turns.some((x) => x.who === 'candidate')) throw new Error('Explain something first.');
  toFinal(t, "Okay, let's wrap up.");
  save(t);
  return view(t);
}

// ── Finishing ──────────────────────────────────────────────────────────
/** "Got it" needs every point without help, and no mistake that they did not correct themselves. */
function verdictOf({ points, mistakes }: Teaching): QuizVerdict {
  if (points.every((p) => p.status === 'explained') && mistakes.every((m) => m.state === 'fixed')) return 'right';
  return points.some((p) => p.core && p.status === 'open') ? 'wrong' : 'partly';
}

async function grade(t: Teaching, turn: Omit<Turn, 'id' | 'ts'>): Promise<TeachView> {
  const r = await callModel(
    'You coach a software engineer on short spoken interview answers. Be accurate, specific and honest. Respond with a single JSON object only.',
    `QUESTION: ${t.question}\n\nREFERENCE ANSWER:\n${t.reference.slice(0, 4000)}\n\nKEY POINTS:\n${t.points.filter((p) => !p.followUp).map((p) => `- ${p.label}`).join('\n')}\n\nTHEIR ANSWER${turn.viaVoice ? ' (from speech recognition; ignore likely misheard words and fillers)' : ''}${turn.durationSec ? `, ${turn.durationSec} seconds` : ''}:\n${turn.text}

TASK: Speak to them as "you". "good": the most useful thing this answer did well, quoting a few of their words (one sentence, or empty if there is nothing). "improve": the one change that would help most in an interview: a missing key point, a wrong statement (give the correct fact), the order, or the length for a 60-second answer (one or two sentences). JSON: {"good": "...", "improve": "..."}`,
    getSettings().model,
    90000,
    { effort: 'low' },
  );
  const [good, improve] = [str(r.good, 800), str(r.improve, 1200)];
  if (!good && !improve) throw new Error('No feedback came back. Please send your answer again.');
  t = still(t);
  say(t, turn);
  t.result = { verdict: verdictOf(t), answer: turn.text, seconds: turn.durationSec, good, improve };
  close(t);
  recordTeaching(t.studyId, t.result.verdict, t.id);
  return view(t);
}

function close(t: Teaching) {
  t.endedAt = Date.now();
  if (t.pausedAt) t.pausedMs = (t.pausedMs || 0) + t.endedAt - t.pausedAt;
  delete t.pausedAt;
  delete t.pausedDraft;
  t.phase = 'done';
  t.status = 'completed';
  save(t);
}

/** Stop early: the session is kept, and the review date stays as it was. */
export function stopTeaching(id: string): TeachView {
  const t = need(id);
  if (t.status === 'active') {
    t.stopped = true;
    close(t);
  }
  return view(t);
}

export function pauseTeaching(id: string, draft: unknown): TeachView {
  const t = need(id);
  if (t.status !== 'active') throw new Error('This teaching session is over.');
  if (busy.has(id)) throw new Error('Still working on the last request.');
  t.pausedAt ??= Date.now();
  if (typeof draft === 'string') t.pausedDraft = draft.slice(0, MAX_TEXT);
  save(t);
  return view(t);
}

export function resumeTeaching(id: string): TeachView {
  const t = need(id);
  if (t.pausedAt) t.pausedMs = (t.pausedMs || 0) + Date.now() - t.pausedAt;
  delete t.pausedAt;
  delete t.pausedDraft;
  save(t);
  return view(t);
}

export const getTeaching = (id: string) => view(need(id));
export const teachingSummaries = (): TeachSummary[] =>
  store.all<Teaching>('teachings').sort((a, b) => b.startedAt - a.startedAt).map(({ id, studyId, status, stopped, startedAt }) => ({ id, studyId, status, stopped, startedAt }));
export function deleteTeachingsOf(studyId: string) {
  for (const t of store.all<Teaching>('teachings')) if (t.studyId === studyId) store.remove('teachings', t.id);
}

/** Whisper on this computer. The recording is deleted right after. */
export async function transcribeTeaching(id: string, wav: Buffer): Promise<WhisperResult> {
  need(id);
  if (!Buffer.isBuffer(wav) || wav.length < 44 || wav.subarray(0, 4).toString() !== 'RIFF') throw new Error('Expected a WAV recording');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mockio-teach-'));
  try {
    const file = path.join(dir, `${uid('a')}.wav`);
    fs.writeFileSync(file, wav);
    return await transcribe(file);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
