import { useEffect, useRef, useState } from 'react';
import { api, go } from '../api';
import { useApp } from '../appState';
import Markdown from '../components/Markdown';
import { closeLive } from '../liveVoice';
import { AnswerRecorder, recordingSupported } from '../recorder';
import { speak, stopSpeaking, synthesisSupported, useRecognition } from '../speech';
import type { Teaching, TeachPoint, TeachView } from '../../shared/types';
import { activeMs } from '../../shared/types';
import { fmt, Message } from './Room';

/** "Teach it": the user explains a Study Hub question to an AI learner, by voice or typing. */
export default function Teach({ id }: { id: string }) {
  const [view, setView] = useState<TeachView | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { api.teaching(id).then(setView).catch((e) => setErr(e.message)); }, [id]);
  if (!view) return <div className="page">{err ? <div className="notice bad" role="alert">{err} <a href="#/study">Back to the Study Hub</a></div> : <p className="muted">Loading…</p>}</div>;
  return view.teaching.status === 'completed' ? <Result view={view} /> : <Lesson t={view.teaching} onView={setView} />;
}

function Lesson({ t, onView }: { t: Teaching; onView: (v: TeachView) => void }) {
  const { settings, whisper } = useApp();
  const [draft, setDraft] = useState(t.pausedDraft || '');
  const [usedVoice, setUsedVoice] = useState(false);
  const [thinking, setThinking] = useState('');
  const [err, setErr] = useState('');
  const [now, setNow] = useState(Date.now());
  const [confirmStop, setConfirmStop] = useState(false);
  const [speakChoice, setSpeakOn] = useState<boolean>();
  const [voiceProblem, setVoiceProblem] = useState('');
  const [recording, setRecording] = useState(false);
  const [hasRecording, setHasRecording] = useState(false);
  const [whisperBusy, setWhisperBusy] = useState(false);
  const recorder = useRef<AnswerRecorder | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const lastSpoken = useRef('');
  const typingStart = useRef(0);
  const spokenSec = useRef(0);
  const savedDraft = useRef(t.pausedDraft || '');

  const speakOn = speakChoice ?? settings?.speakQuestions ?? true;
  const say = (text: string) => speak(text, { live: settings?.voice === 'live', onLive: setVoiceProblem });
  const whisperOn = !!whisper?.available && recordingSupported;
  const final = t.phase === 'final';
  const paused = !!t.pausedAt;

  const rec = useRecognition((text) => {
    setDraft((d) => (d ? d.replace(/\s*$/, ' ') : '') + text);
    setUsedVoice(true);
  });
  const listening = rec.listening || recording;
  const busy = !!thinking || whisperBusy;

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(timer);
      stopSpeaking();
      closeLive();
      recorder.current?.dispose();
    };
  }, []);

  // Read what is new aloud, and keep the end of the conversation in view.
  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' });
    const last = [...t.turns].reverse().find((x) => x.who === 'interviewer' || x.who === 'coach');
    if (!settings || !last || last.id === lastSpoken.current) return;
    lastSpoken.current = last.id;
    if (speakOn && synthesisSupported && !paused) say(last.text);
  }, [t.turns.length, thinking, !!settings]);

  /** Resolves to whether it worked, so that a failed send keeps the words in the box. */
  const act = async (label: string, fn: () => Promise<TeachView>) => {
    setThinking(label);
    setErr('');
    try {
      onView(await fn());
      return true;
    } catch (e: any) {
      setErr(e.message);
      return false;
    } finally {
      setThinking('');
    }
  };

  const startVoice = async () => {
    stopSpeaking();
    setErr('');
    if (rec.supported) rec.start();
    // The recording is only for Whisper on this computer, and is not kept.
    if (!whisperOn) return;
    try {
      recorder.current ??= new AnswerRecorder();
      await recorder.current.start();
      setRecording(true);
    } catch (e: any) {
      if (!rec.supported) setErr(`The microphone could not be used: ${e.message || e}`);
    }
  };
  const stopVoice = async () => {
    rec.stop();
    recorder.current?.pause();
    setRecording(false);
    if (!recorder.current?.hasAudio) return;
    setHasRecording(true);
    if (!rec.supported) await whisperDraft();
  };
  const whisperDraft = async () => {
    if (!recorder.current?.hasAudio) return;
    setWhisperBusy(true);
    setErr('');
    try {
      const r = await api.transcribeTeaching(t.id, recorder.current.wav());
      if (r.status !== 'done' || !r.text) throw new Error(`Whisper could not transcribe this recording${r.error ? `: ${r.error}` : '.'}`);
      setDraft(r.text);
      setUsedVoice(true);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setWhisperBusy(false);
    }
  };

  const submit = async () => {
    if (!draft.trim() || busy || paused || listening) return;
    stopSpeaking();
    // Reading the recognizer's time resets it, so it is added up here until the words are sent.
    spokenSec.current += rec.takeDuration();
    const spoken = recorder.current?.hasAudio ? recorder.current.seconds : spokenSec.current;
    const seconds = usedVoice && spoken ? spoken : typingStart.current ? (Date.now() - typingStart.current) / 1000 : undefined;
    if (!(await act(final ? 'Looking at your answer…' : 'The learner is thinking…', () => api.teach(t.id, { text: draft, durationSec: seconds, viaVoice: usedVoice })))) return;
    recorder.current?.dispose();
    recorder.current = null;
    spokenSec.current = 0;
    setHasRecording(false);
    setDraft('');
    setUsedVoice(false);
    typingStart.current = 0;
  };

  const pause = async () => {
    stopSpeaking();
    if (listening) await stopVoice();
    savedDraft.current = draft;
    act('Pausing…', () => api.pauseTeaching(t.id, draft));
  };
  const resume = () => act('Resuming…', () => api.resumeTeaching(t.id));
  // The last spoken words can reach the box just after pausing; save those too.
  useEffect(() => {
    if (!paused || draft === savedDraft.current) return;
    savedDraft.current = draft;
    api.pauseTeaching(t.id, draft).catch((e) => setErr(e.message));
  }, [paused, draft]);

  const taught = t.turns.some((x) => x.who === 'candidate');
  return (
    <>
      <div className="roombar">
        <strong>Teach it</strong>
        <span className="muted">{t.topic}</span>
        <span className="badge accent">{final ? 'Your interview answer' : 'You are the teacher'}</span>
        <span className="spacer" />
        <span className="timer">{fmt(activeMs(t, now) / 1000)}</span>
        <button className="small" onClick={paused ? resume : pause} disabled={busy}>{paused ? '▶ Resume' : '⏸ Pause'}</button>
        {synthesisSupported && (
          <button className="small ghost" onClick={() => { setSpeakOn(!speakOn); if (speakOn) stopSpeaking(); }} title="Read the learner aloud">
            {speakOn ? '🔊 Voice on' : '🔇 Voice off'}
          </button>
        )}
        {confirmStop ? (
          <span className="row">
            <small>Stop without a result? Your review date stays the same.</small>
            <button className="small primary" disabled={busy} onClick={() => act('Stopping…', () => api.stopTeaching(t.id))}>Yes, stop</button>
            <button className="small" onClick={() => setConfirmStop(false)}>Keep going</button>
          </span>
        ) : <button className="small" disabled={busy} onClick={() => setConfirmStop(true)}>Stop early</button>}
      </div>

      <div className="room teach">
        <div className="card">
          <h2 className="teach-question">{t.question}</h2>
          <div className="transcript" ref={scroller} aria-live="polite">
            {t.turns.map((x) => <Message key={x.id} t={x} onReplay={() => say(x.text)} />)}
            {thinking && <div className="thinking">{thinking}</div>}
          </div>
          <div className="composer">
            {paused && <div className="notice" style={{ marginBottom: 8 }}>Paused. Your words are saved. Press Resume to continue.</div>}
            {rec.error && !(whisperOn && !rec.supported) && <div className="notice warn" style={{ marginBottom: 8 }}>{rec.error}</div>}
            {voiceProblem && speakOn && <div className="notice" style={{ marginBottom: 8 }}>Using your computer's voice for now: the natural voice had a problem ({voiceProblem}).</div>}
            <div className="row" style={{ marginBottom: 6 }}>
              {(rec.supported || whisperOn) && (
                <button className={listening ? 'rec' : ''} onClick={() => (listening ? stopVoice() : startVoice())} disabled={busy || paused}>
                  {listening ? '■ Stop and check' : draft ? '🎙 Continue speaking' : '🎙 Speak'}
                </button>
              )}
              {hasRecording && !listening && (
                <button className="small" onClick={whisperDraft} disabled={busy || paused} title="Runs on this computer; the recording is not kept">
                  {whisperBusy ? 'Whisper is transcribing…' : 'Re-transcribe with Whisper'}
                </button>
              )}
              <span className="spacer" />
              <small className="muted">{listening ? 'Listening…' : 'Ctrl/⌘+Enter sends.'}</small>
            </div>
            {listening && <div className="interim">{rec.supported ? rec.interim || '…' : 'Recording… Whisper will transcribe when you stop.'}</div>}
            <textarea
              aria-label={final ? 'Your interview answer' : 'Your explanation'}
              value={draft}
              placeholder={final ? 'The whole answer in about 60 seconds, as you would say it in an interview.' : 'Explain it in your own words. Speak, or type here.'}
              onChange={(e) => {
                if (!typingStart.current) typingStart.current = Date.now();
                setDraft(e.target.value);
              }}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(); }}
              disabled={busy || paused}
            />
            <div className="row" style={{ marginTop: 8 }}>
              <button className="primary" onClick={submit} disabled={busy || paused || listening || !draft.trim()}>{final ? 'Finish' : 'Send'}</button>
              {!final && <button onClick={() => act('Finding a hint…', () => api.teachHint(t.id))} disabled={busy || paused || listening}>I'm stuck</button>}
              {!final && taught && <button className="ghost" onClick={() => act('One moment…', () => api.teachFinal(t.id))} disabled={busy || paused || listening} title="Points you have not explained count as missed">Skip to my interview answer</button>}
            </div>
            {err && <div className="notice bad" role="alert" style={{ marginTop: 8 }}>{err}</div>}
          </div>
        </div>
        <Points points={t.points} />
      </div>
    </>
  );
}

