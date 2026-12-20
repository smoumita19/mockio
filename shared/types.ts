// Types shared by the server and the web client.

export type Role = 'fresher' | 'backend' | 'sde2' | 'ai' | 'fde' | 'custom';
export type RoundType =
  | 'recruiter'
  | 'coding'
  | 'technical'
  | 'system_design'
  | 'project'
  | 'behavioral'
  | 'customer';
export type Mode = 'mock' | 'coaching';
export type Format = 'drill' | 'round';
export type SelfStatus = 'needs_work' | 'practicing' | 'ready_for_retest' | 'passed';
export type Source = 'ai' | 'demo';
export type Language = 'java' | 'python' | 'javascript';

export const LANGUAGE_LABELS: Record<Language, string> = {
  java: 'Java',
  python: 'Python',
  javascript: 'JavaScript',
};

export const ROLE_LABELS: Record<Role, string> = {
  fresher: 'Fresher / Entry level',
  backend: 'Senior Java Backend Engineer',
  sde2: 'Software Engineer / SDE II',
  ai: 'AI Engineer',
  fde: 'Forward Deployed Engineer',
  custom: 'My role',
};
export const ROLES = Object.keys(ROLE_LABELS) as Role[];

export type Level = 'fresher' | 'junior' | 'mid' | 'senior';
export const LEVEL_LABELS: Record<Level, string> = {
  fresher: 'Fresher (no full-time experience)',
  junior: 'Junior (up to 2 years)',
  mid: 'Mid-level (3 to 5 years)',
  senior: 'Senior (6 years or more)',
};

/** A role the user describes, or that is suggested from their resume. */
export interface CustomRole {
  title: string;
  level: Level;
  skills: string[];
}

/** Name of a role; a custom role is called by its own title. */
export const roleLabel = (x: { role: Role; customRole?: CustomRole }) => (x.role === 'custom' && x.customRole?.title) || ROLE_LABELS[x.role];

/** Rounds offered for each role, in a sensible order. */
export const ROLE_ROUNDS: Record<Role, RoundType[]> = {
  fresher: ['recruiter', 'coding', 'technical', 'project', 'behavioral'],
  backend: ['recruiter', 'coding', 'technical', 'system_design', 'project', 'behavioral'],
  sde2: ['recruiter', 'coding', 'technical', 'system_design', 'project', 'behavioral'],
  ai: ['recruiter', 'coding', 'technical', 'system_design', 'project', 'behavioral'],
  fde: ['recruiter', 'coding', 'technical', 'customer', 'system_design', 'project', 'behavioral'],
  custom: ['recruiter', 'coding', 'technical', 'system_design', 'project', 'behavioral'],
};

export const ROUND_LABELS: Record<RoundType, string> = {
  recruiter: 'Recruiter / HR',
  coding: 'Coding',
  technical: 'Technical deep dive',
  system_design: 'System design',
  project: 'Project / hiring manager',
  behavioral: 'Behavioral / final',
  customer: 'Customer simulation',
};

/** What an interview is about, when it is not a normal round: the user's resume, a notes folder or Study Hub questions. */
export type PracticeSource =
  | { kind: 'resume' }
  | { kind: 'notes'; folderId: string; folderName: string }
  | { kind: 'study'; questionIds: string[]; label: string };

/** The name of a round or session as shown to the user. */
export const roundLabel = (s: { round: RoundType; source?: PracticeSource }): string =>
  s.source?.kind === 'resume' ? 'Resume interview' : s.source?.kind === 'notes' ? `Interview on ${s.source.folderName}` : s.source?.kind === 'study' ? `Study interview: ${s.source.label}` : ROUND_LABELS[s.round];

export const STATUS_LABELS: Record<SelfStatus, string> = {
  needs_work: 'Needs work',
  practicing: 'Practicing',
  ready_for_retest: 'Ready for retest',
  passed: 'Passed independently',
};

