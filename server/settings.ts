// App settings, stored in the 'settings' collection. API keys live here too
// (data/ is git-ignored) but are stripped from anything sent to the browser
// and from exports.
import type { KeyedProvider, Settings } from '../shared/types.js';
import { store } from './store.js';
import { STARTER_NOTES } from './engine/bank.js';

export function getSettings(): Settings {
  const s = store.get<Settings>('settings', 'main');
  return {
    forceDemo: false,
    model: 'sonnet',
    background: STARTER_NOTES,
    speakQuestions: true,
    profileId: 'general',
    freshQuestions: false,
    useWebSearch: true,
    codeLanguage: 'java',
    provider: 'claude-cli',
    ...(s || {}),
  };
}

const ENV_KEYS: Record<KeyedProvider, string[]> = {
  anthropic: ['ANTHROPIC_API_KEY'],
  gemini: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
  openai: ['OPENAI_COMPAT_API_KEY', 'OPENAI_API_KEY'],
};

/** Saved key, or the matching environment variable. */
export function apiKey(p: KeyedProvider, s = getSettings()): string | undefined {
  const saved = s.apiKeys?.[p]?.trim();
  if (saved) return saved;
  for (const name of ENV_KEYS[p]) if (process.env[name]?.trim()) return process.env[name]!.trim();
  return undefined;
}

const mask = (k: string) => (k.length > 8 ? `…${k.slice(-4)}` : 'saved');

/** Settings as the browser may see them: keys removed, only a masked hint of which are set. */
export function publicSettings(s = getSettings()): Settings {
  const { apiKeys, ...rest } = s;
  const apiKeysSet: Partial<Record<KeyedProvider, string>> = {};
  for (const p of ['anthropic', 'gemini', 'openai'] as KeyedProvider[]) {
    if (apiKeys?.[p]) apiKeysSet[p] = mask(apiKeys[p]!);
    else if (apiKey(p, s)) apiKeysSet[p] = 'from environment';
  }
  return { ...rest, apiKeysSet };
}

/** Merge a settings patch from the browser. `apiKeys: { gemini: '' }` removes a key. */
export function saveSettings(patch: Partial<Settings>): Settings {
  const cur = getSettings();
  const { apiKeys: keyPatch, apiKeysSet: _ignored, ...rest } = patch;
  const apiKeys = { ...(cur.apiKeys || {}) };
  for (const [k, v] of Object.entries(keyPatch || {})) {
    if (typeof v !== 'string') continue;
    if (v.trim()) apiKeys[k as KeyedProvider] = v.trim();
    else delete apiKeys[k as KeyedProvider];
  }
  const next: Settings = { ...cur, ...rest, providerModels: { ...(cur.providerModels || {}), ...(rest.providerModels || {}) }, apiKeys };
  store.put('settings', 'main', next);
  return next;
}
