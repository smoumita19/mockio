// Local, offline transcription with whisper.cpp. Produces a verbatim
// transcript (fillers kept) with word timings for pace and pause analysis.
// Jobs run one at a time so the old dual-core CPU stays responsive.
import { getSettings } from './settings.js';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { WhisperResult, WhisperStatus } from '../shared/types.js';

const ROOT = process.cwd();

function firstExisting(paths: (string | undefined)[]): string | undefined {
  return paths.find((p) => p && fs.existsSync(p));
}

let cached: WhisperStatus | undefined;
export function whisperStatus(refresh = false): WhisperStatus {
  if (cached && !refresh) return cached;
  let onPath: string | undefined;
  try {
    onPath = execFileSync('/usr/bin/which', ['whisper-cli'], { encoding: 'utf8' }).trim() || undefined;
  } catch {}
  const bin = firstExisting([process.env.WHISPER_BIN, path.join(ROOT, 'tools/whisper.cpp/build/bin/whisper-cli'), onPath]);
  const model = firstExisting([
    process.env.WHISPER_MODEL,
    path.join(ROOT, 'tools/whisper.cpp/models/ggml-base.en.bin'),
    path.join(ROOT, 'tools/whisper.cpp/models/ggml-small.en.bin'),
    path.join(ROOT, 'tools/whisper.cpp/models/ggml-tiny.en.bin'),
  ]);
  cached = {
    available: !!(bin && model),
    bin,
    model,
    detail: bin && model
      ? `Local Whisper (${path.basename(model).replace(/^ggml-|\.bin$/g, '')}) — offline, free.`
      : 'Whisper not installed. Run ./scripts/setup-whisper.sh for accurate transcripts and filler-word analysis.',
  };
  return cached;
}

// Bias spelling toward interview vocabulary and keep disfluencies.
const BASE_PROMPT =
  "Um, so, uh, I think, like, the answer is... Java, Spring Boot, @Transactional, REST API, PostgreSQL, SQL, JPA, Hibernate, Kafka, Redis, Quartz, " +
  'Azure, Microsoft Entra ID, OAuth, OIDC, JWT, RBAC, FastAPI, Azure OpenAI, Azure AI Search, RAG, LLM, idempotency, concurrency, ' +
  'thread pool, deadlock, isolation level, outbox, circuit breaker, Big O, O(n), hash map, sliding window';

/** Add the candidate's own proper nouns (project and company names) from their background notes. */
function prompt(): string {
  const notes = getSettings().background || '';
  const names = [...new Set(notes.match(/\b[A-Z][a-zA-Z0-9]{2,}\b/g) || [])].filter((w) => !BASE_PROMPT.includes(w)).slice(0, 25);
  return `${BASE_PROMPT}${names.length ? ', ' + names.join(', ') : ''}.`;
}

const FILLER_RE = /\b(um+|uh+|erm+|hmm+|ah+|you know|i mean|basically|actually|kind of|sort of|like)\b/gi;

// Note: whisper.cpp token/word timestamps proved unreliable on base.en (all
// words after ~20s collapse onto one timestamp), so timing comes from the
// browser's signal measurements; Whisper supplies the verbatim text only.
function parse(json: any): Omit<WhisperResult, 'status' | 'ms'> {
  const segs: any[] = json.transcription || [];
  const text = segs.map((s) => String(s.text || '')).join('').replace(/\s+/g, ' ').trim();
  const words = text.split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length;
  const fillers: Record<string, number> = {};
  for (const m of text.toLowerCase().matchAll(FILLER_RE)) {
    const k = m[1].replace(/(.)\1+$/, '$1');
    fillers[k] = (fillers[k] || 0) + 1;
  }
  return {
    text,
    words,
    fillerCount: Object.values(fillers).reduce((a, b) => a + b, 0),
    topFillers: Object.entries(fillers).sort((a, b) => b[1] - a[1]).slice(0, 4),
  };
}

function runOnce(wavPath: string): Promise<WhisperResult> {
  const st = whisperStatus();
  if (!st.available) return Promise.resolve({ status: 'unavailable' });
  const outBase = wavPath.replace(/\.wav$/, '');
  const t0 = Date.now();
  return new Promise((resolve) => {
    execFile(
      st.bin!,
      ['-m', st.model!, '-f', wavPath, '-l', 'en', '-t', '4', '-oj', '-of', outBase, '-np', '--prompt', prompt()],
      { timeout: 10 * 60_000, maxBuffer: 8 << 20 },
      (err) => {
        try {
          if (err) throw err;
          const json = JSON.parse(fs.readFileSync(outBase + '.json', 'utf8'));
          resolve({ status: 'done', ms: Date.now() - t0, ...parse(json) });
        } catch (e: any) {
          resolve({ status: 'failed', error: String(e.message || e).slice(0, 300), ms: Date.now() - t0 });
        }
      },
    );
  });
}

// ── Sequential queue with per-key caching ──────────────────────────────
let chain: Promise<unknown> = Promise.resolve();
const jobs = new Map<string, Promise<WhisperResult>>(); // key: wav path

export function transcribe(wavPath: string): Promise<WhisperResult> {
  const existing = jobs.get(wavPath);
  if (existing) return existing;
  const p = chain.then(() => runOnce(wavPath));
  chain = p.catch(() => undefined);
  jobs.set(wavPath, p);
  return p;
}

export function pendingFor(prefix: string): Promise<WhisperResult>[] {
  return [...jobs.entries()].filter(([k]) => k.startsWith(prefix)).map(([, v]) => v);
}