export interface Turn {
  id: string;
  who: 'interviewer' | 'candidate' | 'coach' | 'system';
  persona?: string;
  kind: 'question' | 'followup' | 'answer' | 'hint' | 'coach_note' | 'closing' | 'info';
  text: string;
  questionId?: string;
  ts: number;
  source?: Source;
  durationSec?: number;
  viaVoice?: boolean;
  storyId?: string;
  hintLevel?: number;
  hintKind?: HintKind;
  audio?: TurnAudio;
}

/** Measured in the browser from the raw microphone signal (no model). */
export interface AudioMetrics {
  recordedSec: number;
  speechSec: number; // first to last voiced frame
  leadingSilenceSec: number;
  thinkingSec?: number; // question ready (after it was read aloud) → first speech
  longPauses: number; // silent gaps >= 2s inside the answer
  longestPauseSec: number;
  pitchMedianHz?: number;
  pitchVarSemitones?: number; // std-dev of pitch in semitones
  volumeDropPct?: number; // last 20% of speech vs the rest
  trailingOff: boolean;
}

/** Local Whisper transcription of the recording (verbatim, keeps fillers). */
export interface WhisperResult {
  status: 'pending' | 'done' | 'failed' | 'unavailable';
  text?: string;
  words?: number;
  wpm?: number;
  fillerCount?: number;
  fillersPerMin?: number;
  topFillers?: [string, number][];
  pauses?: number; // gaps >= 2s between words
  longestPauseSec?: number;
  ms?: number;
  error?: string;
}

export interface TurnAudio {
  id: string;
  metrics?: AudioMetrics;
  whisper?: WhisperResult;
}

export interface DeliveryAnswer {
  turnId: string;
  questionId?: string;
  audioId: string;
  durationSec: number;
  wpm?: number;
  thinkingSec?: number;
  fillerCount?: number;
  fillersPerMin?: number;
  topFillers?: [string, number][];
  longPauses: number;
  longestPauseSec: number;
  pitchVarSemitones?: number;
  trailingOff: boolean;
  transcriptSource: 'whisper' | 'browser';
  whisperText?: string;
  submittedText: string;
}

export interface Delivery {
  score?: ScoreDim;
  notes: string[];
  answers: DeliveryAnswer[];
  whisperUsed: boolean;
}

export type HintKind = 'nudge' | 'pattern' | 'strategy' | 'explanation';

export interface HintRecord {
  questionId: string;
  level: number;
  kind: HintKind;
  namedPattern: boolean;
  gaveStrategy: boolean;
  ts: number;
}

export interface RunResult {
  language?: Language;
  ok: boolean;
  compiled: boolean;
  passed: number;
  total: number;
  output: string;
  ts: number;
}

export interface DesignBox {
  id: string;
  x: number;
  y: number;
  label: string;
}
export interface DesignEdge {
  from: string;
  to: string;
  label?: string;
}

export interface Artifacts {
  code?: string;
  language?: Language;
  codeByLang?: Partial<Record<Language, string>>;
  lastRun?: RunResult;
  design?: Record<string, string>; // structured design pad sections
  sketch?: { boxes: DesignBox[]; edges: DesignEdge[] };
  briefNotes?: string;
  notes?: string;
}

export interface PointResult {
  skill: string;
  label: string;
  met: boolean;
  evidence: string;
}

export interface ModelFollowup {
  question: string;
  answer: string;
}

export interface QuestionResult {
  questionId: string;
  prompt: string;
  points: PointResult[];
  /** One sentence on what the candidate did well on this question. */
  wentWell?: string;
  /** A strong answer as the candidate would say it aloud. */
  modelAnswer?: string;
  /** 'ai' = written for this session; 'outline' = the bank's reference outline (demo mode). */
  modelAnswerSource?: 'ai' | 'outline';
  /** Strong answers to each follow-up the interviewer actually asked. */
  followupAnswers?: ModelFollowup[];
}

export interface ScoreDim {
  score: number; // 1-4
  why: string;
}

export interface Improvement {
  skill: string;
  skillLabel: string;
  questionId: string;
  missing: string;
  quote: string;
  drill: string;
  /** Concrete, ordered steps to close the gap. */
  steps?: string[];
  /** Exactly how the missing part could be said. */
  example?: string;
}

