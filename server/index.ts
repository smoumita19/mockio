import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { activeMs, ROLES } from '../shared/types.js';
import type { Language, Loop, ProgressItem, Role, RoundType, Session, Settings, Story } from '../shared/types.js';
import { cleanSource } from './engine/sources.js';
import { draftStories } from './engine/stories.js';
import { store, uid } from './store.js';
import {
  aiStatus, endSession, getSettings, nextQuestion, pauseSession, requestHint, resumeSession, startSession, submitAnswer, updateArtifacts,
  saveAudio, audioPath, transcribeAudio, regradeSession,
} from './engine/interview.js';
import { whisperStatus } from './whisper.js';
import { liveVoicePass, liveVoiceStatus } from './voice.js';
import { callModel, listModels, webSearchAvailable } from './engine/llm.js';
import { OPENAI_PRESETS } from './engine/providers/openai.js';
import { publicSettings, saveSettings } from './settings.js';
import { defaultLoop, getQuestion, briefFor, rubricFor } from './engine/bank.js';
import { practiceNext, roundForSkill, canPractice, hasFreshQuestion, recheckDue, ensureSchedule, isDue, reviewQueue } from './engine/progress.js';
import { runCode, runtimes } from './codeRunner.js';
import { SKILLS } from './content/skills.js';
import { getProblem, languagesFor, starterFor } from './content/coding.js';
import { PROFILES } from './content/profiles.js';
import { GENERATABLE, generateQuestions, deleteGenerated, suggestLoop, demoLoopSuggestion } from './engine/generate.js';
import { trends } from './engine/trends.js';
import type { Question } from './content/questions.js';
import { seedStories } from './content/stories.js';
import {
  addPdf, deleteDoc, deleteFolder, deleteTerm, docsIn, editTerm, getDoc, getFolder, listFolders, pauseDoc, pdfPath, recoverInterrupted, resumeDoc, rewriteDoc, saveFolder,
} from './engine/notes.js';
import { candidateBackground, deleteResume, extractResume, getResume, readResume, saveResume, suggestRole } from './engine/resume.js';
import { askNotes, clearChat, getChat } from './engine/notesChat.js';
import { answerQuiz, finishQuiz, getQuiz, quizOverview, startQuiz } from './engine/quiz.js';
import { createStudyQuestion, deleteStudyQuestion, editStudyQuestion, getStudyQuestion, importStudy, rateStudy, saveFromSession, savedFromSession, setStarterPack, studyOverview, updateStudy } from './engine/study.js';
import { allCardProgress, allExtras, drawAhead, drawDiagram, dropCards, forgetExtras, pictureStatus, rateCard, stopDrawingAhead, writeCards } from './engine/studyExtras.js';
import { answerTeaching, deleteTeachingsOf, finalTeaching, getTeaching, hintTeaching, pauseTeaching, resumeTeaching, startTeaching, stopTeaching, teachingSummaries, transcribeTeaching } from './engine/teach.js';
import { previewSheets, readSheets, saveSheets } from './engine/sheets.js';
import { folderWorkbook } from './excel.js';
import { chatPdf, folderPdf } from './notesPdf.js';

const app = express();
app.use('/api/import', express.json({ limit: '100mb' })); // backups include all notes
app.use('/api/study/import', express.json({ limit: '20mb' }));
app.use('/api/study/sheets', express.json({ limit: '45mb' })); // a 30 MB spreadsheet, sent as base64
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
recoverInterrupted();

// ── Meta ───────────────────────────────────────────────────────────────
app.get('/api/status', wrap(async () => ({ ai: aiStatus(), whisper: whisperStatus(true), liveVoice: await liveVoiceStatus(), settings: publicSettings(), dataFile: store.file, runtimes: await runtimes() })));
app.post('/api/voice/pass', wrap(() => liveVoicePass()));
app.get('/api/skills', wrap(() => SKILLS));
app.get('/api/profiles', wrap(() => PROFILES));

const LANGS: Language[] = ['java', 'python', 'javascript'];
/** Options shared by every way of starting a session. */
function startExtras(b: any) {
  const settings = getSettings();
  return {
    profileId: typeof b.profileId === 'string' ? b.profileId : settings.profileId,
    company: typeof b.company === 'string' ? b.company.slice(0, 80) : settings.company,
    fresh: typeof b.fresh === 'boolean' ? b.fresh : !!settings.freshQuestions,
    language: LANGS.includes(b.language) ? (b.language as Language) : settings.codeLanguage,
  };
}

