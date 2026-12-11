import type { AiStatus, AudioMetrics, Loop, ProgressItem, Session, Settings, Story, RoundType, Role, WhisperResult, WhisperStatus } from '../shared/types';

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
  current: { id: string; prompt: string; storyPrompt: boolean; persona?: string; rubric: string[] } | null;
  brief: Brief | null;
  problem: { id: string; title: string; starter: string } | null;
  questions: { id: string; prompt: string; persona?: string }[];
  reason?: string;
}

export interface SessionSummary {
  id: string;
  role: Role;
  round: RoundType;
  format: 'drill' | 'round';
  mode: 'mock' | 'coaching';
  status: 'active' | 'completed';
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

export type ProgressView = ProgressItem & { recheckDue: boolean; freshAvailable: boolean };

export interface PracticeNext {
  item?: ProgressItem;
  action: 'drill' | 'retest' | 'explore';
  role: Role;
  round: RoundType;
  skill?: string;
  reason: string;
}

export const api = {
  status: () => req<{ ai: AiStatus; whisper: WhisperStatus; settings: Settings; dataFile: string }>('GET', '/api/status'),
  saveSettings: (s: Partial<Settings>) => req<{ settings: Settings; ai: AiStatus }>('PUT', '/api/settings', s),
  testAi: () => req<{ ok: boolean; msg: string; ms: number }>('POST', '/api/ai/test'),
  skills: () => req<Record<string, { id: string; label: string; kind: string }>>('GET', '/api/skills'),

  sessions: () => req<SessionSummary[]>('GET', '/api/sessions'),
  session: (id: string) => req<SessionView>('GET', `/api/sessions/${id}`),
  start: (b: { role: Role; round: RoundType; format: 'drill' | 'round'; mode: 'mock' | 'coaching'; jd?: string; interviewDate?: string }) =>
    req<SessionView>('POST', '/api/sessions', b),
  answer: (id: string, b: { text: string; durationSec?: number; viaVoice?: boolean; storyId?: string; audioId?: string; metrics?: AudioMetrics }) =>
    req<SessionView>('POST', `/api/sessions/${id}/answer`, b),
  next: (id: string) => req<SessionView>('POST', `/api/sessions/${id}/next`),
  hint: (id: string) => req<SessionView>('POST', `/api/sessions/${id}/hint`),
  artifacts: (id: string, a: Partial<Session['artifacts']>) => req<{ ok: boolean }>('POST', `/api/sessions/${id}/artifacts`, a),
  end: (id: string) => req<SessionView>('POST', `/api/sessions/${id}/end`),
  regrade: (id: string) => req<SessionView>('POST', `/api/sessions/${id}/regrade`),
  uploadAudio: async (id: string, wav: Blob) => {
    const r = await fetch(`/api/sessions/${id}/audio`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'Upload failed');
    return j as { audioId: string };
  },
  transcribe: (id: string, audioId: string) => req<WhisperResult>('POST', `/api/sessions/${id}/audio/${audioId}/transcribe`),
  deleteSession: (id: string) => req('DELETE', `/api/sessions/${id}`),
  runCode: (b: { sessionId: string; problemId: string; code: string }) =>
    req<NonNullable<Session['artifacts']['lastRun']>>('POST', '/api/code/run', b),

  loops: () => req<Loop[]>('GET', '/api/loops'),
  defaultLoop: (role: Role) => req<RoundType[]>('GET', `/api/loops/default/${role}`),
  createLoop: (b: { role: Role; mode: 'mock' | 'coaching'; jd?: string; interviewDate?: string; rounds: RoundType[] }) =>
    req<Loop>('POST', '/api/loops', b),
  updateLoop: (id: string, b: Partial<Loop>) => req<Loop>('PUT', `/api/loops/${id}`, b),
  deleteLoop: (id: string) => req('DELETE', `/api/loops/${id}`),
  continueLoop: (id: string) => req<SessionView>('POST', `/api/loops/${id}/continue`),

  progress: () => req<ProgressView[]>('GET', '/api/progress'),
  updateProgress: (id: string, b: Partial<ProgressItem>) => req<ProgressItem>('PUT', `/api/progress/${id}`, b),
  deleteProgress: (id: string) => req('DELETE', `/api/progress/${id}`),
  startProgress: (id: string, kind: 'drill' | 'retest') => req<SessionView>('POST', `/api/progress/${id}/start`, { kind }),
  practiceNext: () => req<PracticeNext>('GET', '/api/practice-next'),
  startPracticeNext: () => req<SessionView>('POST', '/api/practice-next/start'),

  stories: () => req<Story[]>('GET', '/api/stories'),
  createStory: (b: Partial<Story>) => req<Story>('POST', '/api/stories', b),
  updateStory: (id: string, b: Partial<Story>) => req<Story>('PUT', `/api/stories/${id}`, b),
  deleteStory: (id: string) => req('DELETE', `/api/stories/${id}`),
  importData: (d: unknown) => req('POST', '/api/import', d),
};

export function go(path: string) {
  window.location.hash = path;
}