export interface Feedback {
  source: Source;
  summary: string;
  signal: 'Strong hire' | 'Lean hire' | 'Lean no hire' | 'No hire';
  technical: ScoreDim;
  reasoning: ScoreDim;
  clarity: ScoreDim;
  perQuestion: QuestionResult[];
  improvements: Improvement[];
  pacing: string[];
  interviewerQuestions?: string;
  helpSummary: string;
  retestOutcome?: {
    itemId: string;
    skill: string;
    passed: boolean;
    independent: boolean;
    reason: string;
  };
  createdProgressIds: string[];
  /** Up to three specific things to do differently next session. */
  nextActions?: string[];
  delivery?: Delivery;
  partial?: { answered: number; total: number };
}

export interface Session {
  id: string;
  role: Role;
  /** The custom role as it was when the session started. */
  customRole?: CustomRole;
  round: RoundType;
  format: Format;
  mode: Mode;
  jd?: string;
  interviewDate?: string;
  loopId?: string;
  loopRoundIndex?: number;
  targetSkill?: string;
  progressItemId?: string;
  isRetest?: boolean;
  source?: PracticeSource;
  /** Immediate retry of one question from an earlier session. */
  retryOf?: { sessionId: string; questionId: string };
  profileId?: string;
  company?: string;
  /** Questions were generated for this session (web search / JD) rather than drawn from the bank. */
  fresh?: boolean;
  plan: string[]; // question ids
  qIndex: number;
  followups: Record<string, number>;
  probesAsked: Record<string, string[]>;
  phase: 'question' | 'closing' | 'wrapup' | 'done';
  reachedClosing?: boolean;
  turns: Turn[];
  hints: HintRecord[];
  coachNotes: number;
  artifacts: Artifacts;
  storyIds: string[];
  status: 'active' | 'completed';
  demo: boolean;
  startedAt: number;
  endedAt?: number;
  durationMin: number;
  feedback?: Feedback;
}

export interface LoopRound {
  round: RoundType;
  status: 'pending' | 'in_progress' | 'done' | 'skipped';
  sessionId?: string;
}

export interface Loop {
  id: string;
  role: Role;
  customRole?: CustomRole;
  mode: Mode;
  profileId?: string;
  company?: string;
  fresh?: boolean;
  focusSkills?: string[];
  jd?: string;
  interviewDate?: string;
  rounds: LoopRound[];
  createdAt: number;
  status: 'active' | 'completed';
}

export interface VerifiedAttempt {
  sessionId: string;
  questionId: string;
  ts: number;
  passed: boolean;
  independent: boolean;
  source: Source;
  evidence: string;
}

export interface ProgressItem {
  id: string;
  role: Role;
  customRole?: CustomRole;
  round: RoundType;
  source?: PracticeSource;
  skill: string;
  skillLabel: string;
  stuck: string;
  originalAnswer: string;
  originalQuestion: string;
  latestAttempt: string;
  latestFeedback: string;
  latestUsedHint: boolean;
  nextDrill: string;
  status: SelfStatus;
  notes: string;
  verified: VerifiedAttempt[];
  usedQuestionIds: string[];
  /** Spaced repetition: Leitner box 0-5 and when the skill is next due for review. */
  srBox?: number;
  dueAt?: number;
  sourceSessionId: string;
  createdAt: number;
  updatedAt: number;
}

/** Competencies interviewers commonly probe with stories. */
export const COMPETENCIES: [string, string][] = [
  ['ownership', 'Ownership'],
  ['decisions', 'Technical decisions'],
  ['conflict', 'Disagreement / conflict'],
  ['feedback', 'Feedback'],
  ['mistakes', 'Mistakes'],
  ['leadership', 'Leadership'],
  ['collaboration', 'Collaboration / stakeholders'],
  ['delivery', 'Delivery / scope'],
  ['reliability', 'Reliability / production'],
  ['auth', 'Auth & integrations'],
  ['applied-ai', 'Applied AI'],
  ['reflection', 'Reflection / learning'],
];