app.put('/api/settings', wrap((req) => {
  const PROVIDERS = ['claude-cli', 'anthropic', 'gemini', 'openai'];
  if (req.body.provider !== undefined && !PROVIDERS.includes(req.body.provider)) throw new Error('Unknown AI provider');
  saveSettings(req.body);
  return { settings: publicSettings(), ai: aiStatus() };
}));

app.post('/api/ai/test', wrap(async () => {
  const t = Date.now();
  const r = await callModel('Respond with a single JSON object only.', 'Reply with {"ok": true, "msg": "<five word greeting>"}', getSettings().model, 60000, { effort: 'low' });
  const st = aiStatus();
  return { ok: !!r.ok, msg: r.msg, ms: Date.now() - t, provider: st.provider, model: st.model };
}));
app.get('/api/ai/models', wrap(async (req) => {
  const provider = String(req.query.provider || getSettings().provider || 'claude-cli') as any;
  return listModels(provider);
}));
app.get('/api/ai/presets', wrap(() => OPENAI_PRESETS));

// ── Sessions ───────────────────────────────────────────────────────────
function decorate(s: Session) {
  const q = s.phase === 'question' ? getQuestion(s.plan[s.qIndex]) : undefined;
  const planQs = s.plan.map((id) => getQuestion(id)).filter((x): x is Question => !!x);
  const brief = planQs.map((x) => briefFor(x)).find(Boolean);
  const problemId = planQs.find((x) => x.problemId)?.problemId;
  const problem = problemId ? getProblem(problemId) : undefined;
  const languages = problem ? languagesFor(problem) : [];
  return {
    session: s,
    current: q ? { id: q.id, prompt: q.prompt, storyPrompt: !!q.storyPrompt, persona: q.persona, rubric: rubricFor(q).map((p) => p.label), generated: q.generated } : null,
    brief: brief || null,
    problem: problem
      ? { id: problem.id, title: problem.title, starter: problem.starter, languages, starters: Object.fromEntries(languages.map((l) => [l, starterFor(problem, l)])) }
      : null,
    questions: planQs.map((x) => ({ id: x.id, prompt: x.prompt, persona: x.persona, skills: x.skills.map((r) => (typeof r === 'string' ? r : r[0])), generated: x.generated })),
  };
}

app.get('/api/sessions', wrap(() =>
  store
    .all<Session>('sessions')
    .sort((a, b) => b.startedAt - a.startedAt)
    .map((s) => ({
      id: s.id, role: s.role, customRole: s.customRole, round: s.round, format: s.format, mode: s.mode, status: s.status, demo: s.demo, startedAt: s.startedAt,
      endedAt: s.endedAt, isRetest: s.isRetest, loopId: s.loopId, signal: s.feedback?.signal, targetSkill: s.targetSkill,
      scores: s.feedback ? [s.feedback.technical.score, s.feedback.reasoning.score, s.feedback.clarity.score] : null,
      hints: s.hints.length, improvements: s.feedback?.improvements.map((i) => i.skill) || [],
      durationMin: s.durationMin, stale: s.status === 'active' && activeMs(s, Date.now()) > Math.max(60, s.durationMin * 2) * 60000,
      source: s.source, firstQuestion: getQuestion(s.plan[0])?.prompt.slice(0, 110),
    })),
));

app.post('/api/sessions', wrap(async (req) => {
  const b = req.body;
  if (!ROLES.includes(b.role)) throw new Error('Pick a role');
  const s = await startSession({ role: b.role, round: b.round, source: cleanSource(b.source), format: b.format === 'drill' ? 'drill' : 'round', mode: b.mode || 'mock', jd: b.jd, interviewDate: b.interviewDate, ...startExtras(b) });
  return decorate(s);
}));

