// Plays the interviewer's lines through Gemini Live: one WebSocket from this
// page to Google, opened with a single-use pass from the local server. Only the
// text of the line is sent, never the microphone.
import { api } from './api';
import { offScript } from '../shared/voice';

const CONNECT_MS = 6000;
const FIRST_AUDIO_MS = 5000;
const RATE = 24000;

interface Job {
  text: string;
  said: string;
  started: boolean;
  timer?: ReturnType<typeof setTimeout>;
  onEnd: () => void;
  onFail: (why: string) => void;
}

let ws: WebSocket | null = null;
let connecting: Promise<void> | null = null;
let attempt = 0; // goes up when a connection is given up, so a late answer for it is ignored
let ctx: AudioContext | null = null;
let job: Job | null = null;
let playing: AudioBufferSourceNode[] = [];
let nextAt = 0;

function hush() {
  for (const n of playing) {
    n.onended = null;
    try { n.stop(); } catch {}
  }
  playing = [];
  nextAt = 0;
}

function drop() {
  const w = ws;
  attempt++;
  ws = null;
  connecting = null;
  if (w && w.readyState < 2) w.close(1000);
}

function fail(why: string) {
  const j = job;
  job = null;
  clearTimeout(j?.timer);
  hush();
  drop();
  j?.onFail(why);
}

function finishWhenPlayed(j: Job) {
  const left = ctx ? Math.max(0, nextAt - ctx.currentTime) : 0;
  j.timer = setTimeout(() => {
    if (job !== j) return;
    job = null;
    hush();
    j.onEnd();
  }, left * 1000 + 50);
}

function play(b64: string) {
  const raw = atob(b64);
  const n = raw.length >> 1;
  if (!n || !ctx) return;
  const buf = ctx.createBuffer(1, n, RATE);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < n; i++) {
    const v = raw.charCodeAt(2 * i) | (raw.charCodeAt(2 * i + 1) << 8);
    ch[i] = (v > 32767 ? v - 65536 : v) / 32768;
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  nextAt = Math.max(nextAt, ctx.currentTime + 0.04);
  src.start(nextAt);
  nextAt += buf.duration;
  playing.push(src);
  src.onended = () => (playing = playing.filter((x) => x !== src));
}

function receive(m: any) {
  if (m.goAway && !job) return drop(); // Google is closing this connection; the next line opens a new one
  const c = m.serverContent;
  const j = job;
  if (!c || !j) return;
  if (c.outputTranscription?.text) {
    j.said += c.outputTranscription.text;
    if (offScript(j.said, j.text)) return fail('it did not keep to the question');
  }
  for (const p of c.modelTurn?.parts || []) {
    if (!p.inlineData?.data) continue;
    if (!j.started) {
      j.started = true;
      clearTimeout(j.timer);
    }
    play(p.inlineData.data);
  }
  if (c.turnComplete) {
    if (j.started) finishWhenPlayed(j);
    else fail('no sound came back');
  }
}

function connect(): Promise<void> {
  if (connecting) return connecting;
  const mine = ++attempt;
  const p = (async () => {
    const pass = await api.voicePass();
    if (attempt !== mine) throw new Error('cancelled');
    await new Promise<void>((resolve, reject) => {
      const w = (ws = new WebSocket(pass.url));
      const timer = setTimeout(() => reject(new Error('it took too long to connect')), CONNECT_MS);
      w.binaryType = 'arraybuffer';
      w.onopen = () => w.send(JSON.stringify({ setup: pass.setup }));
      w.onmessage = (e) => {
        if (ws !== w) return;
        const m = JSON.parse(typeof e.data === 'string' ? e.data : new TextDecoder().decode(e.data));
        if (m.setupComplete) {
          clearTimeout(timer);
          resolve();
        } else receive(m);
      };
      w.onclose = (e) => {
        clearTimeout(timer);
        reject(new Error(e.reason || 'the connection closed'));
        if (ws !== w) return;
        ws = null;
        connecting = null;
        if (job?.started) finishWhenPlayed(job);
        else if (job) fail(e.reason || 'the connection closed');
      };
    });
  })();
  connecting = p;
  p.catch(() => { if (connecting === p) drop(); });
  return p;
}

/** Say one line. Exactly one of onEnd / onFail is called, unless stopLive() cancels it first. */
export async function speakLive(text: string, onEnd: () => void, onFail: (why: string) => void) {
  stopLive();
  const j: Job = (job = { text, said: '', started: false, onEnd, onFail });
  try {
    ctx ??= new AudioContext();
    // Without a click on the page yet, the browser keeps sound off and resume() never settles.
    if (ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 400))]);
    if (ctx.state !== 'running') throw new Error('the browser needs a click on the page before it plays sound');
    if (job !== j) return;
    await connect();
    if (job !== j) return;
    j.timer = setTimeout(() => { if (job === j) fail('it took too long to answer'); }, FIRST_AUDIO_MS);
    ws!.send(JSON.stringify({ realtimeInput: { text: `<line>${text.replace(/<\/?line>/gi, '')}</line>` } }));
  } catch (e: any) {
    if (job === j) fail(e.message);
  }
}

/** Stop talking now. Mid-line the connection is dropped too, so leftover sound cannot leak into the next line. */
export function stopLive() {
  const j = job;
  job = null;
  clearTimeout(j?.timer);
  hush();
  if (j && ws?.readyState === WebSocket.OPEN) drop();
}

export function closeLive() {
  stopLive();
  drop();
}
