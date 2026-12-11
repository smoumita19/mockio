// Google Gemini API (has a free tier). Web search uses Google Search grounding.
import { getJson, postJson, ProviderError } from './http.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';
export const GEMINI_DEFAULT_MODEL = 'gemini-2.5-flash';

export async function geminiCall(o: { apiKey: string; model: string; system: string; prompt: string; timeoutMs: number; web: boolean }): Promise<string> {
  const model = o.model.replace(/^models\//, '');
  const data = await postJson(
    `${BASE}/models/${encodeURIComponent(model)}:generateContent`,
    { 'x-goog-api-key': o.apiKey },
    {
      systemInstruction: { parts: [{ text: o.system }] },
      contents: [{ role: 'user', parts: [{ text: o.prompt }] }],
      // JSON mode cannot be combined with search grounding, so the reply is parsed from text then.
      ...(o.web ? { tools: [{ google_search: {} }] } : { generationConfig: { responseMimeType: 'application/json' } }),
    },
    o.timeoutMs,
  );
  const cand = data?.candidates?.[0];
  if (!cand) throw new ProviderError(`Gemini returned no answer${data?.promptFeedback?.blockReason ? ` (blocked: ${data.promptFeedback.blockReason})` : ''}`);
  const text = (cand.content?.parts || []).map((p: any) => p.text || '').join('').trim();
  if (!text) throw new ProviderError(`Gemini returned an empty answer (${cand.finishReason || 'unknown reason'})`);
  return text;
}

/** Models this key can use for text generation. */
export async function geminiModels(apiKey: string): Promise<string[]> {
  const data = await getJson(`${BASE}/models?pageSize=200`, { 'x-goog-api-key': apiKey });
  return (data.models || [])
    .filter((m: any) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m: any) => String(m.name).replace(/^models\//, ''))
    .filter((id: string) => /gemini/i.test(id) && !/embedding|image|tts|audio|live/i.test(id))
    .sort();
}
