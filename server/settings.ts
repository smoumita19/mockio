// App settings, stored in the 'settings' collection. API keys live here too
// (data/ is git-ignored) but are stripped from anything sent to the browser
// and from exports.
import type { KeyedProvider, Settings } from '../shared/types.js';
import { store } from './store.js';
import { cleanCustomRole } from './engine/roles.js';

export function getSettings(): Settings {
  const s = store.get<Settings>('settings', 'main');
  return {
    forceDemo: false,
    model: 'sonnet',
    background: '',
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

/** Storage slot for an OpenAI-compatible service's key, so each service keeps its own. */
export function openaiSlot(baseUrl?: string): string | undefined {
  if (!baseUrl) return undefined;
  try {
    return `openai@${new URL(baseUrl).host}`;
  } catch {
    return undefined;
  }
}

/** Saved key, or the matching environment variable. */
export function apiKey(p: KeyedProvider, s = getSettings()): string | undefined {
  const slot = p === 'openai' ? openaiSlot(s.openaiBaseUrl) : undefined;
  const saved = ((slot && s.apiKeys?.[slot]) || s.apiKeys?.[p])?.trim();
  if (saved) return saved;
  for (const name of ENV_KEYS[p]) if (process.env[name]?.trim()) return process.env[name]!.trim();
  return undefined;
}

const mask = (k: string) => (k.length > 8 ? `…${k.slice(-4)}` : 'saved');

/** Settings as the browser may see them: keys removed, only a masked hint of which are set. */
export function publicSettings(s = getSettings()): Settings {
  const { apiKeys, ...rest } = s;
  const apiKeysSet: Record<string, string> = {};
  for (const [slot, k] of Object.entries(apiKeys || {})) if (k) apiKeysSet[slot] = mask(k);
  for (const p of ['anthropic', 'gemini', 'openai'] as KeyedProvider[]) {
    const k = apiKey(p, s);
    if (k) apiKeysSet[p] = Object.values(apiKeys || {}).includes(k) ? mask(k) : 'from environment';
  }
  return { ...rest, apiKeysSet };
}

/** Merge a settings patch from the browser. `apiKeys: { gemini: '' }` removes a key. */
export function saveSettings(patch: Partial<Settings>): Settings {
  const cur = getSettings();
  const { apiKeys: keyPatch, apiKeysSet: _ignored, ...rest } = patch;
  const apiKeys: Record<string, string> = { ...(cur.apiKeys || {}) };
  for (const [k, v] of Object.entries(keyPatch || {})) {
    if (typeof v !== 'string') continue;
    // An OpenAI-compatible key belongs to the service it was entered for.
    const slots = k === 'openai' ? [openaiSlot(rest.openaiBaseUrl ?? cur.openaiBaseUrl) || 'openai'] : [k];
    if (k === 'openai' && !v.trim()) slots.push('openai');
    for (const slot of slots) {
      if (v.trim()) apiKeys[slot] = v.trim();
      else delete apiKeys[slot];
    }
  }
  if ('customRole' in rest) rest.customRole = cleanCustomRole(rest.customRole);
  const next: Settings = { ...cur, ...rest, providerModels: { ...(cur.providerModels || {}), ...(rest.providerModels || {}) }, apiKeys };
  store.put('settings', 'main', next);
  return next;
}
