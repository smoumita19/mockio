import { useEffect, useMemo, useRef, useState } from 'react';
import { api, go, type SessionView } from '../api';
import { useApp } from '../appState';
import { useRecognition, speak, stopSpeaking, synthesisSupported } from '../speech';
import { closeLive } from '../liveVoice';
import { AnswerRecorder, recordingSupported } from '../recorder';
import CodeText from '../components/CodeText';
import type { Artifacts, GeneratedMeta, Language, RunResult, Story, Turn } from '../../shared/types';
import { activeMs, LANGUAGE_LABELS, roleLabel, ROUND_LABELS, roundLabel } from '../../shared/types';
import CodeEditor from '../components/CodeEditor';
import { DesignSections, SketchPad } from '../components/DesignPad';

export function fmt(sec: number) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export default function Room({ id }: { id: string }) {
  const { settings, refresh, whisper } = useApp();
  const [view, setView] = useState<SessionView | null>(null);
  const [draft, setDraft] = useState('');
  const [usedVoice, setUsedVoice] = useState(false);
  const [thinking, setThinking] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [stories, setStories] = useState<Story[]>([]);
  const [storyId, setStoryId] = useState('');
  const [tab, setTab] = useState('');
  const [art, setArt] = useState<Artifacts>({});
  const [running, setRunning] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [speakChoice, setSpeakOn] = useState<boolean>(); // the button in this room, over the setting
  const speakOn = speakChoice ?? settings?.speakQuestions ?? true;
  const [voiceProblem, setVoiceProblem] = useState('');
  const say = (text: string, onEnd?: () => void) => speak(text, { live: settings?.voice === 'live', onEnd, onLive: setVoiceProblem });
  const typingStart = useRef<number>(0);
  const lastSpoken = useRef<string>('');
  const scroller = useRef<HTMLDivElement>(null);
  const saveTimer = useRef<any>(null);
  const recorder = useRef<AnswerRecorder | null>(null);
  const uploaded = useRef<{ audioId: string; seconds: number } | null>(null);
  const savedDraft = useRef('');
  const readyAt = useRef<number>(Date.now());
  const [recording, setRecording] = useState(false);
  const [hasRecording, setHasRecording] = useState(false);
  const [recErr, setRecErr] = useState('');
  const [checkTerms, setCheckTerms] = useState(false);
  const [whisperBusy, setWhisperBusy] = useState(false);
  const whisperOn = !!whisper?.available;

  const rec = useRecognition((text) => {
    setDraft((d) => (d ? d.replace(/\s*$/, ' ') : '') + text);
    setUsedVoice(true);
  });

  useEffect(() => {
    api
      .session(id)
      .then((v) => {
        if (v.session.status === 'completed') return go(`/review/${id}`);
        setView(v);
        if (v.session.pausedDraft) {
          savedDraft.current = v.session.pausedDraft;
          setDraft(v.session.pausedDraft);
        }
        setArt(v.session.artifacts || {});
        setTab(v.problem ? 'code' : v.session.round === 'system_design' ? 'design' : v.brief ? 'brief' : v.current?.storyPrompt ? 'stories' : 'notes');
      })
      .catch((e) => setErr(e.message));
    api.stories().then(setStories);
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(t);
      stopSpeaking();
      closeLive();
      recorder.current?.dispose();
    };
  }, [id]);

  // Speak new interviewer turns; scroll to bottom.
  const turns = view?.session.turns || [];
  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' });
    const last = [...turns].reverse().find((t) => t.who === 'interviewer' || t.who === 'coach');
    if (settings && last && last.id !== lastSpoken.current) {
      lastSpoken.current = last.id;
      readyAt.current = Date.now();
      // Thinking time is measured from when the question finishes being read aloud.
      if (speakOn && synthesisSupported && !view?.session.pausedAt) say(last.text, () => (readyAt.current = Date.now()));
    }
  }, [turns.length, !!settings]);

  // Debounced artifact autosave.
  const updateArt = (patch: Partial<Artifacts>) => {
    setArt((a) => {
      const next = { ...a, ...patch };
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => api.artifacts(id, patch).catch(() => {}), 700);
      return next;
    });
  };
  const flushArt = async () => {
    clearTimeout(saveTimer.current);
    const { lastRun, ...rest } = art;
    await api.artifacts(id, rest).catch(() => {});
  };

  const s = view?.session;
  const elapsed = s ? activeMs(s, now) / 1000 : 0;
  const budget = s ? s.durationMin * 60 : 0;
  const paused = !!s?.pausedAt;
  const current = view?.current;
  const canAnswer = s && (s.phase === 'question' || s.phase === 'closing');

  const act = async (label: string, fn: () => Promise<SessionView>) => {
    setThinking(label);
    setErr('');
    try {
      const v = await fn();
      setView(v);
      if (v.session.status === 'completed') {
        refresh();
        go(`/review/${id}`);
      }
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setThinking(null);
    }
  };

  // ── Voice: browser speech-to-text for the live draft + a WAV recording for delivery analysis.
  const listening = rec.listening || recording;
  const startVoice = async () => {
    stopSpeaking();
    setCheckTerms(false);
    if (rec.supported) rec.start();
    if (recordingSupported) {
      try {
        if (!recorder.current) recorder.current = new AnswerRecorder();
        await recorder.current.start(readyAt.current);
        setRecording(true);
        setRecErr('');
      } catch (e: any) {
        setRecErr(`Recording unavailable (${e.message || e}). Delivery feedback will be limited; transcription still works.`);
      }
    }
  };
  const stopVoice = async () => {
    rec.stop();
    recorder.current?.pause();
    setRecording(false);
    if (recorder.current?.hasAudio) {
      setHasRecording(true);
      setCheckTerms(true);
      // No browser speech recognition (e.g. Safari/Firefox): let Whisper fill the draft.
      if (!rec.supported && whisperOn) await whisperDraft();
    }
  };
  // ── Pause (coaching only): the server keeps the pause, so it survives a reload.
  const pause = () => {
    stopSpeaking();
    if (listening) stopVoice();
    savedDraft.current = draft;
    act('Pausing…', async () => { await flushArt(); return api.pauseSession(id, draft); });
  };
  const resume = () =>
    act('Resuming…', async () => {
      const v = await api.resumeSession(id);
      // Leave the break out of typing time and thinking time too.
      const gap = s?.pausedAt ? Date.now() - s.pausedAt : 0;
      if (typingStart.current) typingStart.current = Math.min(Date.now(), typingStart.current + gap);
      readyAt.current = Math.min(Date.now(), readyAt.current + gap);
      return v;
    });
  // The last spoken words can reach the draft just after pausing; save those too.
  useEffect(() => {
    if (!paused || draft === savedDraft.current) return;
    savedDraft.current = draft;
    api.pauseSession(id, draft).catch((e) => setErr(e.message));
  }, [paused, draft]);

  const uploadRecording = async () => {
    const r = recorder.current;
    if (!r?.hasAudio) return undefined;
    if (uploaded.current && Math.abs(uploaded.current.seconds - r.seconds) < 0.01) return uploaded.current.audioId;
    const { audioId } = await api.uploadAudio(id, r.wav());
    uploaded.current = { audioId, seconds: r.seconds };
    return audioId;
  };
  const whisperDraft = async () => {
    setWhisperBusy(true);
    setErr('');
    try {
      const audioId = await uploadRecording();
      if (!audioId) return;
      const res = await api.transcribe(id, audioId);
      if (res.status === 'done' && res.text) {
        setDraft(res.text);
        setUsedVoice(true);
      } else setErr('Whisper could not transcribe this recording' + (res.error ? `: ${res.error}` : '.'));
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setWhisperBusy(false);
    }
  };

  const submit = async () => {
    if (!draft.trim() || paused) return;
    if (listening) await stopVoice();
    let audioId: string | undefined;
    let metrics;
    if (recorder.current?.hasAudio) {
      try {
        metrics = recorder.current.metrics();
        audioId = await uploadRecording();
      } catch (e: any) {
        setRecErr('Could not save the recording: ' + e.message);
      }
    }
    recorder.current?.dispose();
    recorder.current = null;
    uploaded.current = null;
    setHasRecording(false);
    setCheckTerms(false);
    const voiceSec = metrics ? metrics.recordedSec : rec.takeDuration();
    rec.takeDuration();
    const durationSec = usedVoice && voiceSec ? Math.round(voiceSec) : typingStart.current ? Math.round((Date.now() - typingStart.current) / 1000) : undefined;
    await flushArt();
    const text = draft;
    await act(s?.mode === 'coaching' ? 'Coach is reading your answer…' : 'Interviewer is thinking…', () =>
      api.answer(id, { text, durationSec, viaVoice: usedVoice, storyId: storyId || undefined, audioId, metrics }),
    );
    setDraft('');
    setUsedVoice(false);
    typingStart.current = 0;
  };

  const runTests = async () => {
    if (!view?.problem) return;
    setRunning(true);
    try {
      const language = art.language || view.problem.languages[0] || 'java';
      const r = await api.runCode({ sessionId: id, problemId: view.problem.id, code: art.code || '', language });
      setArt((a) => ({ ...a, lastRun: r, codeByLang: { ...(a.codeByLang || {}), [language]: a.code } }));
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setRunning(false);
    }
  };

  const tabs = useMemo(() => {
    if (!view) return [];
    const t: [string, string][] = [];
    if (view.problem) t.push(['code', 'Code editor']);
    if (view.session.round === 'system_design') t.push(['design', 'Design notes'], ['sketch', 'Sketch']);
    if (view.brief) t.push(['brief', 'Brief & notes']);
    if (['project', 'behavioral', 'recruiter', 'technical', 'system_design'].includes(view.session.round)) t.push(['stories', 'Story bank']);
    t.push(['notes', 'Scratch notes']);
    return t;
  }, [view?.session.id]);

  const lang: Language = art.language || view?.problem?.languages[0] || 'java';
  const switchLang = (next: Language) => {
    if (!view?.problem || next === lang) return;
    const codeByLang = { ...(art.codeByLang || {}), [lang]: art.code };
    updateArt({ language: next, code: codeByLang[next] ?? view.problem.starters[next] ?? '', codeByLang });
  };

  if (err && !view) return <div className="page"><div className="notice bad">{err}</div></div>;
  if (!view || !s) return <div className="page muted">Loading…</div>;

  const story = stories.find((x) => x.id === storyId);

  return (
    <>
      <div className="roombar">
        <strong>{roundLabel(s)}</strong>
        <span className="muted">{roleLabel(s)}</span>
        <span className={`badge ${s.mode === 'mock' ? 'accent' : 'info'}`}>{s.mode === 'mock' ? 'Mock' : 'Coaching'}</span>
        {s.isRetest && <span className="badge warn">Fresh retest — no hints</span>}
        {s.retryOf && <span className="badge info">Retry of an earlier answer</span>}
        {s.format === 'drill' && !s.isRetest && <span className="badge">15-min drill</span>}
        {s.demo && <span className="badge warn">Demo interviewer</span>}
        {s.fresh && <span className="badge info" title="Questions generated for this session">Fresh questions</span>}
        {s.company && <span className="badge">{s.company}</span>}
        <span className="muted">Question {Math.min(s.qIndex + 1, s.plan.length)} of {s.plan.length}</span>
        <span className="spacer" />
        <span className={`timer ${elapsed > budget ? 'over' : ''}`}>{fmt(elapsed)} / {fmt(budget)}</span>
        {s.mode === 'coaching' && canAnswer && (
          <button className="small" onClick={paused ? resume : pause} disabled={!!thinking}>{paused ? '▶ Resume' : '⏸ Pause'}</button>
        )}
        {synthesisSupported && (
          <button className="small ghost" onClick={() => { setSpeakOn(!speakOn); if (speakOn) stopSpeaking(); }} title="Read questions aloud">
            {speakOn ? '🔊 Voice on' : '🔇 Voice off'}
          </button>
        )}
        {!confirmEnd ? (
          <button className={s.phase === 'wrapup' ? 'primary' : ''} onClick={() => (s.phase === 'wrapup' ? act('Grading your round…', async () => { await flushArt(); return api.end(id); }) : setConfirmEnd(true))} disabled={!!thinking}>
            End round & get feedback
          </button>
        ) : (
          <span className="row">
            <small>End now? Unanswered questions are not graded.</small>
            <button className="primary small" onClick={() => { setConfirmEnd(false); act('Grading your round…', async () => { await flushArt(); return api.end(id); }); }}>Yes, end</button>
            <button className="small" onClick={() => setConfirmEnd(false)}>Keep going</button>
          </span>
        )}
      </div>

      <div className="room">
        <div className="card stack" style={{ gap: 0 }}>
          <div className="transcript" ref={scroller}>
            {turns.map((t) => <Message key={t.id} t={t} onReplay={() => say(t.text)} />)}
            {thinking && <div className="thinking">{thinking}</div>}
          </div>

          {current?.generated && <SourceLine g={current.generated} />}
          {canAnswer ? (
            <div className="composer">
              {paused && <div className="notice" style={{ marginBottom: 8 }}>Paused. The timer is stopped and your answer is saved. Press Resume to continue.</div>}
              {rec.error && !(recordingSupported && whisperOn && !rec.supported) && <div className="notice warn" style={{ marginBottom: 8 }}>{rec.error}</div>}
              {voiceProblem && speakOn && <div className="notice" style={{ marginBottom: 8 }}>Using your computer's voice for now: the natural voice had a problem ({voiceProblem}).</div>}
              {recErr && <div className="notice warn" style={{ marginBottom: 8 }}>{recErr}</div>}
              {checkTerms && !listening && (
                <div className="notice" style={{ marginBottom: 8 }}>
                  Check the transcript before submitting — speech recognition often mishears technical terms (e.g. “DV” for “DB”).
                  {whisperOn && ' Or re-transcribe with Whisper for a more accurate verbatim version.'}
                </div>
              )}
              <div className="row" style={{ marginBottom: 6 }}>
                {(rec.supported || (recordingSupported && whisperOn)) && (
                  <button className={listening ? 'rec' : ''} onClick={() => (listening ? stopVoice() : startVoice())} disabled={!!thinking || paused || whisperBusy}>
                    {listening ? '■ Stop — review my answer' : hasRecording ? '🎙 Continue speaking' : '🎙 Speak answer'}
                  </button>
                )}
                {hasRecording && !listening && whisperOn && (
                  <button className="small" onClick={whisperDraft} disabled={whisperBusy || !!thinking} title="Runs locally; takes about as long as the recording">
                    {whisperBusy ? 'Whisper is transcribing…' : 'Re-transcribe with Whisper'}
                  </button>
                )}
                {recording && <span className="badge bad">● REC</span>}
                {current?.storyPrompt && stories.length > 0 && (
                  <select value={storyId} onChange={(e) => setStoryId(e.target.value)} style={{ width: 'auto', maxWidth: 280 }} title="Tell the interviewer which saved story you are using">
                    <option value="">Using a story? (optional)</option>
                    {stories.map((st) => <option key={st.id} value={st.id}>{st.title}</option>)}
                  </select>
                )}
                <span className="spacer" />
                <small className="muted">{listening ? 'Listening… stop when you finish, then review.' : 'Edit before submitting. Ctrl/⌘+Enter submits.'}</small>
              </div>
              {listening && rec.supported && <div className="interim">{rec.interim || '…'}</div>}
              {listening && !rec.supported && <div className="interim">Recording… Whisper will transcribe when you stop.</div>}
              <textarea
                value={draft}
                placeholder={s.phase === 'closing' ? 'Your questions for the interviewer…' : 'Type your answer, or speak it and correct the transcript here before submitting.'}
                onChange={(e) => {
                  if (!typingStart.current) typingStart.current = Date.now();
                  setDraft(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit();
                }}
                disabled={!!thinking || paused}
              />
              <div className="row" style={{ marginTop: 8 }}>
                <button className="primary" onClick={submit} disabled={!!thinking || paused || !draft.trim()}>Submit answer</button>
                {s.mode === 'coaching' && s.phase === 'question' && (
                  <button onClick={() => act('Coach is preparing a hint…', () => api.hint(id))} disabled={!!thinking || paused}>
                    Hint ({s.hints.filter((h) => h.questionId === current?.id).length}/4)
                  </button>
                )}
                {s.phase === 'question' && (
                  <button className="ghost" onClick={() => act('Next question…', () => api.next(id))} disabled={!!thinking || paused}>
                    {s.qIndex + 1 >= s.plan.length ? 'Finish questions' : 'Next question →'}
                  </button>
                )}
                {s.phase === 'closing' && <button className="ghost" onClick={() => act('Grading your round…', async () => { await flushArt(); return api.end(id); })}>Skip & get feedback</button>}
                {draft && <small className="muted">{draft.split(/\s+/).filter(Boolean).length} words</small>}
              </div>
              {err && <div className="notice bad" style={{ marginTop: 8 }}>{err}</div>}
            </div>
          ) : (
            <div className="composer row">
              <button className="primary" onClick={() => act('Grading your round…', async () => { await flushArt(); return api.end(id); })} disabled={!!thinking}>End round & get feedback</button>
            </div>
          )}
        </div>

        <div className="card">
          <div className="tabs">
            {tabs.map(([k, l]) => (
              <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
            ))}
          </div>

          {tab === 'code' && view.problem && (
            <div className="stack" style={{ gap: '0.5rem' }}>
              <div className="row">
                <strong>{view.problem.title}</strong>
                <span className="spacer" />
                {view.problem.languages.length > 1 ? (
                  <select aria-label="Language" value={lang} onChange={(e) => switchLang(e.target.value as Language)} style={{ width: 'auto' }}>
                    {view.problem.languages.map((l) => <option key={l} value={l}>{LANGUAGE_LABELS[l]}</option>)}
                  </select>
                ) : (
                  <span className="badge">{LANGUAGE_LABELS[lang]}</span>
                )}
                <button className="small ghost" onClick={() => updateArt({ code: view.problem!.starters[lang] || '' })}>Reset to starter</button>
                <button className="primary small" onClick={runTests} disabled={running}>{running ? (lang === 'java' ? 'Compiling & running…' : 'Running…') : '▶ Run tests'}</button>
              </div>
              <CodeEditor key={lang} language={lang} value={art.code ?? view.problem.starters[lang] ?? ''} onChange={(code) => updateArt({ code })} />
              {art.lastRun && <RunOutput r={art.lastRun} />}
              <small className="muted">Talk through clarifications and approach in the answer box; the interviewer sees your code and test results.</small>
            </div>
          )}

          {tab === 'design' && <DesignSections value={art.design || {}} onChange={(design) => updateArt({ design })} />}
          {tab === 'sketch' && <SketchPad value={art.sketch || { boxes: [], edges: [] }} onChange={(sketch) => updateArt({ sketch })} />}

          {tab === 'brief' && view.brief && (
            <div className="stack" style={{ gap: '0.5rem' }}>
              <h3>{view.brief.title}</h3>
              <pre style={{ fontFamily: 'inherit', fontSize: '0.95rem' }}>{view.brief.text}</pre>
              <div className="row"><span className="badge info">{view.brief.personas.sponsor}</span><span className="badge accent">{view.brief.personas.eng}</span></div>
              <small className="muted">What you know so far: {view.brief.notes.join(' ')}</small>
              <label>Your notes (assumptions, questions, success metric, rollout)</label>
              <textarea rows={10} value={art.briefNotes || ''} onChange={(e) => updateArt({ briefNotes: e.target.value })} placeholder={'Open questions:\n- \nSuccess metric + baseline:\n- \nRollout phases:\n- '} />
            </div>
          )}

          {tab === 'stories' && (
            <div className="stack" style={{ gap: '0.5rem' }}>
              <select value={storyId} onChange={(e) => setStoryId(e.target.value)}>
                <option value="">Pick a story to review (and to tell the interviewer you are using it)</option>
                {stories.map((st) => <option key={st.id} value={st.id}>{st.title}</option>)}
              </select>
              {story ? (
                <div className="kv">
                  <div>Situation</div><div>{story.situation}</div>
                  <div>My responsibility</div><div>{story.responsibility}</div>
                  <div>Decision</div><div>{story.decision}</div>
                  <div>Trade-offs</div><div>{story.tradeoffs}</div>
                  <div>Outcome</div><div>{story.outcome}</div>
                  <div>Used before</div><div>{story.usedIn.length} time(s) — the interviewer will probe a different angle.</div>
                </div>
              ) : (
                <small className="muted">Stories are editable in the Story bank.</small>
              )}
            </div>
          )}

          {tab === 'notes' && <textarea rows={16} value={art.notes || ''} onChange={(e) => updateArt({ notes: e.target.value })} placeholder="Scratch notes (saved with the session)" />}
        </div>
      </div>
    </>
  );
}

export function Message({ t, onReplay }: { t: Turn; onReplay: () => void }) {
  const who =
    t.who === 'candidate' ? 'You' : t.who === 'coach' ? 'Coach' : t.who === 'system' ? '' : t.persona || 'Interviewer';
  return (
    <div className={`msg ${t.who} ${t.kind}`}>
      {who && (
        <div className="who">
          {who}
          {t.kind === 'followup' && <span className="badge">follow-up</span>}
          {t.hintKind && <span className="badge info">{t.hintKind}</span>}
          {t.viaVoice && <span className="badge">voice</span>}
          {t.durationSec ? <span className="muted">{Math.round(t.durationSec)}s</span> : null}
          {(t.who === 'interviewer' || t.who === 'coach') && synthesisSupported && (
            <button className="small ghost" style={{ padding: '0 0.3rem' }} onClick={onReplay} title="Read aloud">🔊</button>
          )}
        </div>
      )}
      <div className="text" style={{ whiteSpace: 'pre-wrap' }}><CodeText text={t.text} /></div>
    </div>
  );
}

export function SourceLine({ g }: { g: GeneratedMeta }) {
  return (
    <div className="source-line">
      <span className="badge info">{g.by === 'web' ? 'From recent interview reports' : g.by === 'jd' ? 'From your JD' : g.by === 'resume' ? 'From your resume' : g.by === 'notes' ? 'From your notes' : g.by === 'study' ? 'From the Study Hub' : g.by === 'custom' ? 'Your question' : 'AI-written'}</span>
      <small className="muted">{g.basis}</small>
      {g.urls.slice(0, 3).map((u, i) => (
        <a key={u} href={u} target="_blank" rel="noreferrer noopener"><small>source {i + 1}</small></a>
      ))}
    </div>
  );
}

export function RunOutput({ r }: { r: RunResult }) {
  return (
    <div className="card" style={{ boxShadow: 'none', padding: '0.6rem 0.8rem' }}>
      <div className="row" style={{ marginBottom: 4 }}>
        {r.compiled ? (
          <span className={`badge ${r.ok ? 'good' : 'bad'}`}>{r.passed}/{r.total} tests passed</span>
        ) : (
          <span className="badge bad">{r.language && r.language !== 'java' ? 'Did not run' : 'Did not compile'}</span>
        )}
        {r.language && <span className="badge">{LANGUAGE_LABELS[r.language]}</span>}
        <small className="muted">{new Date(r.ts).toLocaleTimeString()}</small>
      </div>
      <div className="run-out">
        {r.output.split('\n').slice(0, 40).map((l, i) => (
          <div key={i} className={l.startsWith('PASS') ? 'pass' : l.startsWith('FAIL') ? 'fail' : ''}>{l}</div>
        ))}
      </div>
    </div>
  );
}
