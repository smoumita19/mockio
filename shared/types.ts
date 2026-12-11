// Types shared by the server and the web client.

export type Role = 'backend' | 'sde2' | 'fde';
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

export const ROLE_LABELS: Record<Role, string> = {
  backend: 'Senior Java Backend Engineer',
  sde2: 'Software Engineer / SDE II',
  fde: 'Forward Deployed Engineer',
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

export interface QuestionResult {
  questionId: string;
  prompt: string;
  points: PointResult[];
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
  delivery?: Delivery;
  partial?: { answered: number; total: number };
}

export interface Session {
  id: string;
  role: Role;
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
  mode: Mode;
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
  round: RoundType;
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
  sourceSessionId: string;
  createdAt: number;
  updatedAt: number;
}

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
  usedIn: { sessionId: string; questionId: string; ts: number }[];
  updatedAt: number;
}

export interface Settings {
  forceDemo: boolean;
  model: string;
  background: string;
  speakQuestions: boolean;
  jd?: string;
  interviewDate?: string;
  role?: Role;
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
}