app.get('/api/sessions/:id', wrap((req) => {
  const s = store.get<Session>('sessions', req.params.id as string);
  if (!s) throw new Error('Session not found');
  return decorate(s);
}));
app.post('/api/sessions/:id/answer', wrap(async (req) => decorate(await submitAnswer(req.params.id as string, req.body))));
app.post('/api/sessions/:id/next', wrap(async (req) => decorate(await nextQuestion(req.params.id as string))));
app.post('/api/sessions/:id/hint', wrap(async (req) => decorate(await requestHint(req.params.id as string))));
app.post('/api/sessions/:id/pause', wrap((req) => decorate(pauseSession(req.params.id as string, req.body?.draft))));
app.post('/api/sessions/:id/resume', wrap((req) => decorate(resumeSession(req.params.id as string))));
app.post('/api/sessions/:id/artifacts', wrap((req) => ({ ok: true, artifacts: updateArtifacts(req.params.id as string, req.body).artifacts })));
app.post('/api/sessions/:id/end', wrap(async (req) => decorate(await endSession(req.params.id as string))));
/** Retry one question from a completed session right away, mock rules, same style. */
app.post('/api/sessions/:id/retry', wrap(async (req) => {
  const orig = store.get<Session>('sessions', req.params.id as string);
  if (!orig) throw new Error('Session not found');
  const questionId = String(req.body.questionId || '');
  if (!orig.plan.includes(questionId) || !getQuestion(questionId)) throw new Error('That question is not part of this session');
  const s = await startSession({
    role: orig.role, customRole: orig.customRole, round: orig.round, format: 'drill', mode: 'mock', jd: orig.jd, interviewDate: orig.interviewDate,
    ...startExtras({ profileId: orig.profileId || 'general', company: orig.company || '', fresh: false, language: orig.artifacts.language }),
    plan: [questionId],
    source: orig.source,
    retryOf: { sessionId: orig.id, questionId },
  });
  return decorate(s);
}));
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
app.get('/api/sessions/:id/saved', wrap((req) => savedFromSession(req.params.id as string)));
app.post('/api/sessions/:id/save-to-study', wrap((req) => saveFromSession(req.params.id as string, Array.isArray(req.body?.questionIds) ? req.body.questionIds : undefined)));
app.delete('/api/sessions/:id', wrap((req) => {
  const id = req.params.id as string;
  const s = store.get<Session>('sessions', id);
  store.remove('sessions', id);
  // Free the loop round this session held, so the loop can start it again.
  const loop = s?.loopId ? store.get<Loop>('loops', s.loopId) : undefined;
  const round = loop && s?.loopRoundIndex !== undefined ? loop.rounds[s.loopRoundIndex] : undefined;
  if (loop && round && round.sessionId === id) {
    round.status = 'pending';
    delete round.sessionId;
    loop.status = 'active';
    store.put('loops', loop.id, loop);
  }
  return { ok: true };
}));

app.post('/api/code/run', wrap(async (req) => {
  const { sessionId, problemId, code } = req.body;
  const language: Language = LANGS.includes(req.body.language) ? req.body.language : 'java';
  const result = await runCode(problemId, language, String(code ?? ''));
  if (sessionId) {
    const s = store.get<Session>('sessions', sessionId);
    updateArtifacts(sessionId, { code, language, codeByLang: { ...(s?.artifacts.codeByLang || {}), [language]: code }, lastRun: result });
  }
  return result;
}));

// ── AI-generated questions ─────────────────────────────────────────────
app.get('/api/questions/generated', wrap(() =>
  store
    .all<Question>('questions')
    .filter((q) => !q.retired && !q.generated?.source)
    .sort((a, b) => (b.generated?.at || 0) - (a.generated?.at || 0))
    .map((q) => ({ id: q.id, round: q.round, roles: q.roles, prompt: q.prompt, difficulty: q.difficulty, skills: q.skills.map((r) => (typeof r === 'string' ? r : r[0])), generated: q.generated })),
));
app.post('/api/questions/generate', wrap(async (req) => {
  const b = req.body;
  const settings = getSettings();
  if (aiStatus().active !== 'ai') throw new Error('Generating questions needs an AI provider (demo mode is on).');
  if (!ROLES.includes(b.role)) throw new Error('Pick a role');
  if (b.role === 'custom' && !settings.customRole) throw new Error('Describe your role on the Practice page first');
  if (!GENERATABLE.includes(b.round)) throw new Error('This round cannot be generated');
  const qs = await generateQuestions({
    role: b.role,
    round: b.round,
    count: Number(b.count) || 3,
    model: settings.model,
    web: (typeof b.web === 'boolean' ? b.web : true) && webSearchAvailable(settings),
    jd: b.jd || undefined,
    company: b.company || undefined,
    profileId: b.profileId,
    background: candidateBackground(),
    customRole: b.role === 'custom' ? settings.customRole : undefined,
  });
  return { created: qs.length, ids: qs.map((q) => q.id) };
}));
app.delete('/api/questions/generated/:id', wrap((req) => {
  deleteGenerated(req.params.id as string);
  return { ok: true };
}));

