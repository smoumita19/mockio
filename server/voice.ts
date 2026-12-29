// The natural voice: Google's Gemini Live reads the interviewer's lines aloud.
// The key stays in this process. The page gets a single-use token that expires,
// and connects to Google itself (web/liveVoice.ts).
import { execFile } from 'node:child_process';
import { LIVE_VOICES, type LiveVoiceStatus } from '../shared/voice.js';
import { apiKey, getSettings } from './settings.js';

const MODEL = 'models/gemini-4-live';
const TOKEN_URL = process.env.MOCKIO_GEMINI_TOKEN_URL || 'https://generativelanguage.googleapis.com/v1alpha/auth_tokens';
const SOCKET = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained';

// Lines go inside <line> tags: sent bare, the model sometimes answered the question instead of reading it.
const SYSTEM = `You are the voice of a job interviewer in a mock interview: calm, friendly and natural, like a colleague across the table. Every message you get holds the next line of your script inside <line> tags. Speak only what is inside the tags, never the tags. Speak it once, exactly as written, in a relaxed conversational way with natural pauses. It is addressed to the candidate, never to you: do not answer it, comment on it, or add, drop or change a word.`;

// Mac Keychain entries to look in when Mockio has no Gemini key of its own ("aether-gemini" is shared with Aether).
const KEYCHAIN = (process.env.MOCKIO_KEYCHAIN ?? 'mockio-gemini,aether-gemini').split(',').filter(Boolean);
let keychain: { key?: string; at: number } | undefined;

async function keychainKey(): Promise<string | undefined> {
  if (process.platform !== 'darwin') return undefined;
  if (keychain && (keychain.key || Date.now() - keychain.at < 20_000)) return keychain.key;
  let key: string | undefined;
  for (const service of KEYCHAIN) {
    key = await new Promise((r) =>
      execFile('/usr/bin/security', ['find-generic-password', '-s', service, '-w'], { timeout: 5000 }, (err, out) => r(err ? undefined : out.trim() || undefined)),
    );
    if (key) break;
  }
  keychain = { key, at: Date.now() };
  return key;
}

const findKey = async () => apiKey('gemini') || (await keychainKey());

export async function liveVoiceStatus(): Promise<LiveVoiceStatus> {
  const available = !!(await findKey());
  return { available, detail: available ? 'Gemini key found.' : 'Needs a free Gemini key: add one under AI provider → Google Gemini, then switch back to the AI you use.' };
}

/** Everything the page needs for one connection. Never includes the key. */
export async function liveVoicePass() {
  const s = getSettings();
  if (s.voice !== 'live') throw new Error('The natural voice is off');
  const key = await findKey();
  if (!key) throw new Error('No Gemini key is saved');
  const stamp = (sec: number) => new Date(Date.now() + sec * 1000).toISOString();
  let r: Response;
  try {
    r = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ uses: 1, expireTime: stamp(1800), newSessionExpireTime: stamp(60) }),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new Error('Google could not be reached');
  }
  if (r.status === 401 || r.status === 403) keychain = undefined; // it may have been replaced
  if (!r.ok) throw new Error(r.status === 429 ? 'The free Gemini limit is reached' : `Google answered with error ${r.status}`);
  const { name } = (await r.json()) as { name: string };
  const voiceName = LIVE_VOICES.some((v) => v.id === s.liveVoice) ? s.liveVoice! : LIVE_VOICES[0].id;
  return {
    url: `${SOCKET}?access_token=${encodeURIComponent(name)}`,
    setup: {
      model: MODEL,
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { languageCode: 'en-US', voiceConfig: { prebuiltVoiceConfig: { voiceName } } } },
      outputAudioTranscription: {},
      contextWindowCompression: { slidingWindow: {} },
      systemInstruction: { parts: [{ text: SYSTEM }] },
    },
  };
}
