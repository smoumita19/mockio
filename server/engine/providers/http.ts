// Small fetch helper for the HTTP providers: timeout, one polite retry on 429,
// and readable errors (never echoing the API key).

export class ProviderError extends Error {
  constructor(message: string, public status?: number) {
    super(message);
  }
}

export async function postJson(url: string, headers: Record<string, string>, body: unknown, timeoutMs: number): Promise<any> {
  return request(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }, timeoutMs);
}

export async function getJson(url: string, headers: Record<string, string>, timeoutMs = 20000): Promise<any> {
  return request(url, { method: 'GET', headers }, timeoutMs);
}

async function request(url: string, init: RequestInit, timeoutMs: number, retried = false): Promise<any> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: ctrl.signal });
  } catch (e: any) {
    throw new ProviderError(e?.name === 'AbortError' ? 'The AI provider timed out' : `Could not reach the AI provider (${e?.cause?.code || e?.message})`);
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let data: any;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text.slice(0, 300) };
  }
  if (res.status === 429 && !retried) {
    const wait = Math.min(15, Number(res.headers.get('retry-after')) || 5);
    await new Promise((r) => setTimeout(r, wait * 1000));
    return request(url, init, timeoutMs, true);
  }
  if (!res.ok) {
    const msg = data?.error?.message || data?.error || data?.message || data?.raw || res.statusText;
    const hint = res.status === 429 ? 'Rate limit reached (free tiers have daily caps)' : res.status === 401 || res.status === 403 ? 'API key rejected' : `HTTP ${res.status}`;
    throw new ProviderError(`${hint}: ${String(typeof msg === 'string' ? msg : JSON.stringify(msg)).slice(0, 240)}`, res.status);
  }
  return data;
}
