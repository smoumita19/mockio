import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import type { Loop, ProgressItem, Role, RoundType, Session, Settings, Story } from '../shared/types.js';
import { store, uid } from './store.js';
import {
  aiStatus, endSession, getSettings, nextQuestion, requestHint, startSession, submitAnswer, updateArtifacts,
  saveAudio, audioPath, transcribeAudio, regradeSession,
} from './engine/interview.js';
import { whisperStatus } from './whisper.js';
import { callClaude } from './engine/claude.js';
import { defaultLoop, getQuestion, briefFor, rubricFor } from './engine/bank.js';
import { practiceNext, roundForSkill, hasFreshQuestion, recheckDue } from './engine/progress.js';
import { runJava } from './javaRunner.js';
import { SKILLS } from './content/skills.js';
import { CODING_MAP } from './content/coding.js';
import { seedStories } from './content/stories.js';

const app = express();
app.use(express.json({ limit: '5mb' }));

const wrap = (fn: (req: express.Request, res: express.Response) => any) => async (req: express.Request, res: express.Response) => {
  try {
    const out = await fn(req, res);
    if (!res.headersSent) res.json(out);
  } catch (e: any) {
    res.status(400).json({ error: e.message || String(e) });
  }
};

seedStories();

// ── Meta ───────────────────────────────────────────────────────────────
app.get('/api/status', wrap(() => ({ ai: aiStatus(), whisper: whisperStatus(true), settings: getSettings(), dataFile: store.file })));
app.get('/api/skills', wrap(() => SKILLS));

app.put('/api/settings', wrap((req) => {
  const next: Settings = { ...getSettings(), ...req.body };
  store.put('settings', 'main', next);
  return { settings: next, ai: aiStatus() };
}));

app.post('/api/ai/test', wrap(async () => {
  const t = Date.now();
  const r = await callClaude('Respond with a single JSON object only.', 'Reply with {"ok": true, "msg": "<five word greeting>"}', getSettings().model, 60000);
  return { ok: !!r.ok, msg: r.msg, ms: Date.now() - t };
}));

// ── Sessions ───────────────────────────────────────────────────────────
function decorate(s: Session) {
  const q = s.phase === 'question' ? getQuestion(s.plan[s.qIndex]) : undefined;
  const planQs = s.plan.map((id) => getQuestion(id)!);
  const brief = planQs.map((x) => briefFor(x)).find(Boolean);
  const problemId = planQs.find((x) => x.problemId)?.problemId;
  return {
    session: s,
    current: q ? { id: q.id, prompt: q.prompt, storyPrompt: !!q.storyPrompt, persona: q.persona, rubric: rubricFor(q).map((p) => p.label) } : null,
    brief: brief || null,
    problem: problemId ? { id: problemId, title: CODING_MAP[problemId].title, starter: CODING_MAP[problemId].starter } : null,
    questions: planQs.map((x) => ({ id: x.id, prompt: x.prompt, persona: x.persona })),
  };
}

app.get('/api/sessions', wrap(() =>
  store
    .all<Session>('sessions')
    .sort((a, b) => b.startedAt - a.startedAt)
    .map((s) => ({
      id: s.id, role: s.role, round: s.round, format: s.format, mode: s.mode, status: s.status, demo: s.demo, startedAt: s.startedAt,
      endedAt: s.endedAt, isRetest: s.isRetest, loopId: s.loopId, signal: s.feedback?.signal, targetSkill: s.targetSkill,
      scores: s.feedback ? [s.feedback.technical.score, s.feedback.reasoning.score, s.feedback.clarity.score] : null,
      hints: s.hints.length, improvements: s.feedback?.improvements.map((i) => i.skill) || [],
      firstQuestion: getQuestion(s.plan[0])?.prompt.slice(0, 110),
    })),
));

app.post('/api/sessions', wrap((req) => {
  const b = req.body;
  if (!['backend', 'sde2', 'fde'].includes(b.role)) throw new Error('Pick a role');
  const s = startSession({ role: b.role, round: b.round, format: b.format || 'round', mode: b.mode || 'mock', jd: b.jd, interviewDate: b.interviewDate });
  return decorate(s);
}));