app.post('/api/jd/suggest-loop', wrap(async (req) => {
  const { role, jd } = req.body;
  if (!ROLES.includes(role)) throw new Error('Pick a role');
  const ref = { role, customRole: getSettings().customRole };
  if (!jd || String(jd).trim().length < 40) throw new Error('Paste a job description first');
  if (aiStatus().active !== 'ai') return demoLoopSuggestion(ref, jd);
  try {
    return await suggestLoop(ref, String(jd), getSettings().model);
  } catch (e: any) {
    console.warn('[jd] falling back to rules:', e.message);
    return demoLoopSuggestion(ref, jd);
  }
}));

app.get('/api/trends', wrap(() => trends()));

// ── Loops ──────────────────────────────────────────────────────────────
app.get('/api/loops', wrap(() => store.all<Loop>('loops').sort((a, b) => b.createdAt - a.createdAt)));
app.get('/api/loops/default/:role', wrap((req) => defaultLoop({ role: req.params.role as Role, customRole: getSettings().customRole })));
app.post('/api/loops', wrap((req) => {
  const b = req.body;
  if (!ROLES.includes(b.role)) throw new Error('Pick a role');
  const customRole = b.role === 'custom' ? getSettings().customRole : undefined;
  if (b.role === 'custom' && !customRole) throw new Error('Describe your role first');
  const rounds: RoundType[] = b.rounds?.length ? b.rounds : defaultLoop({ role: b.role, customRole });
  const loop: Loop = {
    id: uid('l'), role: b.role, customRole, mode: b.mode || 'mock', jd: b.jd, interviewDate: b.interviewDate,
    profileId: b.profileId, company: b.company, fresh: !!b.fresh, focusSkills: Array.isArray(b.focusSkills) ? b.focusSkills.filter((x: string) => SKILLS[x]) : undefined,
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
app.post('/api/loops/:id/continue', wrap(async (req) => {
  const loop = store.get<Loop>('loops', req.params.id as string);
  if (!loop) throw new Error('Loop not found');
  const idx = loop.rounds.findIndex((r) => r.status === 'in_progress' || r.status === 'pending');
  if (idx < 0) throw new Error('Loop already complete');
  const r = loop.rounds[idx];
  if (r.status === 'in_progress' && r.sessionId) {
    const s = store.get<Session>('sessions', r.sessionId);
    if (s && s.status === 'active') return decorate(s);
  }
  const s = await startSession({
    role: loop.role, customRole: loop.customRole, round: r.round, format: 'round', mode: loop.mode, jd: loop.jd, interviewDate: loop.interviewDate, loopId: loop.id, loopRoundIndex: idx,
    ...startExtras({ profileId: loop.profileId, company: loop.company, fresh: loop.fresh }),
  });
  return decorate(s);
}));

// ── Progress ───────────────────────────────────────────────────────────
app.get('/api/progress', wrap(() => {
  const settings = getSettings();
  return store
    .all<ProgressItem>('progress')
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((p) => ensureSchedule(p, settings))
    .map((p) => ({ ...p, recheckDue: recheckDue(p, settings), due: isDue(p, settings), freshAvailable: canPractice(p) && (hasFreshQuestion(p) || aiStatus().active === 'ai') }));
}));
app.get('/api/review-queue', wrap(() => reviewQueue(getSettings())));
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
app.post('/api/progress/:id/start', wrap(async (req) => {
  const p = store.get<ProgressItem>('progress', req.params.id as string);
  if (!p) throw new Error('Not found');
  const retest = req.body.kind === 'retest';
  const settings = getSettings();
  const s = await startSession({
    ...startExtras({ fresh: false }),
    role: p.role,
    customRole: p.customRole,
    round: roundForSkill(p, p.skill, p.round, p.usedQuestionIds),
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
app.post('/api/practice-next/start', wrap(async () => {
  const settings = getSettings();
  const pn = practiceNext(settings);
  const s = await startSession({
    ...startExtras({ fresh: false }),
    role: pn.role,
    customRole: pn.customRole,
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
app.post('/api/stories/from-resume', wrap(() => draftStories()));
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

// ── Resume ─────────────────────────────────────────────────────────────
app.get('/api/resume', wrap(() => getResume() || null));
app.post('/api/resume/read', express.raw({ type: 'application/pdf', limit: '20mb' }), wrap((req) => readResume(String(req.query.name || ''), req.body as Buffer)));
app.post('/api/resume/extract', wrap((req) => extractResume(req.body?.fileName, req.body?.text)));
app.put('/api/resume', wrap((req) => saveResume(req.body)));
app.post('/api/resume/suggest-role', wrap(() => suggestRole()));
app.delete('/api/resume', wrap(() => {
  deleteResume();
  return { ok: true };
}));

// ── Study notes ────────────────────────────────────────────────────────
const fileSafe = (name: string) => name.replace(/[\\/:*?"<>|]/g, '-');
app.get('/api/notes/folders', wrap(() => listFolders()));
app.post('/api/notes/folders', wrap((req) => saveFolder(req.body?.name)));
app.get('/api/notes/folders/:id', wrap((req) => ({ folder: getFolder(req.params.id as string), docs: docsIn(req.params.id as string) })));
app.put('/api/notes/folders/:id', wrap((req) => saveFolder(req.body?.name, req.params.id as string)));
app.delete('/api/notes/folders/:id', wrap((req) => {
  deleteFolder(req.params.id as string);
  return { ok: true };
}));
app.get('/api/notes/folders/:id/xlsx', wrap(async (req, res) => {
  const f = getFolder(req.params.id as string);
  const file = await folderWorkbook(docsIn(f.id));
  res.attachment(fileSafe(f.name) + '.xlsx');
  res.send(file);
}));
app.get('/api/notes/folders/:id/pdf', wrap((req, res) => {
  const f = getFolder(req.params.id as string);
  const file = folderPdf(f.name, docsIn(f.id));
  res.attachment(fileSafe(f.name) + '.pdf');
  res.send(file);
}));
app.get('/api/notes/folders/:id/chat', wrap((req) => getChat(req.params.id as string)));
app.post('/api/notes/folders/:id/chat', wrap((req) => askNotes(req.params.id as string, req.body?.text)));
app.delete('/api/notes/folders/:id/chat', wrap((req) => clearChat(req.params.id as string)));
app.get('/api/notes/folders/:id/chat/pdf', wrap((req, res) => {
  const f = getFolder(req.params.id as string);
  const file = chatPdf(f.name, getChat(f.id).messages);
  res.attachment(fileSafe(f.name) + ' - chat.pdf');
  res.send(file);
}));
app.get('/api/notes/folders/:id/quiz', wrap((req) => quizOverview(req.params.id as string)));
app.post('/api/notes/folders/:id/quiz', wrap((req) => startQuiz(req.params.id as string, req.body || {})));
app.get('/api/quizzes/:id', wrap((req) => getQuiz(req.params.id as string)));
app.post('/api/quizzes/:id/questions/:qid/answer', wrap((req) => answerQuiz(req.params.id as string, req.params.qid as string, req.body || {})));
app.post('/api/quizzes/:id/finish', wrap((req) => finishQuiz(req.params.id as string)));
app.post('/api/notes/folders/:id/pdfs', express.raw({ type: 'application/pdf', limit: '100mb' }), wrap((req) =>
  addPdf(req.params.id as string, String(req.query.name || ''), req.body as Buffer)));
app.get('/api/notes/pdfs/:id/file', wrap((req, res) => {
  const d = getDoc(req.params.id as string);
  if (!fs.existsSync(pdfPath(d.id))) throw new Error('The PDF file is missing');
  res.type('application/pdf');
  res.send(fs.readFileSync(pdfPath(d.id)));
}));
app.post('/api/notes/pdfs/:id/resume', wrap((req) => resumeDoc(req.params.id as string)));
app.post('/api/notes/pdfs/:id/rewrite', wrap((req) => rewriteDoc(req.params.id as string)));
app.post('/api/notes/pdfs/:id/pause', wrap((req) => pauseDoc(req.params.id as string)));
app.delete('/api/notes/pdfs/:id', wrap((req) => {
  deleteDoc(req.params.id as string);
  return { ok: true };
}));
app.put('/api/notes/pdfs/:id/terms/:termId', wrap((req) => editTerm(req.params.id as string, req.params.termId as string, req.body)));
app.delete('/api/notes/pdfs/:id/terms/:termId', wrap((req) => {
  deleteTerm(req.params.id as string, req.params.termId as string);
  return { ok: true };
}));

// ── Study Hub ──────────────────────────────────────────────────────────
app.get('/api/study', wrap(() => ({ ...studyOverview(), extras: allExtras(), cards: allCardProgress(), teachings: teachingSummaries() })));
app.post('/api/study/import', wrap((req) => importStudy(req.body || {})));
app.put('/api/study/starter-pack', wrap((req) => setStarterPack(req.body?.show)));
app.post('/api/study/sheets/read', wrap((req) => readSheets(req.body || {})));
app.post('/api/study/sheets/preview', wrap((req) => previewSheets(req.body || {})));
app.post('/api/study/sheets/save', wrap((req) => saveSheets(req.body || {})));
app.post('/api/study/questions', wrap((req) => createStudyQuestion(req.body)));
app.put('/api/study/questions/:id/content', wrap((req) => editStudyQuestion(req.params.id as string, req.body)));
app.put('/api/study/questions/:id', wrap((req) => updateStudy(req.params.id as string, req.body || {})));
app.post('/api/study/questions/:id/attempt', wrap((req) => rateStudy(req.params.id as string, req.body?.result)));
app.delete('/api/study/questions/:id', wrap((req) => {
  const q = getStudyQuestion(req.params.id as string);
  deleteStudyQuestion(req.params.id as string);
  forgetExtras(req.params.id as string, q);
  deleteTeachingsOf(req.params.id as string);
  return { ok: true };
}));
app.post('/api/study/questions/:id/diagram', wrap((req) => drawDiagram(req.params.id as string, req.body || {})));
app.delete('/api/study/questions/:id/cards', wrap((req) => dropCards(req.params.id as string)));
app.post('/api/study/pictures', wrap((req) => drawAhead(req.body || {})));
app.get('/api/study/pictures', wrap((req) => pictureStatus(req.query.since)));
app.delete('/api/study/pictures', wrap(() => stopDrawingAhead()));
app.post('/api/study/cards/write', wrap((req) => writeCards(req.body || {})));
app.post('/api/study/cards/:id/review', wrap((req) => rateCard(req.params.id, req.body?.rating)));

// ── Teach it ───────────────────────────────────────────────────────────
app.post('/api/study/questions/:id/teach', wrap((req) => startTeaching(req.params.id as string)));
app.get('/api/teach/:id', wrap((req) => getTeaching(req.params.id as string)));
app.post('/api/teach/:id/answer', wrap((req) => answerTeaching(req.params.id as string, req.body || {})));
app.post('/api/teach/:id/hint', wrap((req) => hintTeaching(req.params.id as string)));
app.post('/api/teach/:id/final', wrap((req) => finalTeaching(req.params.id as string)));
app.post('/api/teach/:id/stop', wrap((req) => stopTeaching(req.params.id as string)));
app.post('/api/teach/:id/pause', wrap((req) => pauseTeaching(req.params.id as string, req.body?.draft)));
app.post('/api/teach/:id/resume', wrap((req) => resumeTeaching(req.params.id as string)));
app.post('/api/teach/:id/transcribe', express.raw({ type: 'audio/wav', limit: '60mb' }), wrap((req) => transcribeTeaching(req.params.id as string, req.body as Buffer)));

// ── Backup ─────────────────────────────────────────────────────────────
app.get('/api/export', (_req, res) => {
  res.setHeader('Content-Disposition', `attachment; filename="mockio-backup-${new Date().toLocaleDateString('en-CA')}.json"`);
  // API keys never leave the machine in a backup.
  const data = store.exportAll();
  if (data.settings?.main) delete (data.settings.main as Settings).apiKeys;
  res.json(data);
});
app.post('/api/import', wrap((req) => {
  const d = req.body;
  if (!d || typeof d !== 'object' || !('sessions' in d)) throw new Error('Not a Mockio backup file');
  const keys = getSettings().apiKeys; // keep this machine's keys across an import
  store.importAll(d);
  recoverInterrupted();
  if (keys) store.put('settings', 'main', { ...getSettings(), apiKeys: keys });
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
    console.log(`Mockio running at http://localhost:${PORT}`);
    console.log(`AI: ${ai.active === 'ai' ? 'Claude CLI (' + ai.binary + ')' : 'DEMO MODE'} — ${ai.detail}`);
    console.log(`Data: ${store.file}`);
  });
}
main();
