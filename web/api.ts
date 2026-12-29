import type { LiveVoiceStatus } from '../shared/voice';
import type {
  PracticeSource, TeachSummary, TeachView, CardRating, StudyAttempt, StudyCardProgress, StudyExtras, StudyConfidence, StudyImportResult, StudyImportPreview, StudyImportSaved, StudyWorkbook, SheetPlan, StudyProgress, StudyQuestion, CustomRole, AiStatus, AudioMetrics, GeneratedMeta, Language, ProviderId, Loop, Profile, ProgressItem, Session, Settings, Story, RoundType, Role, Trends, NoteChat, NoteDoc, NoteFolder, NoteTerm, Quiz, QuizOverview, Resume, WhisperResult, WhisperStatus,
} from '../shared/types';

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Request failed (${r.status})`);
  return data as T;
}

export interface Brief {
  id: string;
  title: string;
  text: string;
  personas: { eng: string; sponsor: string };
  notes: string[];
}

export interface SessionView {
  session: Session;
  current: { id: string; prompt: string; storyPrompt: boolean; persona?: string; rubric: string[]; generated?: GeneratedMeta } | null;
  brief: Brief | null;
  problem: { id: string; title: string; starter: string; languages: Language[]; starters: Partial<Record<Language, string>> } | null;
  questions: { id: string; prompt: string; persona?: string; generated?: GeneratedMeta }[];
  reason?: string;
}

export interface SessionSummary {
  id: string;
  role: Role;
  customRole?: CustomRole;
  round: RoundType;
  source?: PracticeSource;
  format: 'drill' | 'round';
  mode: 'mock' | 'coaching';
  status: 'active' | 'completed';
  /** Active, and well past its time budget: probably left behind. */
  stale?: boolean;
  durationMin?: number;
  demo: boolean;
  startedAt: number;
  endedAt?: number;
  isRetest?: boolean;
  loopId?: string;
  signal?: string;
  targetSkill?: string;
  scores: number[] | null;
  hints: number;
  improvements: string[];
  firstQuestion?: string;
}

export type ProgressView = ProgressItem & { recheckDue: boolean; due: boolean; freshAvailable: boolean };

export interface GeneratedQuestion {
  id: string;
  round: RoundType;
  roles: Role[];
  prompt: string;
  difficulty: number;
  skills: string[];
  generated?: GeneratedMeta;
}

export interface ReviewQueue {
  dueNow: number;
  next?: { at: number; skillLabel: string };
  items: { id: string; skillLabel: string; dueAt: number; box: number }[];
}

export interface LoopSuggestion {
  rounds: RoundType[];
  focusSkills: string[];
  profileId: string;
  company: string;
  summary: string;
  source: 'ai' | 'demo';
}

export interface Preset {
  id: string;
  label: string;
  baseUrl: string;
  keyUrl: string;
  free: string;
  note?: string;
  local?: boolean;
}

export interface StartExtras {
  profileId?: string;
  company?: string;
  fresh?: boolean;
  language?: Language;
}

export interface PracticeNext {
  item?: ProgressItem;
  action: 'drill' | 'retest' | 'explore';
  role: Role;
  customRole?: CustomRole;
  round: RoundType;
  source?: PracticeSource;
  skill?: string;
  reason: string;
}

export type NoteFolderSummary = NoteFolder & { docs: number; terms: number; due: number; busy: boolean };

/** A resume's text with contact details removed, before anything is sent to the AI. */
export interface ResumeText {
  fileName: string;
  text: string;
  removed: string[];
  scanned: boolean;
  unclear: boolean;
}

export type StartSource = { kind: 'resume' } | { kind: 'notes'; folderId: string } | { kind: 'study'; questionIds: string[]; label: string };

export const api = {
  status: () => req<{ ai: AiStatus; whisper: WhisperStatus; liveVoice: LiveVoiceStatus; settings: Settings; dataFile: string; runtimes: Record<Language, boolean> }>('GET', '/api/status'),
  profiles: () => req<Profile[]>('GET', '/api/profiles'),
  saveSettings: (s: Partial<Settings>) => req<{ settings: Settings; ai: AiStatus }>('PUT', '/api/settings', s),
  testAi: () => req<{ ok: boolean; msg: string; ms: number; provider: ProviderId; model?: string }>('POST', '/api/ai/test'),
  models: (provider: ProviderId) => req<{ id: string; label?: string }[]>('GET', `/api/ai/models?provider=${provider}`),
  presets: () => req<Preset[]>('GET', '/api/ai/presets'),
  voicePass: () => req<{ url: string; setup: unknown }>('POST', '/api/voice/pass'),
  skills: () => req<Record<string, { id: string; label: string; kind: string }>>('GET', '/api/skills'),

  sessions: () => req<SessionSummary[]>('GET', '/api/sessions'),
  session: (id: string) => req<SessionView>('GET', `/api/sessions/${id}`),
  start: (b: { role: Role; round: RoundType; format: 'drill' | 'round'; mode: 'mock' | 'coaching'; jd?: string; interviewDate?: string; source?: StartSource } & StartExtras) =>
    req<SessionView>('POST', '/api/sessions', b),
  answer: (id: string, b: { text: string; durationSec?: number; viaVoice?: boolean; storyId?: string; audioId?: string; metrics?: AudioMetrics }) =>
    req<SessionView>('POST', `/api/sessions/${id}/answer`, b),
  next: (id: string) => req<SessionView>('POST', `/api/sessions/${id}/next`),
  hint: (id: string) => req<SessionView>('POST', `/api/sessions/${id}/hint`),
  pauseSession: (id: string, draft: string) => req<SessionView>('POST', `/api/sessions/${id}/pause`, { draft }),
  resumeSession: (id: string) => req<SessionView>('POST', `/api/sessions/${id}/resume`),
  artifacts: (id: string, a: Partial<Session['artifacts']>) => req<{ ok: boolean }>('POST', `/api/sessions/${id}/artifacts`, a),
  end: (id: string) => req<SessionView>('POST', `/api/sessions/${id}/end`),
  retry: (id: string, questionId: string) => req<SessionView>('POST', `/api/sessions/${id}/retry`, { questionId }),
  regrade: (id: string) => req<SessionView>('POST', `/api/sessions/${id}/regrade`),
  uploadAudio: async (id: string, wav: Blob) => {
    const r = await fetch(`/api/sessions/${id}/audio`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'Upload failed');
    return j as { audioId: string };
  },
  transcribe: (id: string, audioId: string) => req<WhisperResult>('POST', `/api/sessions/${id}/audio/${audioId}/transcribe`),
  savedFromSession: (id: string) => req<Record<string, string>>('GET', `/api/sessions/${id}/saved`),
  saveToStudy: (id: string, questionIds?: string[]) => req<{ added: number; skipped: number; saved: Record<string, string> }>('POST', `/api/sessions/${id}/save-to-study`, { questionIds }),
  deleteSession: (id: string) => req('DELETE', `/api/sessions/${id}`),
  runCode: (b: { sessionId: string; problemId: string; code: string; language: Language }) =>
    req<NonNullable<Session['artifacts']['lastRun']>>('POST', '/api/code/run', b),

  loops: () => req<Loop[]>('GET', '/api/loops'),
  defaultLoop: (role: Role) => req<RoundType[]>('GET', `/api/loops/default/${role}`),
  createLoop: (b: { role: Role; mode: 'mock' | 'coaching'; jd?: string; interviewDate?: string; rounds: RoundType[]; focusSkills?: string[] } & StartExtras) =>
    req<Loop>('POST', '/api/loops', b),
  updateLoop: (id: string, b: Partial<Loop>) => req<Loop>('PUT', `/api/loops/${id}`, b),
  deleteLoop: (id: string) => req('DELETE', `/api/loops/${id}`),
  continueLoop: (id: string) => req<SessionView>('POST', `/api/loops/${id}/continue`),

  progress: () => req<ProgressView[]>('GET', '/api/progress'),
  updateProgress: (id: string, b: Partial<ProgressItem>) => req<ProgressItem>('PUT', `/api/progress/${id}`, b),
  deleteProgress: (id: string) => req('DELETE', `/api/progress/${id}`),
  startProgress: (id: string, kind: 'drill' | 'retest') => req<SessionView>('POST', `/api/progress/${id}/start`, { kind }),
  practiceNext: () => req<PracticeNext>('GET', '/api/practice-next'),
  reviewQueue: () => req<ReviewQueue>('GET', '/api/review-queue'),
  trends: () => req<Trends>('GET', '/api/trends'),
  generated: () => req<GeneratedQuestion[]>('GET', '/api/questions/generated'),
  generate: (b: { role: Role; round: RoundType; count: number; company?: string; jd?: string; profileId?: string; web?: boolean }) =>
    req<{ created: number; ids: string[] }>('POST', '/api/questions/generate', b),
  retireGenerated: (id: string) => req('DELETE', `/api/questions/generated/${id}`),
  suggestLoop: (role: Role, jd: string) => req<LoopSuggestion>('POST', '/api/jd/suggest-loop', { role, jd }),
  startPracticeNext: () => req<SessionView>('POST', '/api/practice-next/start'),

  stories: () => req<Story[]>('GET', '/api/stories'),
  draftStories: () => req<{ added: number; stories: Story[] }>('POST', '/api/stories/from-resume'),
  createStory: (b: Partial<Story>) => req<Story>('POST', '/api/stories', b),
  updateStory: (id: string, b: Partial<Story>) => req<Story>('PUT', `/api/stories/${id}`, b),
  deleteStory: (id: string) => req('DELETE', `/api/stories/${id}`),

  resume: () => req<Resume | null>('GET', '/api/resume'),
  readResume: async (file: File) => {
    if (file.size > 20 * 1024 * 1024) throw new Error('This file is larger than 20 MB.');
    const r = await fetch(`/api/resume/read?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: file });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `Upload failed (${r.status})`);
    return j as ResumeText;
  },
  extractResume: (fileName: string, text: string) => req<Resume>('POST', '/api/resume/extract', { fileName, text }),
  saveResume: (b: Pick<Resume, 'headline' | 'summary' | 'skills' | 'entries' | 'education'>) => req<Resume>('PUT', '/api/resume', b),
  suggestRole: () => req<CustomRole>('POST', '/api/resume/suggest-role'),
  deleteResume: () => req('DELETE', '/api/resume'),

  noteFolders: () => req<NoteFolderSummary[]>('GET', '/api/notes/folders'),
  createNoteFolder: (name: string) => req<NoteFolder>('POST', '/api/notes/folders', { name }),
  renameNoteFolder: (id: string, name: string) => req<NoteFolder>('PUT', `/api/notes/folders/${id}`, { name }),
  deleteNoteFolder: (id: string) => req('DELETE', `/api/notes/folders/${id}`),
  noteFolder: (id: string) => req<{ folder: NoteFolder; docs: NoteDoc[] }>('GET', `/api/notes/folders/${id}`),
  uploadPdf: async (folderId: string, file: File) => {
    const r = await fetch(`/api/notes/folders/${folderId}/pdfs?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: file });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `Upload failed (${r.status})`);
    return j as NoteDoc;
  },
  resumePdf: (id: string) => req<NoteDoc>('POST', `/api/notes/pdfs/${id}/resume`),
  rewritePdf: (id: string) => req<NoteDoc>('POST', `/api/notes/pdfs/${id}/rewrite`),
  noteChat: (folderId: string) => req<NoteChat>('GET', `/api/notes/folders/${folderId}/chat`),
  askNotes: (folderId: string, text: string) => req<NoteChat>('POST', `/api/notes/folders/${folderId}/chat`, { text }),
  clearNoteChat: (folderId: string) => req<NoteChat>('DELETE', `/api/notes/folders/${folderId}/chat`),
  quizOverview: (folderId: string) => req<QuizOverview>('GET', `/api/notes/folders/${folderId}/quiz`),
  startQuiz: (folderId: string, b: { count?: number; docId?: string; review?: boolean; missedFrom?: string }) => req<Quiz>('POST', `/api/notes/folders/${folderId}/quiz`, b),
  answerQuiz: (quizId: string, questionId: string, b: { choice?: number; text?: string; skip?: boolean }) =>
    req<Quiz>('POST', `/api/quizzes/${quizId}/questions/${questionId}/answer`, b),
  getQuiz: (id: string) => req<Quiz>('GET', `/api/quizzes/${id}`),
  finishQuiz: (quizId: string) => req<Quiz>('POST', `/api/quizzes/${quizId}/finish`),
  pausePdf: (id: string) => req<NoteDoc>('POST', `/api/notes/pdfs/${id}/pause`),
  deletePdf: (id: string) => req('DELETE', `/api/notes/pdfs/${id}`),
  updateTerm: (docId: string, t: NoteTerm) => req<NoteTerm>('PUT', `/api/notes/pdfs/${docId}/terms/${t.id}`, t),
  deleteTerm: (docId: string, termId: string) => req('DELETE', `/api/notes/pdfs/${docId}/terms/${termId}`),
  /** `starterPack`: whether the built-in questions are shown; `hiddenBuiltIn`: how many are hidden when not. */
  study: () => req<{ questions: StudyQuestion[]; progress: Record<string, StudyProgress>; starterPack: boolean; hiddenBuiltIn: number; extras: Record<string, StudyExtras>; cards: Record<string, StudyCardProgress>; teachings: TeachSummary[] }>('GET', '/api/study'),
  /** The AI's diagram of a question; drawn the first time, then kept. `redo` draws a new one, `problem` says why the last could not be shown. */
  drawDiagram: (id: string, b: { redo?: boolean; problem?: string } = {}) => req<StudyExtras>('POST', `/api/study/questions/${id}/diagram`, b),
  /** Draw pictures ahead in the background; `soon` puts them first. */
  drawAhead: (ids: string[], soon = false) => req<{ waiting: number; drawing: number }>('POST', '/api/study/pictures', { ids, soon }),
  /** Background drawing progress, and the pictures finished since `since`. */
  pictureStatus: (since: number) => req<{ waiting: number; drawing: number; done?: StudyExtras[] }>('GET', `/api/study/pictures?since=${since}`),
  stopDrawingAhead: () => req<{ waiting: number; drawing: number }>('DELETE', '/api/study/pictures'),
  /** AI-written flip cards for up to six questions. */
  writeCards: (ids: string[], redo = false) => req<{ extras: StudyExtras[] }>('POST', '/api/study/cards/write', { ids, redo }),
  dropCards: (id: string) => req<StudyExtras>('DELETE', `/api/study/questions/${id}/cards`),
  reviewCard: (id: string, rating: CardRating) => req<StudyCardProgress>('POST', `/api/study/cards/${encodeURIComponent(id)}/review`, { rating }),
  setStarterPack: (show: boolean) => req<{ starterPack: boolean }>('PUT', '/api/study/starter-pack', { show }),
  /** A question the user writes. Choice questions need `choices` and `correct` (0-based). */
  createStudyQuestion: (q: StudyQuestionInput) => req<StudyQuestion>('POST', '/api/study/questions', q),
  /** Change an imported, manual or saved question. Built-in ones cannot be changed. */
  editStudyQuestion: (id: string, q: StudyQuestionInput) => req<StudyQuestion>('PUT', `/api/study/questions/${id}/content`, q),
  /** Read a spreadsheet: an uploaded .xlsx or .csv file (base64), or a Google Sheets link. */
  readSheets: (b: { fileName: string; data: string } | { url: string }) => req<StudyWorkbook>('POST', '/api/study/sheets/read', b),
  previewSheets: (b: { bookId: string; plans: SheetPlan[] }) => req<StudyImportPreview>('POST', '/api/study/sheets/preview', b),
  /** `keys`: the preview rows to write. Only new, changed and close-match rows can be written. */
  saveSheets: (b: { bookId: string; plans: SheetPlan[]; keys: string[] }) => req<StudyImportSaved>('POST', '/api/study/sheets/save', b),
  updateStudy: (id: string, b: { confidence?: StudyConfidence; bookmarked?: boolean; verified?: boolean }) => req<StudyProgress>('PUT', `/api/study/questions/${id}`, b),
  rateStudy: (id: string, result: StudyAttempt['result']) => req<StudyProgress>('POST', `/api/study/questions/${id}/attempt`, { result }),
  /** Teach a question to the AI learner. An unfinished session on it is continued. */
  startTeaching: (questionId: string) => req<TeachView>('POST', `/api/study/questions/${questionId}/teach`),
  teaching: (id: string) => req<TeachView>('GET', `/api/teach/${id}`),
  teach: (id: string, b: { text: string; durationSec?: number; viaVoice?: boolean }) => req<TeachView>('POST', `/api/teach/${id}/answer`, b),
  teachHint: (id: string) => req<TeachView>('POST', `/api/teach/${id}/hint`),
  /** Go to the closing interview answer without covering every point. */
  teachFinal: (id: string) => req<TeachView>('POST', `/api/teach/${id}/final`),
  stopTeaching: (id: string) => req<TeachView>('POST', `/api/teach/${id}/stop`),
  pauseTeaching: (id: string, draft: string) => req<TeachView>('POST', `/api/teach/${id}/pause`, { draft }),
  resumeTeaching: (id: string) => req<TeachView>('POST', `/api/teach/${id}/resume`),
  /** Local Whisper; the recording is deleted afterwards. */
  transcribeTeaching: async (id: string, wav: Blob) => {
    const r = await fetch(`/api/teach/${id}/transcribe`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Upload failed');
    return j as WhisperResult;
  },
  deleteStudyQuestion: (id: string) => req('DELETE', `/api/study/questions/${id}`),
  importStudy: (b: { format: 'csv' | 'json'; text: string; dryRun?: boolean; allowSimilar?: boolean }) => req<StudyImportResult>('POST', '/api/study/import', b),
  importData: (d: unknown) => req('POST', '/api/import', d),
};

export interface StudyQuestionInput {
  technology: string;
  topic: string;
  subtopic?: string;
  question: string;
  answer: string;
  simple?: string;
  example?: string;
  /** Mermaid source, a diagram drawn with characters, or an image link. Empty removes it. */
  diagram?: string;
  difficulty?: 1 | 2 | 3;
  type?: StudyQuestion['type'];
  priority?: string;
  keywords?: string[];
  choices?: string[];
  correct?: number;
}

export function go(path: string) {
  window.location.hash = path;
}
