// Browser speech: recognition (mic → text) and synthesis (spoken questions).
// Both degrade gracefully: the text box always works.
import { spokenText } from '../shared/voice';
import { speakLive, stopLive } from './liveVoice';
import { useCallback, useEffect, useRef, useState } from 'react';

const SR: any = typeof window !== 'undefined' ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition : undefined;

export const recognitionSupported = !!SR;
export const synthesisSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

export function useRecognition(onFinal: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<string | null>(recognitionSupported ? null : 'Voice input is not supported in this browser (use Chrome or Edge). Type your answer instead.');
  const rec = useRef<any>(null);
  const want = useRef(false);
  const startedAt = useRef(0);
  const spoken = useRef(0); // seconds spoken for the current draft
  const finalRef = useRef(onFinal);
  finalRef.current = onFinal;

  const stop = useCallback(() => {
    want.current = false;
    try {
      rec.current?.stop();
    } catch {}
    if (startedAt.current) {
      spoken.current += (Date.now() - startedAt.current) / 1000;
      startedAt.current = 0;
    }
    setListening(false);
    setInterim('');
  }, []);

  const start = useCallback(() => {
    if (!SR) return;
    if (synthesisSupported) window.speechSynthesis.cancel();
    setError(null);
    const r = new SR();
    r.continuous = true;
    r.interimResults = true;
    r.lang = 'en-US';
    r.onresult = (e: any) => {
      let inter = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalRef.current(res[0].transcript.trim());
        else inter += res[0].transcript;
      }
      setInterim(inter);
    };
    r.onerror = (e: any) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      want.current = false;
      setListening(false);
      setError(
        e.error === 'not-allowed' || e.error === 'service-not-allowed'
          ? 'Microphone access was denied. You can allow it in the browser address bar, or type your answer below.'
          : e.error === 'network'
            ? 'The browser speech service is unreachable. Type your answer below.'
            : `Voice input stopped (${e.error}). Type your answer below.`,
      );
    };
    r.onend = () => {
      // Chrome ends recognition after silence; keep going until the user stops.
      if (want.current) {
        try {
          r.start();
          return;
        } catch {}
      }
      setListening(false);
    };
    rec.current = r;
    want.current = true;
    try {
      r.start();
      startedAt.current = Date.now();
      setListening(true);
    } catch (e: any) {
      setError('Could not start the microphone: ' + e.message);
    }
  }, []);

  useEffect(() => () => {
    want.current = false;
    try {
      rec.current?.abort();
    } catch {}
  }, []);

  const takeDuration = () => {
    const d = spoken.current;
    spoken.current = 0;
    return d;
  };

  return { supported: recognitionSupported, listening, interim, error, start, stop, takeDuration };
}

function speakBrowser(line: string, onEnd?: () => void) {
  if (!synthesisSupported) { onEnd?.(); return; }
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(line);
  u.rate = 1.02;
  const voices = window.speechSynthesis.getVoices();
  const v = voices.find((x) => /en-(US|GB)/.test(x.lang) && /Samantha|Daniel|Google|Natural/i.test(x.name)) || voices.find((x) => x.lang.startsWith('en'));
  if (v) u.voice = v;
  if (onEnd) { u.onend = onEnd; u.onerror = onEnd; }
  window.speechSynthesis.speak(u);
}

const LIVE_RETRY_MS = 60_000;
let liveDownUntil = 0;

/** Read a line aloud. With `live`, Gemini reads it, and the browser's voice takes over if that fails. */
export function speak(text: string, o: { live?: boolean; onEnd?: () => void; onLive?: (problem: string) => void } = {}) {
  stopSpeaking();
  const line = spokenText(text);
  if (!line) { o.onEnd?.(); return; }
  if (!o.live || Date.now() < liveDownUntil) return speakBrowser(line, o.onEnd);
  speakLive(
    line,
    () => { o.onLive?.(''); o.onEnd?.(); },
    (why) => {
      liveDownUntil = Date.now() + LIVE_RETRY_MS;
      o.onLive?.(why);
      speakBrowser(line, o.onEnd);
    },
  );
}

export function stopSpeaking() {
  stopLive();
  if (synthesisSupported) window.speechSynthesis.cancel();
}