/** An empty story field, or one that still holds its "(Fill in: …)" question. */
export const isUnfilled = (v: string) => !v.trim() || v.trim().startsWith('(Fill in');

export interface Story {
  id: string;
  title: string;
  source: string;
  situation: string;
  responsibility: string;
  decision: string;
  tradeoffs: string;
  outcome: string;
  tags: string[];
  /** The job or project on the resume this was drafted from. */
  resumeEntryId?: string;
  usedIn: { sessionId: string; questionId: string; ts: number }[];
  updatedAt: number;
}

/** Which AI backend the app talks to. */
export type ProviderId = 'claude-cli' | 'anthropic' | 'gemini' | 'openai';
export type KeyedProvider = 'anthropic' | 'gemini' | 'openai';

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  'claude-cli': 'Claude Code CLI (your Claude login)',
  anthropic: 'Anthropic API key',
  gemini: 'Google Gemini API',
  openai: 'Free services (Groq, Cerebras, GitHub…) or local',
};

export const PROVIDER_SHORT: Record<ProviderId, string> = {
  'claude-cli': 'Claude',
  anthropic: 'Claude API',
  gemini: 'Gemini',
  openai: 'OpenAI-compatible',
};

export interface Settings {
  forceDemo: boolean;
  model: string;
  background: string;
  speakQuestions: boolean;
  jd?: string;
  interviewDate?: string;
  role?: Role;
  customRole?: CustomRole;
  profileId?: string;
  company?: string;
  freshQuestions?: boolean;
  useWebSearch?: boolean;
  codeLanguage?: Language;
  provider?: ProviderId;
  /** Model id per provider (the CLI keeps using `model`). */
  providerModels?: Partial<Record<ProviderId, string>>;
  openaiBaseUrl?: string;
  /**
   * Server-only. Never sent to the browser or included in exports.
   * Keys: 'anthropic', 'gemini', 'openai', and 'openai@<host>' (one per OpenAI-compatible service).
   */
  apiKeys?: Record<string, string>;
  /** Browser-safe view of which keys are saved (masked), with the same keys as apiKeys. */
  apiKeysSet?: Record<string, string>;
}

/** Interview style: changes the question mix, interviewer tone and grading bar. */
export interface Profile {
  id: string;
  label: string;
  blurb: string;
  interviewer: string;
  bar: string;
  difficultyBias: -1 | 0 | 1;
  boostSkills: string[];
  boostTags: string[];
  followupDelta: number;
}

/** Where an AI-written question came from. */
export interface GeneratedMeta {
  at: number;
  /** Title of the custom role this was written for. */
  roleTitle?: string;
  by: 'web' | 'jd' | 'ai' | 'custom' | 'resume' | 'notes' | 'study';
  /** The Study Hub question this is asked from. */
  studyId?: string;
  /** Written from the user's own material; never mixed into normal rounds. */
  source?: PracticeSource;
  company?: string;
  profileId?: string;
  basis: string;
  urls: string[];
  validated?: Language[];
}

export interface TrendSession {
  id: string;
  ts: number;
  role: Role;
  round: RoundType;
  technical: number;
  reasoning: number;
  clarity: number;
  delivery?: number;
  wpm?: number;
  fillersPerMin?: number;
  thinkingSec?: number;
  longPauses?: number;
}

export interface TrendSkill {
  skill: string;
  label: string;
  attempts: { ts: number; sessionId: string; met: number; total: number }[];
}

export interface Trends {
  sessions: TrendSession[];
  skills: TrendSkill[];
}

export interface WhisperStatus {
  available: boolean;
  bin?: string;
  model?: string;
  detail: string;
}

export interface AiStatus {
  available: boolean;
  binary?: string;
  forceDemo: boolean;
  active: 'ai' | 'demo';
  detail: string;
  provider: ProviderId;
  model?: string;
  /** Whether this provider can search the web when writing fresh questions. */
  webSearch: boolean;
}

