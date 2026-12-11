// Records one answer as 16 kHz mono WAV (what Whisper expects) and measures
// delivery signals from the raw audio: pauses, pitch variation, volume.
// Pause/resume lets several mic segments form one answer.
import type { AudioMetrics } from '../shared/types';

const RATE = 16000;
const FRAME = 1024; // 64 ms analysis frames at 16 kHz

export const recordingSupported = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof AudioContext !== 'undefined';

function pitchOf(buf: Float32Array): number | null {
  // Normalised autocorrelation over 70–400 Hz.
  const minLag = Math.floor(RATE / 400);
  const maxLag = Math.floor(RATE / 70);
  let bestLag = -1;
  let best = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let num = 0, e1 = 0, e2 = 0;
    for (let i = 0; i + lag < buf.length; i++) {
      num += buf[i] * buf[i + lag];
      e1 += buf[i] * buf[i];
      e2 += buf[i + lag] * buf[i + lag];
    }
    const r = num / (Math.sqrt(e1 * e2) || 1);
    if (r > best) { best = r; bestLag = lag; }
  }
  return best > 0.55 && bestLag > 0 ? RATE / bestLag : null;
}

function percentile(xs: number[], p: number) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
}

export class AnswerRecorder {
  private ctx?: AudioContext;
  private stream?: MediaStream;
  private proc?: ScriptProcessorNode;
  private samples: Float32Array[] = [];
  private pending = new Float32Array(0);
  private frames: { rms: number; pitch: number | null; wall: number }[] = [];
  private paused = true;
  private carry = 0; // fractional resampling position
  startedAt = 0; // wall clock of first recording start
  readyAt?: number; // when the question finished being read aloud
  get hasAudio() { return this.samples.length > 0; }
  get seconds() { return this.samples.reduce((n, a) => n + a.length, 0) / RATE; }

  async start(readyAt?: number) {
    if (!this.ctx) {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
      this.ctx = new AudioContext();
      const src = this.ctx.createMediaStreamSource(this.stream);
      this.proc = this.ctx.createScriptProcessor(4096, 1, 1);
      const mute = this.ctx.createGain();
      mute.gain.value = 0;
      src.connect(this.proc);
      this.proc.connect(mute);
      mute.connect(this.ctx.destination);
      this.proc.onaudioprocess = (e) => {
        if (!this.paused) this.push(e.inputBuffer.getChannelData(0), this.ctx!.sampleRate);
      };
      this.startedAt = Date.now();
      this.readyAt = readyAt;
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    this.paused = false;
  }

  pause() {
    this.paused = true;
  }

  private push(input: Float32Array, inRate: number) {
    // Linear-interpolation resample to 16 kHz.
    const step = inRate / RATE;
    const out: number[] = [];
    let pos = this.carry;
    while (pos < input.length - 1) {
      const i = Math.floor(pos);
      const f = pos - i;
      out.push(input[i] * (1 - f) + input[i + 1] * f);
      pos += step;
    }
    this.carry = pos - (input.length - 1);
    const chunk = Float32Array.from(out);
    this.samples.push(chunk);
    // Frame analysis.
    const merged = new Float32Array(this.pending.length + chunk.length);
    merged.set(this.pending);
    merged.set(chunk, this.pending.length);
    let off = 0;
    for (; off + FRAME <= merged.length; off += FRAME) {
      const fr = merged.subarray(off, off + FRAME);
      let sum = 0;
      for (let i = 0; i < fr.length; i++) sum += fr[i] * fr[i];
      const rms = Math.sqrt(sum / fr.length);
      this.frames.push({ rms, pitch: rms > 0.01 ? pitchOf(fr) : null, wall: Date.now() });
    }
    this.pending = merged.slice(off);
  }

  metrics(): AudioMetrics {
    const hop = FRAME / RATE;
    const rmsAll = this.frames.map((f) => f.rms);
    const floor = percentile(rmsAll, 0.15);
    const thresh = Math.max(floor * 2.5, 0.008);
    const speech = this.frames.map((f) => f.rms > thresh);
    const first = speech.indexOf(true);
    const last = speech.lastIndexOf(true);
    const recordedSec = this.seconds;
    if (first < 0) return { recordedSec, speechSec: 0, leadingSilenceSec: recordedSec, longPauses: 0, longestPauseSec: 0, trailingOff: false };
    // Pauses >= 2 s inside the answer.
    let longPauses = 0, longest = 0, run = 0;
    for (let i = first; i <= last; i++) {
      if (!speech[i]) run++;
      else {
        if (run * hop >= 2) longPauses++;
        longest = Math.max(longest, run * hop);
        run = 0;
      }
    }
    // Pitch variation in semitones around the median.
    const pitches = this.frames.slice(first, last + 1).map((f) => f.pitch).filter((p): p is number => p !== null);
    let pitchMedianHz: number | undefined, pitchVarSemitones: number | undefined;
    if (pitches.length >= 20) {
      pitchMedianHz = percentile(pitches, 0.5);
      const st = pitches.map((p) => 12 * Math.log2(p / pitchMedianHz!));
      const trimmed = st.filter((x) => Math.abs(x) < 12); // drop octave errors
      const mean = trimmed.reduce((a, b) => a + b, 0) / trimmed.length;
      pitchVarSemitones = Math.sqrt(trimmed.reduce((a, b) => a + (b - mean) ** 2, 0) / trimmed.length);
    }
    // Volume at the end vs the rest (voiced frames only).
    const voiced = this.frames.slice(first, last + 1).filter((f, i) => speech[first + i]).map((f) => f.rms);
    let volumeDropPct: number | undefined;
    if (voiced.length >= 30) {
      const cut = Math.floor(voiced.length * 0.8);
      const a = voiced.slice(0, cut).reduce((x, y) => x + y, 0) / cut;
      const b = voiced.slice(cut).reduce((x, y) => x + y, 0) / (voiced.length - cut);
      volumeDropPct = Math.round((1 - b / a) * 100);
    }
    const firstWall = this.frames[first].wall;
    return {
      recordedSec,
      speechSec: (last - first + 1) * hop,
      leadingSilenceSec: first * hop,
      thinkingSec: this.readyAt ? Math.max(0, (firstWall - this.readyAt) / 1000) : undefined,
      longPauses,
      longestPauseSec: longest,
      pitchMedianHz,
      pitchVarSemitones,
      volumeDropPct,
      trailingOff: volumeDropPct !== undefined && volumeDropPct > 35,
    };
  }

  wav(): Blob {
    const n = this.samples.reduce((a, b) => a + b.length, 0);
    const buf = new ArrayBuffer(44 + n * 2);
    const v = new DataView(buf);
    const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    str(36, 'data'); v.setUint32(40, n * 2, true);
    let o = 44;
    for (const chunk of this.samples)
      for (let i = 0; i < chunk.length; i++, o += 2) v.setInt16(o, Math.max(-1, Math.min(1, chunk[i])) * 0x7fff, true);
    return new Blob([buf], { type: 'audio/wav' });
  }

  dispose() {
    this.paused = true;
    try { this.proc?.disconnect(); } catch {}
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close().catch(() => {});
    this.ctx = undefined;
  }
}
