import { Fragment, useEffect, useState } from 'react';
import { api, go, type SessionView } from '../api';
import CodeText from '../components/CodeText';
import type { Loop, ProgressItem, QuestionResult, ScoreDim, Session } from '../../shared/types';
import { LANGUAGE_LABELS, roleLabel, ROUND_LABELS, roundLabel } from '../../shared/types';
import { RunOutput } from './Room';
import { DESIGN_SECTIONS } from '../components/DesignPad';

function Dim({ name, d }: { name: string; d: ScoreDim }) {
  return (
    <div className="card" style={{ boxShadow: 'none' }}>
      <div className="row"><strong>{name}</strong><span className="spacer" /><span className="score">{d.score}<small className="muted">/4</small></span></div>
      <div className="dots">{'●'.repeat(d.score)}{'○'.repeat(4 - d.score)}</div>
      <small><CodeText text={d.why} /></small>
    </div>
  );
}

export default function Review({ id }: { id: string }) {
  const [view, setView] = useState<SessionView | null>(null);
  const [loop, setLoop] = useState<Loop | null>(null);
  const [items, setItems] = useState<ProgressItem[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [before, setBefore] = useState<Session | null>(null);
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [saveNote, setSaveNote] = useState('');

  useEffect(() => {
    api.session(id).then(async (v) => {
      if (v.session.status !== 'completed') return go(`/session/${id}`);
      setView(v);
      if (v.session.retryOf) api.session(v.session.retryOf.sessionId).then((o) => setBefore(o.session)).catch(() => {});
      if (v.session.loopId) api.loops().then((ls) => setLoop(ls.find((l) => l.id === v.session.loopId) || null));
      api.progress().then(setItems);
      api.savedFromSession(id).then(setSaved).catch(() => {});
    }).catch((e) => setErr(e.message));
  }, [id]);

  if (err) return <div className="page"><div className="notice bad">{err}</div></div>;
  if (!view) return <div className="page muted">Loading…</div>;
  const s = view.session;
  const f = s.feedback!;
  const nextRound = loop?.rounds.findIndex((r) => r.status === 'pending' || r.status === 'in_progress') ?? -1;
  const signalClass = f.signal === 'Strong hire' ? 'good' : f.signal === 'Lean hire' ? 'accent' : f.signal === 'Lean no hire' ? 'warn' : 'bad';
  const itemFor = (skill: string) => items.find((p) => f.createdProgressIds.includes(p.id) && p.skill === skill) || items.find((p) => p.role === s.role && p.skill === skill);

  const studyId = (questionId: string) => view.questions.find((q) => q.id === questionId)?.generated?.studyId;

  const saveToStudy = async (questionIds?: string[]) => {
    setBusy(true);
    setErr('');
    try {
      const r = await api.saveToStudy(id, questionIds);
      setSaved(r.saved);
      setSaveNote(r.added ? `Saved ${r.added} question${r.added === 1 ? '' : 's'} to the Study Hub under "Mock interview questions".` : 'Nothing new to save: these are already in the Study Hub, or have no model answer.');
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const retry = async (questionId: string) => {
    setBusy(true);
    try {
      const v = await api.retry(id, questionId);
      go(`/session/${v.session.id}`);
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  };

  const startItem = async (itemId: string, kind: 'drill' | 'retest') => {
    setBusy(true);
    try {
      const v = await api.startProgress(itemId, kind);
      go(`/session/${v.session.id}`);
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  };

  return (
    <div className="page stack">
      <div className="row">
        <h1 style={{ margin: 0 }}>{roundLabel(s)} — feedback</h1>
        <span className={`badge ${signalClass}`} style={{ fontSize: '0.9rem' }}>{f.signal}</span>
        <span className="badge">{s.mode}</span>
        <span className={`badge ${f.source === 'ai' ? 'good' : 'warn'}`}>{f.source === 'ai' ? 'Graded by AI' : 'Demo grading (keyword rubric)'}</span>
        <span className="spacer" />
        <small className="muted">{roleLabel(s)} · {new Date(s.startedAt).toLocaleString()}</small>
      </div>

      {f.partial && (
        <div className="notice warn">
          <strong>Partial round:</strong> you answered {f.partial.answered} of {f.partial.total} questions, so the verdict is provisional. Unanswered questions were not graded.
        </div>
      )}

      {f.retestOutcome && (
        <div className={`notice ${f.retestOutcome.passed && f.retestOutcome.independent ? 'good' : 'warn'}`}>
          <strong>
            {f.retestOutcome.passed && f.retestOutcome.independent
              ? `Verified independent pass${f.source === 'demo' ? ' (demo-verified)' : ' (AI-verified)'}: `
              : f.retestOutcome.passed
                ? 'Met the rubric, but with help — not an independent pass: '
                : 'Not passed yet: '}
          </strong>
          {f.retestOutcome.reason} Recorded on <a href="#/progress">My Progress</a>. Your self-assessed status is unchanged — update it yourself.
        </div>
      )}

      {loop && (
        <div className="card row">
          <span>Interview loop: {loop.rounds.filter((r) => r.status === 'done').length}/{loop.rounds.filter((r) => r.status !== 'skipped').length} rounds done.</span>
          <span className="spacer" />
          {nextRound >= 0 ? (
            <button className="primary" disabled={busy} onClick={async () => { setBusy(true); const v = await api.continueLoop(loop.id); go(`/session/${v.session.id}`); }}>
              Continue loop: {ROUND_LABELS[loop.rounds[nextRound].round]} →
            </button>
          ) : (
            <span className="badge good">Loop complete</span>
          )}
        </div>
      )}

      <div className="card">
        <p style={{ fontSize: '1.02rem' }}><CodeText text={f.summary} /></p>
        <div className="scores">
          <Dim name="Technical accuracy" d={f.technical} />
          <Dim name="Reasoning" d={f.reasoning} />
          <Dim name="Clarity" d={f.clarity} />
          {f.delivery?.score && <Dim name="Spoken delivery" d={f.delivery.score} />}
        </div>
        <div className="row" style={{ marginTop: '0.75rem' }}>
          <small><strong>Help used:</strong> {f.helpSummary}</small>
          <span className="spacer" />
          <button
            className="small ghost"
            disabled={busy}
            title="Grade this session again with the current grader"
            onClick={async () => {
              setBusy(true);
              setErr('');
              try {
                setView(await api.regrade(id));
                api.progress().then(setItems);
              } catch (e: any) {
                setErr(e.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Re-grading…' : 'Re-grade'}
          </button>
        </div>
      </div>

      {s.retryOf && before?.feedback && <RetryComparison before={before} after={s} questionId={s.retryOf.questionId} />}

      {!!f.nextActions?.length && (
        <div className="card next-actions">
          <h2>Next time, do this</h2>
          <ol>
            {f.nextActions.map((a, i) => <li key={i}><CodeText text={a} /></li>)}
          </ol>
        </div>
      )}

      <div className="card">
        <h2>How to improve: top {f.improvements.length || ''} gap{f.improvements.length === 1 ? '' : 's'}</h2>
        {!f.improvements.length && <p className="muted">No major gaps found against the rubric for this round.</p>}
        <div className="stack">
          {f.improvements.map((imp, i) => {
            const item = itemFor(imp.skill);
            return (
              <div key={i} className="card" style={{ boxShadow: 'none' }}>
                <div className="row"><span className="badge accent">{imp.skillLabel}</span></div>
                <div className="section-title">What you said</div>
                <div className="quote">{imp.quote}</div>
                <div className="section-title">What was missing</div>
                <p style={{ margin: 0 }}><CodeText text={imp.missing} /></p>
                {!!imp.steps?.length && (
                  <>
                    <div className="section-title">How to fix it</div>
                    <ol className="steps">{imp.steps.map((st, j) => <li key={j}><CodeText text={st} /></li>)}</ol>
                  </>
                )}
                {imp.example && (
                  <>
                    <div className="section-title">Say it like this</div>
                    <div className="say-it"><CodeText text={imp.example} /></div>
                  </>
                )}
                <div className="section-title">Practise it</div>
                <p style={{ marginTop: 0 }}><CodeText text={imp.drill} /></p>
                {s.plan.includes(imp.questionId) && (
                  <div className="row" style={{ marginBottom: 6 }}>
                    <button className="small primary" disabled={busy} onClick={() => retry(imp.questionId)}>Retry this question now</button>
                    <small className="muted">Same question, mock rules — you'll see a before/after comparison.</small>
                  </div>
                )}
                {item && (
                  <div className="row">
                    <button className="small" disabled={busy} onClick={() => startItem(item.id, 'drill')}>Drill now (coaching, fresh question)</button>
                    <button className="small" disabled={busy} onClick={() => startItem(item.id, 'retest')}>Fresh retest (no hints)</button>
                    <a href="#/progress" className="small">Saved to My Progress</a>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="card">
        <div className="row">
          <h2 style={{ margin: 0 }}>Question by question</h2>
          <span className="spacer" />
          {f.perQuestion.some((q) => q.modelAnswer && !saved[q.questionId]) && (
            <button className="small" disabled={busy} title="Save every question with its model answer to the Study Hub" onClick={() => saveToStudy()}>Save all to Study Hub</button>
          )}
        </div>
        {saveNote && <div className="notice good" style={{ marginTop: 8 }}>{saveNote} <a href="#/study">Open Study Hub</a></div>}
        {f.perQuestion.map((q, qi) => (
          <div key={q.questionId} className="qblock">
            <div className="row" style={{ alignItems: 'flex-start' }}>
              <p style={{ margin: 0, flex: 1 }}><strong>{qi + 1}. {q.prompt}</strong></p>
              {studyId(q.questionId) && <a className="btn small" href={`#/study/${studyId(q.questionId)}`}>Study this</a>}
              {saved[q.questionId]
                ? !studyId(q.questionId) && <a className="btn small" href={`#/study/${saved[q.questionId]}`}>Saved ✓ Open</a>
                : q.modelAnswer && <button className="small" disabled={busy} onClick={() => saveToStudy([q.questionId])}>Save to Study Hub</button>}
              <button className="small" disabled={busy} onClick={() => retry(q.questionId)}>Retry</button>
            </div>
            {q.wentWell && <p className="went-well">✓ <strong>Went well:</strong> <CodeText text={q.wentWell} /></p>}
            <div className="section-title">Rubric</div>
            <ul className="points">
              {q.points.map((p, i) => (
                <li key={i}>
                  <span className={p.met ? 'met' : 'miss'}>{p.met ? '✓' : '✗'}</span>
                  <span>{p.label}</span>
                  <span className={p.met ? '' : 'muted'}><CodeText text={p.met ? `“${p.evidence}”` : p.evidence} /></span>
                </li>
              ))}
            </ul>
            {q.modelAnswer && (
              <details className="model" open={qi === 0}>
                <summary>{q.modelAnswerSource === 'outline' ? 'What a strong answer covers (reference outline)' : 'Model answer — how a strong candidate would say it'}</summary>
                <div className="model-body"><CodeText text={q.modelAnswer} /></div>
              </details>
            )}
            {!!q.followupAnswers?.length && (
              <details className="model">
                <summary>Model answers to the follow-ups you were asked ({q.followupAnswers.length})</summary>
                {q.followupAnswers.map((fa, i) => (
                  <div key={i} className="model-body">
                    <div className="muted" style={{ marginBottom: 4 }}>Interviewer: “<CodeText text={fa.question} />”</div>
                    <CodeText text={fa.answer} />
                  </div>
                ))}
              </details>
            )}
          </div>
        ))}
        {!f.perQuestion.length && <p className="muted">No answers were recorded.</p>}
      </div>

      {f.delivery && (
        <div className="card">
          <h2>How you sounded</h2>
          <ul>
            {f.delivery.notes.map((n, i) => <li key={i}>{n}</li>)}
          </ul>
          <div className="stack" style={{ marginTop: '0.5rem' }}>
            {f.delivery.answers.map((a, i) => (
              <div key={a.turnId} className="card" style={{ boxShadow: 'none' }}>
                <div className="row">
                  <strong>Answer {i + 1}</strong>
                  <span className="badge">{a.durationSec}s</span>
                  {a.wpm !== undefined && <span className={`badge ${a.wpm < 105 || a.wpm > 180 ? 'warn' : 'good'}`}>{a.wpm} wpm</span>}
                  {a.fillersPerMin !== undefined && <span className={`badge ${a.fillersPerMin > 5 ? 'warn' : 'good'}`}>{a.fillerCount} fillers ({a.fillersPerMin}/min)</span>}
                  {a.thinkingSec !== undefined && <span className={`badge ${a.thinkingSec > 8 ? 'warn' : ''}`}>{a.thinkingSec}s before speaking</span>}
                  {a.longPauses > 0 && <span className="badge warn">{a.longPauses} long pause(s)</span>}
                  {a.pitchVarSemitones !== undefined && <span className={`badge ${a.pitchVarSemitones < 1.8 ? 'warn' : 'good'}`}>pitch ±{a.pitchVarSemitones} st</span>}
                  {a.trailingOff && <span className="badge warn">trailed off</span>}
                </div>
                <audio controls preload="none" src={`/api/audio/${s.id}/${a.audioId}`} style={{ width: '100%', marginTop: 8 }} />
                {a.whisperText ? (
                  <details>
                    <summary>Verbatim transcript (Whisper, fillers kept)</summary>
                    <p style={{ marginTop: 6 }}>{a.whisperText}</p>
                  </details>
                ) : (
                  <small className="muted">No verbatim transcript (Whisper not available for this answer).</small>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {(f.pacing.length > 0 || f.interviewerQuestions) && (
        <div className="card">
          <h2>Pacing and closing</h2>
          <ul>
            {f.pacing.map((p, i) => <li key={i}>{p}</li>)}
            {f.interviewerQuestions && <li>{f.interviewerQuestions}</li>}
          </ul>
        </div>
      )}

      {(s.artifacts.code || s.artifacts.design || s.artifacts.briefNotes || s.artifacts.notes || s.artifacts.sketch?.boxes.length) && (
        <div className="card">
          <h2>Your work</h2>
          {s.artifacts.code && (
            <>
              <div className="section-title">Code{s.artifacts.language ? ` (${LANGUAGE_LABELS[s.artifacts.language]})` : ""}</div>
              <pre>{s.artifacts.code}</pre>
              {s.artifacts.lastRun ? <RunOutput r={s.artifacts.lastRun} /> : <small className="muted">Tests were not run.</small>}
            </>
          )}
          {s.artifacts.design && Object.values(s.artifacts.design).some(Boolean) && (
            <>
              <div className="section-title">Design notes</div>
              <div className="kv">
                {DESIGN_SECTIONS.filter(([k]) => s.artifacts.design![k]).map(([k, label]) => (
                  <Fragment key={k}><div>{label}</div><div style={{ whiteSpace: 'pre-wrap' }}>{s.artifacts.design![k]}</div></Fragment>
                ))}
              </div>
            </>
          )}
          {!!s.artifacts.sketch?.boxes.length && (
            <>
              <div className="section-title">Sketch</div>
              <p>{s.artifacts.sketch.boxes.map((b) => b.label).join(' · ')}{s.artifacts.sketch.edges.length ? ` — ${s.artifacts.sketch.edges.map((e) => `${s.artifacts.sketch!.boxes.find((b) => b.id === e.from)?.label} → ${s.artifacts.sketch!.boxes.find((b) => b.id === e.to)?.label}`).join(', ')}` : ''}</p>
            </>
          )}
          {s.artifacts.briefNotes && (<><div className="section-title">Brief notes</div><pre style={{ fontFamily: 'inherit' }}>{s.artifacts.briefNotes}</pre></>)}
          {s.artifacts.notes && (<><div className="section-title">Scratch notes</div><pre style={{ fontFamily: 'inherit' }}>{s.artifacts.notes}</pre></>)}
        </div>
      )}

      <div className="card">
        <details>
          <summary>Full transcript ({s.turns.filter((t) => t.who === 'candidate').length} answers, {s.hints.length} hints)</summary>
          <div className="stack" style={{ marginTop: '0.6rem', gap: '0.4rem' }}>
            {s.turns.map((t) => (
              <div key={t.id}>
                <small className="muted"><strong>{t.who === 'candidate' ? 'You' : t.who === 'coach' ? `Coach${t.hintKind ? ` (${t.hintKind})` : ''}` : t.persona || (t.who === 'system' ? 'System' : 'Interviewer')}</strong></small>
                <div style={{ whiteSpace: 'pre-wrap' }}><CodeText text={t.text} /></div>
              </div>
            ))}
          </div>
        </details>
      </div>

      <div className="row">
        <button className="primary" onClick={() => go('/')}>Practice again</button>
        <button onClick={() => go('/progress')}>My Progress</button>
      </div>
    </div>
  );
}

/** Before/after for an immediate retry of one question. */
function RetryComparison({ before, after, questionId }: { before: Session; after: Session; questionId: string }) {
  const pick = (x: Session): QuestionResult | undefined => x.feedback?.perQuestion.find((q) => q.questionId === questionId);
  const b = pick(before);
  const a = pick(after);
  if (!b || !a) return null;
  const met = (q: QuestionResult) => q.points.filter((p) => p.met).length;
  const gained = a.points.filter((p) => p.met && !b.points.find((x) => x.skill === p.skill)?.met);
  const lost = a.points.filter((p) => !p.met && b.points.find((x) => x.skill === p.skill)?.met);
  const dims: [string, number, number][] = [
    ['Technical', before.feedback!.technical.score, after.feedback!.technical.score],
    ['Reasoning', before.feedback!.reasoning.score, after.feedback!.reasoning.score],
    ['Clarity', before.feedback!.clarity.score, after.feedback!.clarity.score],
  ];
  const better = met(a) > met(b);
  return (
    <div className={`card notice ${better ? 'good' : met(a) === met(b) ? 'info' : 'warn'}`}>
      <h2 style={{ marginTop: 0 }}>Retry: before → after</h2>
      <p style={{ marginTop: 0 }}>
        Rubric points met: <strong>{met(b)}/{b.points.length} → {met(a)}/{a.points.length}</strong>{' · '}
        {dims.map(([n, x, y]) => (
          <span key={n} style={{ marginRight: 10 }}>{n} {x} → <strong>{y}</strong>{y > x ? ' ▲' : y < x ? ' ▼' : ''}</span>
        ))}
      </p>
      {gained.length > 0 && <p style={{ margin: '4px 0' }}>✓ Now covered: {gained.map((p) => p.label).join(', ')}</p>}
      {lost.length > 0 && <p style={{ margin: '4px 0' }}>✗ Covered last time but missed now: {lost.map((p) => p.label).join(', ')}</p>}
      {!gained.length && !lost.length && <p style={{ margin: '4px 0' }}>Same rubric points as last time — check “How to fix it” below for the specific missing piece.</p>}
      <small><a href={`#/review/${before.id}`}>See the original attempt</a></small>
    </div>
  );
}