/** What has been explained so far. The rest stays hidden, so it has to be remembered. */
function Points({ points }: { points: TeachPoint[] }) {
  const done = points.filter((p) => p.status !== 'open');
  const hidden = points.length - done.length;
  return (
    <aside className="card teach-points" aria-label="Points explained">
      <h3 role="status">{done.length} of {points.length} points explained</h3>
      <span className="study-bar" aria-hidden="true"><i className="solid" style={{ width: `${(done.length / points.length) * 100}%` }} /></span>
      <ul>
        {done.map((p) => <li key={p.id} className={p.status}><span aria-hidden>✓</span><span>{p.label}{p.status === 'helped' && <small className="muted"> (with help)</small>}</span></li>)}
        {Array.from({ length: hidden }, (_, i) => <li key={i} className="open"><span aria-hidden>?</span><span>Hidden</span></li>)}
      </ul>
      {hidden > 0 && <small className="muted">A point shows its name once you have explained it.</small>}
    </aside>
  );
}

const VERDICTS = { right: ['good', 'Got it'], partly: ['warn', 'Partly'], wrong: ['bad', 'Missed it'] } as const;
const GROUPS = [['explained', 'Explained', 'good', '✓'], ['helped', 'Explained with help', 'warn', '~'], ['open', 'Missed', 'bad', '✕']] as const;