app.get('/api/sessions/:id', wrap((req) => {
  const s = store.get<Session>('sessions', req.params.id as string);
  if (!s) throw new Error('Session not found');
  return decorate(s);
}));
app.post('/api/sessions/:id/answer', wrap(async (req) => decorate(await submitAnswer(req.params.id as string, req.body))));
app.post('/api/sessions/:id/next', wrap((req) => decorate(nextQuestion(req.params.id as string))));
app.post('/api/sessions/:id/hint', wrap(async (req) => decorate(await requestHint(req.params.id as string))));
app.post('/api/sessions/:id/artifacts', wrap((req) => ({ ok: true, artifacts: updateArtifacts(req.params.id as string, req.body).artifacts })));
app.post('/api/sessions/:id/end', wrap(async (req) => decorate(await endSession(req.params.id as string))));
app.post('/api/sessions/:id/regrade', wrap(async (req) => decorate(await regradeSession(req.params.id as string))));

// ── Recordings ─────────────────────────────────────────────────────────
app.post('/api/sessions/:id/audio', express.raw({ type: 'audio/wav', limit: '60mb' }), wrap((req) => ({ audioId: saveAudio(req.params.id as string, req.body as Buffer) })));
app.post('/api/sessions/:id/audio/:audioId/transcribe', wrap(async (req) => transcribeAudio(req.params.id as string, req.params.audioId as string)));
app.get('/api/audio/:sessionId/:audioId', (req, res) => {
  try {
    const p = audioPath(req.params.sessionId, req.params.audioId);
    if (!fs.existsSync(p)) return res.status(404).end();
    res.type('audio/wav').sendFile(p);
  } catch {
    res.status(400).end();
  }
});
app.delete('/api/sessions/:id', wrap((req) => {
  store.remove('sessions', req.params.id as string);
  return { ok: true };
}));

app.post('/api/code/run', wrap(async (req) => {
  const { sessionId, problemId, code } = req.body;
  const result = await runJava(problemId, code);
  if (sessionId) updateArtifacts(sessionId, { code, lastRun: result });
  return result;
}));

// ── Loops ──────────────────────────────────────────────────────────────
app.get('/api/loops', wrap(() => store.all<Loop>('loops').sort((a, b) => b.createdAt - a.createdAt)));
app.get('/api/loops/default/:role', wrap((req) => defaultLoop(req.params.role as Role)));
app.post('/api/loops', wrap((req) => {
  const b = req.body;
  const rounds: RoundType[] = b.rounds?.length ? b.rounds : defaultLoop(b.role);
  const loop: Loop = {
    id: uid('l'), role: b.role, mode: b.mode || 'mock', jd: b.jd, interviewDate: b.interviewDate,
    rounds: rounds.map((r) => ({ round: r, status: 'pending' })), createdAt: Date.now(), status: 'active',
  };
  return store.put('loops', loop.id, loop);
}));
app.put('/api/loops/:id', wrap((req) => {
  const loop = store.get<Loop>('loops', req.params.id as string);
  if (!loop) throw new Error('Loop not found');
  if (req.body.rounds) loop.rounds = req.body.rounds;
  if (req.body.mode) loop.mode = req.body.mode;
  loop.status = loop.rounds.every((r) => r.status === 'done' || r.status === 'skipped') ? 'completed' : 'active';
  return store.put('loops', loop.id, loop);
}));
app.delete('/api/loops/:id', wrap((req) => {
  store.remove('loops', req.params.id as string);
  return { ok: true };
}));
/** Resume a loop: returns the in-progress session, or starts the next pending round. */
app.post('/api/loops/:id/continue', wrap((req) => {
  const loop = store.get<Loop>('loops', req.params.id as string);
  if (!loop) throw new Error('Loop not found');
  const idx = loop.rounds.findIndex((r) => r.status === 'in_progress' || r.status === 'pending');
  if (idx < 0) throw new Error('Loop already complete');
  const r = loop.rounds[idx];
  if (r.status === 'in_progress' && r.sessionId) {
    const s = store.get<Session>('sessions', r.sessionId);
    if (s && s.status === 'active') return decorate(s);
  }
  const s = startSession({ role: loop.role, round: r.round, format: 'round', mode: loop.mode, jd: loop.jd, interviewDate: loop.interviewDate, loopId: loop.id, loopRoundIndex: idx });
  return decorate(s);
}));

