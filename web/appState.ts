// Shared app state. Kept out of main.tsx: if pages import main.tsx, a hot
// update in dev loads it a second time and mounts the app twice.
import { createContext, useContext } from 'react';
import type { LiveVoiceStatus } from '../shared/voice';
import type { AiStatus, Settings, WhisperStatus } from '../shared/types';

interface AppState {
  ai: AiStatus | null;
  whisper: WhisperStatus | null;
  liveVoice: LiveVoiceStatus | null;
  settings: Settings | null;
  refresh: () => Promise<void>;
}
export const AppCtx = createContext<AppState>({ ai: null, whisper: null, liveVoice: null, settings: null, refresh: async () => {} });
export const useApp = () => useContext(AppCtx);
