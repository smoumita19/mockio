// Claude through the Anthropic API with an API key (pay per use).
import Anthropic from '@anthropic-ai/sdk';

export const ANTHROPIC_MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 — best quality ($4 / $20 per M tokens)' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 — faster, cheaper ($2 / $10)' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 — fastest, cheapest ($0.10 / $0.50)' },
];
export const ANTHROPIC_DEFAULT_MODEL = 'claude-opus-5-5';

// Server-side refusal fallback is available on Opus 5.5 and Sonnet 5.5, not Haiku 5.5.
const supportsFallback = (model: string) => /^claude-(opus|sonnet)-5-5$/.test(model);
// The dynamic-filtering web tools need Opus/Sonnet; Haiku uses the basic variants.
const webTools = (model: string): any[] =>
  /haiku/.test(model)
    ? [
        { type: 'web_search_20250305', name: 'web_search', max_uses: 4 },
        { type: 'web_fetch_20250910', name: 'web_fetch', max_uses: 2 },
      ]
    : [
        { type: 'web_search_20260209', name: 'web_search', max_uses: 4 },
        { type: 'web_fetch_20260209', name: 'web_fetch', max_uses: 2 },
      ];

export async function anthropicCall(o: {
  apiKey?: string;
  model: string;
  system: string;
  prompt: string;
  timeoutMs: number;
  web: boolean;
  effort: 'low' | 'medium' | 'high';
}): Promise<string> {
  // Without a saved key the SDK resolves ANTHROPIC_API_KEY or an `ant auth login` profile itself.
  const client = new Anthropic({ ...(o.apiKey ? { apiKey: o.apiKey } : {}), timeout: o.timeoutMs, maxRetries: 2 });
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: o.prompt }];
  // Server tools can pause a long turn (pause_turn); resend to let it continue.
  for (let i = 0; i < 4; i++) {
    const params: any = {
      model: o.model,
      max_tokens: 16000,
      system: o.system,
      messages,
      output_config: { effort: o.effort },
      ...(o.web ? { tools: webTools(o.model) } : {}),
    };
    const res: any = supportsFallback(o.model)
      ? await client.beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' })
      : await client.messages.create(params);
    if (res.stop_reason === 'refusal') {
      throw new Error(`Claude declined this request${res.stop_details?.category ? ` (${res.stop_details.category})` : ''}`);
    }
    if (res.stop_reason === 'pause_turn') {
      messages.push({ role: 'assistant', content: res.content });
      continue;
    }
    const text = (res.content as any[])
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('\n')
      .trim();
    if (!text) throw new Error(`Empty reply from Claude (stop reason: ${res.stop_reason})`);
    return text;
  }
  throw new Error('The web search did not finish in time');
}

export function describeAnthropicError(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return 'Invalid Anthropic API key';
  if (e instanceof Anthropic.PermissionDeniedError) return 'This API key cannot use that model';
  if (e instanceof Anthropic.NotFoundError) return 'Model not found for this key';
  if (e instanceof Anthropic.RateLimitError) return 'Anthropic rate limit reached — try again shortly';
  if (e instanceof Anthropic.BadRequestError) return `Anthropic rejected the request: ${e.message}`;
  if (e instanceof Anthropic.APIError) return `Anthropic API error ${e.status ?? ''}: ${e.message}`;
  return e instanceof Error ? e.message : String(e);
}