// ── Progress ───────────────────────────────────────────────────────────
app.get('/api/progress', wrap(() => {
  const settings = getSettings();
  return store
    .all<ProgressItem>('progress')
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((p) => ({ ...p, recheckDue: recheckDue(p, settings), freshAvailable: hasFreshQuestion(p) }));
}));
app.put('/api/progress/:id', wrap((req) => {
  const p = store.get<ProgressItem>('progress', req.params.id as string);
  if (!p) throw new Error('Not found');
  const { status, notes, nextDrill } = req.body;
  if (status) p.status = status;
  if (typeof notes === 'string') p.notes = notes;
  if (typeof nextDrill === 'string') p.nextDrill = nextDrill;
  p.updatedAt = Date.now();
  return store.put('progress', p.id, p);
}));
app.delete('/api/progress/:id', wrap((req) => {
  store.remove('progress', req.params.id as string);
  return { ok: true };
}));
app.post('/api/progress/:id/start', wrap((req) => {
  const p = store.get<ProgressItem>('progress', req.params.id as string);
  if (!p) throw new Error('Not found');
  const retest = req.body.kind === 'retest';
  const settings = getSettings();
  const s = startSession({
    role: p.role,
    round: roundForSkill(p.role, p.skill, p.round, p.usedQuestionIds),
    format: 'drill',
    mode: retest ? 'mock' : 'coaching',
    jd: settings.jd,
    interviewDate: settings.interviewDate,
    targetSkill: p.skill,
    progressItemId: p.id,
    isRetest: retest,
  });
  return decorate(s);
}));
app.get('/api/practice-next', wrap(() => practiceNext(getSettings())));
app.post('/api/practice-next/start', wrap(() => {
  const settings = getSettings();
  const pn = practiceNext(settings);
  const s = startSession({
    role: pn.role,
    round: pn.round,
    format: 'drill',
    mode: pn.action === 'retest' ? 'mock' : 'coaching',
    jd: settings.jd,
    interviewDate: settings.interviewDate,
    targetSkill: pn.skill,
    progressItemId: pn.item?.id,
    isRetest: pn.action === 'retest',
  });
  return { ...decorate(s), reason: pn.reason };
}));

// ── Stories ────────────────────────────────────────────────────────────
app.get('/api/stories', wrap(() => store.all<Story>('stories').sort((a, b) => b.updatedAt - a.updatedAt)));
app.post('/api/stories', wrap((req) => {
  const st: Story = {
    id: uid('st'), title: 'New story', source: '', situation: '', responsibility: '', decision: '', tradeoffs: '', outcome: '', tags: [], usedIn: [],
    ...req.body, updatedAt: Date.now(),
  };
  return store.put('stories', st.id, st);
}));
app.put('/api/stories/:id', wrap((req) => {
  const st = store.get<Story>('stories', req.params.id as string);
  if (!st) throw new Error('Not found');
  const next = { ...st, ...req.body, id: st.id, usedIn: st.usedIn, updatedAt: Date.now() };
  return store.put('stories', st.id, next);
}));
app.delete('/api/stories/:id', wrap((req) => {
  store.remove('stories', req.params.id as string);
  return { ok: true };
}));

// ── Backup ─────────────────────────────────────────────────────────────
app.get('/api/export', (_req, res) => {
  res.setHeader('Content-Disposition', `attachment; filename="interview-prep-backup-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json(store.exportAll());
});
app.post('/api/import', wrap((req) => {
  const d = req.body;
  if (!d || typeof d !== 'object' || !('sessions' in d)) throw new Error('Not an Interview Prep backup file');
  store.importAll(d);
  return { ok: true };
}));

// ── Static / dev ───────────────────────────────────────────────────────
const PORT = Number(process.env.PORT || 5174);
const dev = process.argv.includes('--dev');

async function main() {
  if (dev) {
    const { createServer } = await import('vite');
    const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const dist = path.resolve(process.cwd(), 'dist');
    if (!fs.existsSync(dist)) {
      console.error('No dist/ build found. Run `npm run build` first, or use `npm run dev`.');
      process.exit(1);
    }
    app.use(express.static(dist));
    app.use((req, res, next) => (req.method === 'GET' && !req.path.startsWith('/api') ? res.sendFile(path.join(dist, 'index.html')) : next()));
  }
  app.listen(PORT, '127.0.0.1', () => {
    const ai = aiStatus();
    console.log(`Interview Prep running at http://localhost:${PORT}`);
    console.log(`AI: ${ai.active === 'ai' ? 'Claude CLI (' + ai.binary + ')' : 'DEMO MODE'} — ${ai.detail}`);
    console.log(`Data: ${store.file}`);
  });
}
main();