// ── Study notes (from uploaded PDFs) ───────────────────────────────────
export interface NoteFolder {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

/** One term or concept taken from a PDF, written so it can be said aloud in an interview. */
export interface NoteTerm {
  id: string;
  topic: string;
  term: string;
  definition: string;
  example: string;
  /** 'ai' when the PDF had no example and the model added one. */
  exampleSource: 'pdf' | 'ai';
  question: string;
  answer: string;
  /** PDF pages (1-based) the term comes from. */
  pages: number[];
  /** Still below the quality bar after one rewrite; the reader should check it. */
  needsReview?: boolean;
  edited?: boolean;
  quiz?: TermQuiz;
}

/**
 * queued → reading → (needs_ai | writing) → ready.
 * 'paused' can be resumed; 'error' means the PDF itself could not be read.
 */
export type NoteDocStatus = 'queued' | 'reading' | 'writing' | 'ready' | 'needs_ai' | 'paused' | 'error';

/** A place in the notes that an answer is based on. */
export interface NoteSource {
  docId: string;
  fileName: string;
  page?: number;
  /** Set when the source is a written note rather than the PDF text. */
  term?: string;
}

export interface NoteChatMessage {
  id: string;
  who: 'user' | 'ai';
  text: string;
  ts: number;
  sources?: NoteSource[];
  /** Where the answer came from: the folder, general knowledge, both, or neither (small talk). */
  basis?: 'notes' | 'mixed' | 'general' | 'none';
}

/** One conversation per notes folder (same id as the folder). */
export interface NoteChat {
  id: string;
  messages: NoteChatMessage[];
}

export interface NoteDoc {
  id: string;
  folderId: string;
  fileName: string;
  sha256: string;
  status: NoteDocStatus;
  /** Why it is paused, waiting or failed. */
  message?: string;
  pageCount: number;
  pagesRead: number;
  /** Pages whose text came from OCR. */
  ocrPages: number[];
  /** Pages where little or no text could be recognised. */
  unclearPages: number[];
  /** Sections of the text sent to the AI, and which are finished. */
  sectionCount: number;
  sectionsDone: number[];
  terms: NoteTerm[];
  /** Quiz history by term while the notes are being rewritten. */
  quizBefore?: Record<string, TermQuiz>;
  createdAt: number;
  updatedAt: number;
}

/** One job or project from the candidate's resume. */
export interface ResumeEntry {
  id: string;
  kind: 'job' | 'project';
  /** Job title, or the project's name. */
  title: string;
  /** Company or client; empty for a personal project. */
  org: string;
  dates: string;
  skills: string[];
  points: string[];
  /** Values the AI returned that could not be matched to the resume text. Cleared when the user saves. */
  toCheck?: string[];
}

export interface Resume {
  id: 'main';
  fileName: string;
  /** Interviews only use a resume the user has checked. */
  confirmed: boolean;
  headline: string;
  summary: string;
  skills: string[];
  entries: ResumeEntry[];
  education: string[];
  updatedAt: number;
}

/** Quiz history of one term. Only terms missed at least once are scheduled for review. */
export interface TermQuiz {
  askedAt: number;
  /** Spaced-repetition box and next review, set after a miss and removed after the last box is passed. */
  box?: number;
  dueAt?: number;
}

export type QuizVerdict = 'right' | 'partly' | 'wrong';

export interface QuizResult {
  verdict: QuizVerdict;
  /** Chosen option, for multiple choice. */
  choice?: number;
  text?: string;
  skipped?: boolean;
  /** What was good or missing in a written answer. */
  feedback?: string;
}

export interface QuizQuestion {
  id: string;
  docId: string;
  termId: string;
  term: string;
  fileName: string;
  pages: number[];
  type: 'choice' | 'short';
  prompt: string;
  options?: string[];
  result?: QuizResult;
  /** The next three are sent to the browser only once the question is answered. */
  correct?: number;
  answer?: string;
  explanation?: string;
}

export interface Quiz {
  id: string;
  folderId: string;
  /** Set when the quiz covers one PDF only. */
  docId?: string;
  review?: boolean;
  questions: QuizQuestion[];
  createdAt: number;
  finishedAt?: number;
}

export interface QuizOverview {
  /** Terms that can be asked about, duplicates across PDFs counted once. */
  terms: number;
  due: number;
  /** Terms waiting for a later review, and when the next one is due. */
  scheduled: number;
  nextDueAt?: number;
  current: Quiz | null;
  history: { id: string; at: number; right: number; partly: number; answered: number }[];
}

// ── Study Hub ──────────────────────────────────────────────────────────
export type StudyLevel = 'junior' | 'mid' | 'senior';
export type StudyType = 'concept' | 'comparison' | 'scenario';

/**
 * Where the content stands. 'checked': written by AI and checked against the listed sources.
 * 'unchecked': imported, and nobody has checked it. The user's own check is in StudyProgress.
 */
export type StudyVerification = 'checked' | 'unchecked';

export interface StudyQuestion {
  id: string;
  technology: string;
  topic: string;
  subtopic: string;
  type: StudyType;
  difficulty: 1 | 2 | 3;
  levels: StudyLevel[];
  question: string;
  /** Short enough to say aloud. The long fields below use the Markdown subset in shared/markdown.ts. */
  answer: string;
  simple?: string;
  internals?: string;
  example?: string;
  code?: string;
  pros: string[];
  cons: string[];
  alternatives?: string;
  mistakes: string[];
  followUps: { question: string; answer: string }[];
  /** Words a good answer contains; used to grade interviews without AI, and by search. */
  keywords: string[];
  sources: { title: string; url: string }[];
  verification: StudyVerification;
  /** Date (YYYY-MM-DD) the content was last checked against its sources. */
  checkedOn?: string;
  origin: 'built-in' | 'import' | 'mock';
  /** For origin 'mock': the interview question this was saved from. */
  fromSession?: { sessionId: string; questionId: string };
}

/** Study Hub group for questions saved from mock interview reviews. */
export const MOCK_TECHNOLOGY = 'Mock interview questions';

/** 'mastered' is never chosen by the user: it is earned by passing reviews. */
export type StudyConfidence = 'not_started' | 'learning' | 'needs_revision' | 'confident' | 'mastered';

export const CONFIDENCE_LABELS: Record<StudyConfidence, string> = {
  not_started: 'Not started',
  learning: 'Learning',
  needs_revision: 'Needs revision',
  confident: 'Confident',
  mastered: 'Mastered',
};

/** Passed reviews needed for 'mastered'. */
export const MASTERY_PASSES = 3;
/** What the user can choose; "mastered" has to be earned. */
export const CONFIDENCE_CHOICES: StudyConfidence[] = ['not_started', 'learning', 'needs_revision', 'confident'];
export const DIFFICULTY_LABELS: Record<StudyQuestion['difficulty'], string> = { 1: 'Easy', 2: 'Medium', 3: 'Hard' };
export const STUDY_LEVEL_LABELS: Record<StudyLevel, string> = { junior: 'Junior', mid: 'Mid-level', senior: 'Senior' };
export const STUDY_TYPE_LABELS: Record<StudyType, string> = { concept: 'Concept', comparison: 'Comparison', scenario: 'Scenario' };

export interface StudyAttempt {
  ts: number;
  result: QuizVerdict;
  /** 'recall' is the user's own rating after answering from memory. */
  via: 'recall' | 'interview';
  sessionId?: string;
  /** False when it did not move the schedule: extra practice, or an interview graded without AI. */
  counted: boolean;
}

/** What the user has done with one question (same id as the question). Reading it records nothing. */
export interface StudyProgress {
  id: string;
  confidence: StudyConfidence;
  bookmarked?: boolean;
  /** When the user marked the content as checked by themselves. */
  verifiedAt?: number;
  attempts: StudyAttempt[];
  /** Counted passes since the last miss. */
  passes: number;
  box?: number;
  dueAt?: number;
  lastStudiedAt?: number;
}

export interface StudyImportResult {
  added: number;
  duplicates: { row: number; question: string; sameAs: string; exact: boolean }[];
  invalid: { row: number; question: string; errors: string[] }[];
}
