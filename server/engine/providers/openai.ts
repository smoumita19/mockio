// Any OpenAI-compatible chat endpoint: Groq, OpenRouter, Ollama, LM Studio and others.
// No web search: fresh questions are written from the JD or the model's knowledge.
import { getJson, postJson, ProviderError } from './http.js';

export const OPENAI_PRESETS = [
  { id: 'groq', label: 'Groq (free tier)', baseUrl: 'https://api.groq.com/openai/v1', keyUrl: 'https://console.groq.com/keys' },
  { id: 'openrouter', label: 'OpenRouter (free models)', baseUrl: 'https://openrouter.ai/api/v1', keyUrl: 'https://openrouter.ai/keys' },
  { id: 'ollama', label: 'Ollama (local, no key)', baseUrl: 'http://localhost:11434/v1', keyUrl: 'https://ollama.com/download' },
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
  const data = await getJson(`${base(baseUrl)}/models`, headers(apiKey));
  return (data.data || data.models || []).map((m: any) => String(m.id || m.name)).filter(Boolean).sort();
}
