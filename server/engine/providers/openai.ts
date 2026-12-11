// Any OpenAI-compatible chat endpoint: Groq, OpenRouter, Ollama, LM Studio and others.
// No web search: fresh questions are written from the JD or the model's knowledge.
import { getJson, postJson, ProviderError } from './http.js';

export interface Preset {
  id: string;
  label: string;
  baseUrl: string;
  keyUrl: string;
  /** What "free" means here, shown under the preset. */
  free: string;
  note?: string;
  /** Where to list models when the service has no GET {baseUrl}/models. */
  modelsUrl?: string;
  local?: boolean;
}

// Free tiers change often; each note says what kind of free it is, and the
// provider's console has the current limits.
export const OPENAI_PRESETS: Preset[] = [
  { id: 'groq', label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', keyUrl: 'https://console.groq.com/keys', free: 'Free tier, no card. Very fast; daily request and token caps.' },
  { id: 'cerebras', label: 'Cerebras', baseUrl: 'https://api.cerebras.ai/v1', keyUrl: 'https://cloud.cerebras.ai', free: 'Free tier. Very fast; per-minute and daily caps.' },
  { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', keyUrl: 'https://openrouter.ai/keys', free: 'Free models (names end in ":free"): about 50 requests a day, 20 a minute.' },
  { id: 'github', label: 'GitHub Models', baseUrl: 'https://models.github.ai/inference', keyUrl: 'https://github.com/settings/personal-access-tokens/new', free: 'Free with a GitHub account. Rate-limited per model.', note: 'Use a fine-grained personal access token with the "Models: read" permission. Model ids look like "openai/gpt-4.1-mini".', modelsUrl: 'https://models.github.ai/catalog/models' },
  { id: 'mistral', label: 'Mistral', baseUrl: 'https://api.mistral.ai/v1', keyUrl: 'https://console.mistral.ai/api-keys', free: 'Free "Experiment" plan, no card (phone verification). Low rate limits.', note: 'Mistral says Experiment-plan requests may be used to train its models.' },
  { id: 'huggingface', label: 'Hugging Face', baseUrl: 'https://router.huggingface.co/v1', keyUrl: 'https://huggingface.co/settings/tokens', free: 'Small free monthly credit across many hosted models.', note: 'Create a token with the "Make calls to Inference Providers" permission.' },
  { id: 'nvidia', label: 'NVIDIA', baseUrl: 'https://integrate.api.nvidia.com/v1', keyUrl: 'https://build.nvidia.com', free: 'Free credits on sign-up (they run out).' },
  { id: 'ollama', label: 'Ollama (local)', baseUrl: 'http://localhost:11434/v1', keyUrl: 'https://ollama.com/download', free: 'Free and private, runs on your computer. Slow without a GPU.', local: true },
  { id: 'lmstudio', label: 'LM Studio (local)', baseUrl: 'http://localhost:1234/v1', keyUrl: 'https://lmstudio.ai', free: 'Free and private, runs on your computer. Slow without a GPU.', local: true },
];

const headers = (apiKey?: string) => (apiKey ? { Authorization: `Bearer ${apiKey}` } : ({} as Record<string, string>));
const base = (u: string) => u.trim().replace(/\/+$/, '');

export async function openaiCall(o: { baseUrl: string; apiKey?: string; model: string; system: string; prompt: string; timeoutMs: number }): Promise<string> {
  const data = await postJson(
    `${base(o.baseUrl)}/chat/completions`,
    headers(o.apiKey),
    {
      model: o.model,
      messages: [
        { role: 'system', content: o.system },
        { role: 'user', content: o.prompt },
      ],
      temperature: 0.4,
    },
    o.timeoutMs,
  );
  const text = String(data?.choices?.[0]?.message?.content || '').trim();
  if (!text) throw new ProviderError(`Empty answer from ${o.model} (${data?.choices?.[0]?.finish_reason || 'unknown reason'})`);
  return text;
}

export async function openaiModels(baseUrl: string, apiKey?: string): Promise<string[]> {
  const preset = OPENAI_PRESETS.find((p) => base(p.baseUrl) === base(baseUrl));
  const data = await getJson(preset?.modelsUrl || `${base(baseUrl)}/models`, headers(apiKey));
  const list: any[] = Array.isArray(data) ? data : data.data || data.models || [];
  return [...new Set(list.map((m: any) => String(m.id || m.name)).filter(Boolean))].sort();
}
