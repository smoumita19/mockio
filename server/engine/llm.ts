// One entry point for every AI call. Routes to the provider chosen in
// Settings and returns the JSON object the prompt asked for. Callers keep
// their demo fallbacks, so a provider error never breaks an interview.
import type { AiStatus, ProviderId, Settings } from '../../shared/types.js';
import { apiKey, getSettings } from '../settings.js';
import { BadJsonError, callClaude, extractJson, findClaudeBinary } from './claude.js';
import { anthropicCall, describeAnthropicError, ANTHROPIC_DEFAULT_MODEL, ANTHROPIC_MODELS } from './providers/anthropic.js';
import { geminiCall, geminiModels, GEMINI_DEFAULT_MODEL } from './providers/gemini.js';
import { openaiCall, openaiModels } from './providers/openai.js';

export interface CallOpts {
  /** Let the model search the web (only where the provider supports it). */
  web?: boolean;
  /** Reasoning effort, used by the Anthropic API. */
  effort?: 'low' | 'medium' | 'high';
}

const WEB: Record<ProviderId, boolean> = { 'claude-cli': true, anthropic: true, gemini: true, openai: false };

export function modelFor(s: Settings): string | undefined {
  const p = s.provider || 'claude-cli';
  if (p === 'claude-cli') return s.model;
  if (p === 'anthropic') return s.providerModels?.anthropic || ANTHROPIC_DEFAULT_MODEL;
  if (p === 'gemini') return s.providerModels?.gemini || GEMINI_DEFAULT_MODEL;
  return s.providerModels?.openai;
}

export function providerStatus(s = getSettings()): AiStatus {
  const provider = s.provider || 'claude-cli';
  const model = modelFor(s);
  let available = false;
  let binary: string | undefined;
  let missing = '';
  if (provider === 'claude-cli') {
    binary = findClaudeBinary() || undefined;
    available = !!binary;
    missing = 'Claude CLI not found';
  } else if (provider === 'anthropic') {
    available = !!apiKey('anthropic', s) || !!process.env.ANTHROPIC_AUTH_TOKEN;
    missing = 'No Anthropic API key saved';
  } else if (provider === 'gemini') {
    available = !!apiKey('gemini', s);
    missing = 'No Gemini API key saved';
  } else {
    available = !!s.openaiBaseUrl && !!model;
    missing = !s.openaiBaseUrl ? 'No base URL set' : 'No model chosen';
  }
  const active = available && !s.forceDemo ? 'ai' : 'demo';
  const label = provider === 'claude-cli' ? 'your local Claude Code login (plan usage)' : `${model} via ${provider === 'anthropic' ? 'the Anthropic API' : provider === 'gemini' ? 'the Gemini API' : s.openaiBaseUrl}`;
  return {
    available,
    binary,
    forceDemo: s.forceDemo,
    active,
    provider,
    model,
    webSearch: WEB[provider],
    detail: !available
      ? `${missing} — running in demo mode with seeded follow-ups and keyword grading.`
      : s.forceDemo
        ? 'Demo mode forced in Settings.'
        : `Using ${label}.`,
  };
}

/** Web search is used only when the user allows it and the provider can do it. */
export function webSearchAvailable(s = getSettings()): boolean {
  return s.useWebSearch !== false && WEB[s.provider || 'claude-cli'];
}

/**
 * Ask the configured model and parse its JSON reply. An unreadable reply is asked for once more.
 * `cliModel` is the CLI model alias (sonnet/haiku/opus); other providers use their own setting.
 */
export async function callModel(system: string, prompt: string, cliModel: string, timeoutMs = 90000, opts: CallOpts = {}): Promise<any> {
  try {
    return await callOnce(system, prompt, cliModel, timeoutMs, opts);
  } catch (e) {
    if (!(e instanceof BadJsonError)) throw e;
    console.warn('[ai] asking again:', e.message);
    return callOnce(system, prompt, cliModel, timeoutMs, opts);
  }
}

async function callOnce(system: string, prompt: string, cliModel: string, timeoutMs: number, opts: CallOpts): Promise<any> {
  const s = getSettings();
  const provider = s.provider || 'claude-cli';
  const web = !!opts.web && WEB[provider];
  if (provider === 'claude-cli') return callClaude(system, prompt, cliModel, timeoutMs, { web });
  const model = modelFor(s);
  if (!model) throw new Error('No model chosen for this provider');
  let text: string;
  if (provider === 'anthropic') {
    try {
      text = await anthropicCall({ apiKey: apiKey('anthropic', s), model, system, prompt, timeoutMs, web, effort: opts.effort || 'medium' });
    } catch (e) {
      throw new Error(describeAnthropicError(e));
    }
  } else if (provider === 'gemini') {
    const key = apiKey('gemini', s);
    if (!key) throw new Error('No Gemini API key saved');
    text = await geminiCall({ apiKey: key, model, system, prompt, timeoutMs, web });
  } else {
    if (!s.openaiBaseUrl) throw new Error('No base URL set for the OpenAI-compatible provider');
    text = await openaiCall({ baseUrl: s.openaiBaseUrl, apiKey: apiKey('openai', s), model, system, prompt, timeoutMs });
  }
  return extractJson(text);
}

/** Models the user can pick for a provider (live where the provider can list them). */
export async function listModels(provider: ProviderId, s = getSettings()): Promise<{ id: string; label?: string }[]> {
  if (provider === 'claude-cli') return [{ id: 'sonnet' }, { id: 'haiku' }, { id: 'opus' }];
  if (provider === 'anthropic') return ANTHROPIC_MODELS;
  if (provider === 'gemini') {
    const key = apiKey('gemini', s);
    if (!key) throw new Error('Save a Gemini API key first');
    return (await geminiModels(key)).map((id) => ({ id }));
  }
  if (!s.openaiBaseUrl) throw new Error('Set the base URL first');
  return (await openaiModels(s.openaiBaseUrl, apiKey('openai', s))).map((id) => ({ id }));
}
