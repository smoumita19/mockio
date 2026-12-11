import { Fragment, useEffect, useState } from 'react';
import { api, go, type SessionView } from '../api';
import type { Loop, ProgressItem, ScoreDim } from '../../shared/types';
import { LANGUAGE_LABELS, ROLE_LABELS, ROUND_LABELS } from '../../shared/types';
import { RunOutput } from './Room';
import { DESIGN_SECTIONS } from '../components/DesignPad';

function Dim({ name, d }: { name: string; d: ScoreDim }) {
  return (
    <div className="card" style={{ boxShadow: 'none' }}>
      <div className="row"><strong>{name}</strong><span className="spacer" /><span className="score">{d.score}<small className="muted">/4</small></span></div>
      <div className="dots">{'●'.repeat(d.score)}{'○'.repeat(4 - d.score)}</div>
      <small>{d.why}</small>
    </div>
  );
}

export default function Review({ id }: { id: string }) {
  const [view, setView] = useState<SessionView | null>(null);
  const [loop, setLoop] = useState<Loop | null>(null);
  const [items, setItems] = useState<ProgressItem[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.session(id).then(async (v) => {
      if (v.session.status !== 'completed') return go(`/session/${id}`);
      setView(v);
      if (v.session.loopId) api.loops().then((ls) => setLoop(ls.find((l) => l.id === v.session.loopId) || null));
      api.progress().then(setItems);
    }).catch((e) => setErr(e.message));
  }, [id]);

  if (err) return <div className="page"><div className="notice bad">{err}</div></div>;
  if (!view) return <div className="page muted">Loading…</div>;
  const s = view.session;
  const f = s.feedback!;
  const nextRound = loop?.rounds.findIndex((r) => r.status === 'pending' || r.status === 'in_progress') ?? -1;
  const signalClass = f.signal === 'Strong hire' ? 'good' : f.signal === 'Lean hire' ? 'accent' : f.signal === 'Lean no hire' ? 'warn' : 'bad';
  const itemFor = (skill: string) => items.find((p) => p.role === s.role && p.skill === skill);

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
        <h1 style={{ margin: 0 }}>{ROUND_LABELS[s.round]} — feedback</h1>
        <span className={`badge ${signalClass}`} style={{ fontSize: '0.9rem' }}>{f.signal}</span>
        <span className="badge">{s.mode}</span>
        <span className={`badge ${f.source === 'ai' ? 'good' : 'warn'}`}>{f.source === 'ai' ? 'Graded by Claude' : 'Demo grading (keyword rubric)'}</span>
        <span className="spacer" />
        <small className="muted">{ROLE_LABELS[s.role]} · {new Date(s.startedAt).toLocaleString()}</small>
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
        <p style={{ fontSize: '1.02rem' }}>{f.summary}</p>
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

      <div className="card">
        <h2>Top {f.improvements.length || ''} improvement{f.improvements.length === 1 ? '' : 's'}</h2>
        {!f.improvements.length && <p className="muted">No major gaps found against the rubric for this round.</p>}
        <div className="stack">
          {f.improvements.map((imp, i) => {
            const item = itemFor(imp.skill);
            return (
              <div key={i} className="card" style={{ boxShadow: 'none' }}>
                <div className="row"><span className="badge accent">{imp.skillLabel}</span></div>
                <p style={{ marginTop: 6 }}><strong>What was missing:</strong> {imp.missing}</p>
                <div className="quote">{imp.quote}</div>
                <p><strong>Retry / drill:</strong> {imp.drill}</p>
                {item && (
                  <div className="row">
                    <button className="small primary" disabled={busy} onClick={() => startItem(item.id, 'drill')}>Drill now (coaching, fresh question)</button>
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
        <h2>Rubric evidence</h2>
        {f.perQuestion.map((q) => (
          <div key={q.questionId} style={{ marginBottom: '1rem' }}>
            <p><strong>{q.prompt.length > 220 ? q.prompt.slice(0, 217) + '…' : q.prompt}</strong></p>
            <ul className="points">
              {q.points.map((p, i) => (
                <li key={i}>
                  <span className={p.met ? 'met' : 'miss'}>{p.met ? '✓' : '✗'}</span>
                  <span>{p.label}</span>
                  <span className={p.met ? '' : 'muted'}>{p.met ? `“${p.evidence}”` : p.evidence}</span>
                </li>
              ))}
            </ul>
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
                <div style={{ whiteSpace: 'pre-wrap' }}>{t.text}</div>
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