function Result({ view: { teaching: t, related } }: { view: TeachView }) {
  const [starting, setStarting] = useState(false);
  const [err, setErr] = useState('');
  const teachNext = async (questionId: string) => {
    setStarting(true);
    setErr('');
    try {
      go(`/teach/${(await api.startTeaching(questionId)).teaching.id}`);
    } catch (e: any) {
      setErr(e.message);
      setStarting(false);
    }
  };
  const r = t.result;
  return (
    <div className="page stack">
      <div className="row">
        <a href={`#/study/${t.studyId}`}>Back to the question</a>
        <small className="muted">{t.topic}</small>
      </div>
      <div className="row">
        <h1>{t.question}</h1>
        {r ? <span className={`badge ${VERDICTS[r.verdict][0]}`}>{VERDICTS[r.verdict][1]}</span> : <span className="badge">Stopped early</span>}
      </div>
      <p className="muted">
        {t.points.filter((p) => p.status !== 'open').length} of {t.points.length} points explained in {fmt(activeMs(t, t.endedAt || Date.now()) / 1000)}.
        {!r && ' There is no result, and your review date did not change.'}
      </p>
      {err && <div className="notice bad" role="alert">{err}</div>}

      <section className="card teach-points">
        <h2>What you explained</h2>
        {GROUPS.map(([status, title, tone, mark]) => {
          const ps = t.points.filter((p) => p.status === status);
          return ps.length > 0 && (
            <div key={status}>
              <h3><span className={`badge ${tone}`}>{title}: {ps.length}</span></h3>
              <ul>
                {ps.map((p) => (
                  <li key={p.id} className={status}>
                    <span aria-hidden>{mark}</span>
                    <span>{p.label}{p.followUp && <small className="muted"> (follow-up: {p.followUp})</small>}{p.quote && <><br /><small className="muted">You said: “{p.quote}”</small></>}</span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </section>

      {t.mistakes.length > 0 && (
        <section className="card stack">
          <h2>What to correct</h2>
          {t.mistakes.map((m, i) => (
            <div key={i}>
              <div>You said: “{m.said}” {m.state === 'fixed' && <span className="badge good">You corrected this yourself</span>}</div>
              <div><strong>In fact:</strong> {m.truth}</div>
            </div>
          ))}
        </section>
      )}

      {r && (r.good || r.improve) && (
        <section className="card stack">
          <h2>Your interview answer</h2>
          {r.good && <p><strong>Worked well:</strong> {r.good}</p>}
          {r.improve && <p><strong>Change next time:</strong> {r.improve}</p>}
        </section>
      )}
      <div className="teach-compare">
        {r && (
          <section className="card">
            <h3>What you said{r.seconds ? ` (${r.seconds} seconds)` : ''}</h3>
            <p style={{ whiteSpace: 'pre-wrap' }}>{r.answer}</p>
          </section>
        )}
        <section className="card">
          <h3>{t.aiReference ? 'Answer written by the AI' : 'Saved answer'} {t.aiReference && <span className="badge warn">Not checked</span>}</h3>
          <Markdown text={t.reference} />
        </section>
      </div>

      <div className="row">
        {related && <button className="primary" disabled={starting} onClick={() => teachNext(related.id)}>{starting ? 'Getting the learner ready…' : 'Teach a related question'}</button>}
        {related && <span>{related.question}</span>}
      </div>
      <details className="card">
        <summary>The whole conversation</summary>
        <div className="transcript" style={{ maxHeight: 'none', marginTop: 12 }}>{t.turns.map((x) => <Message key={x.id} t={x} onReplay={() => speak(x.text)} />)}</div>
      </details>
    </div>
  );
}
