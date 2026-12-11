import { useEffect, useState } from 'react';
import { api, go, type PracticeNext, type ProgressView, type SessionSummary } from '../api';
import type { Role, RoundType, SelfStatus, Trends } from '../../shared/types';
import TrendsPanel from '../components/Trends';
import { ROLE_LABELS, ROUND_LABELS, STATUS_LABELS } from '../../shared/types';

const STATUSES: SelfStatus[] = ['needs_work', 'practicing', 'ready_for_retest', 'passed'];
const statusClass: Record<SelfStatus, string> = { needs_work: 'bad', practicing: 'warn', ready_for_retest: 'info', passed: 'good' };

export default function Progress({ tab = 'review' }: { tab?: 'review' | 'trends' }) {
  const [items, setItems] = useState<ProgressView[]>([]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [pn, setPn] = useState<PracticeNext | null>(null);
  const [role, setRole] = useState<Role | ''>('');
  const [round, setRound] = useState<RoundType | ''>('');
  const [status, setStatus] = useState<SelfStatus | ''>('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [trends, setTrends] = useState<Trends | null>(null);
  const [view, setView] = useState<'review' | 'trends'>(tab);

  const load = () => {
    api.progress().then(setItems);
    api.trends().then(setTrends);
    api.sessions().then(setSessions);
    api.practiceNext().then(setPn);
  };
  useEffect(load, []);

  const start = async (fn: () => Promise<{ session: { id: string } }>) => {
    setBusy(true);
    setErr('');
    try {
      const v = await fn();
      go(`/session/${v.session.id}`);
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  };

  const shown = items.filter((p) => (!role || p.role === role) && (!round || p.round === round) && (!status || p.status === status));
  const shownSessions = sessions.filter((s) => (!role || s.role === role) && (!round || s.round === round));
  const shownTrends = trends && {
    sessions: trends.sessions.filter((s) => (!role || s.role === role) && (!round || s.round === round)),
    skills: trends.skills,
  };
  const due = shown.filter((p) => p.due).sort((a, b) => (a.dueAt || 0) - (b.dueAt || 0));
  const later = shown.filter((p) => !p.due).sort((a, b) => (a.dueAt || 0) - (b.dueAt || 0));

  return (
    <div className="page stack">
      <div className="row">
        <h1 style={{ margin: 0 }}>My Progress</h1>
        <div className="seg">
          <button className={view === 'review' ? 'on' : ''} onClick={() => { setView('review'); history.replaceState(null, '', '#/progress'); }}>Review schedule</button>
          <button className={view === 'trends' ? 'on' : ''} onClick={() => { setView('trends'); history.replaceState(null, '', '#/progress/trends'); }}>Trends</button>
        </div>
        <span className="spacer" />
        <select value={role} onChange={(e) => setRole(e.target.value as Role)} style={{ width: 'auto' }}>
          <option value="">All roles</option>
          {(Object.keys(ROLE_LABELS) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
        </select>
        <select value={round} onChange={(e) => setRound(e.target.value as RoundType)} style={{ width: 'auto' }}>
          <option value="">All rounds</option>
          {(Object.keys(ROUND_LABELS) as RoundType[]).map((r) => <option key={r} value={r}>{ROUND_LABELS[r]}</option>)}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value as SelfStatus)} style={{ width: 'auto' }}>
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
        </select>
      </div>

      {view === 'trends' && shownTrends && <TrendsPanel sessions={shownTrends.sessions} skills={shownTrends.skills} />}

      {view === 'review' && pn && (
        <div className="card row">
          <div style={{ flex: 1, minWidth: 240 }}>
            <strong>Practice next:</strong> {pn.reason}
            <div><small className="muted">{pn.action === 'retest' ? 'Fresh-question retest, mock rules' : '15-minute coaching drill on a fresh question'} · {ROUND_LABELS[pn.round]}</small></div>
          </div>
          <button className="primary" disabled={busy} onClick={() => start(() => api.startPracticeNext())}>Practice next</button>
        </div>
      )}
      {err && <div className="notice bad">{err}</div>}

      {view === 'review' && !shown.length && (
        <div className="card muted">
          {items.length ? 'No items match these filters.' : 'No improvements yet. Finish a round and the feedback will create progress items here.'}
        </div>
      )}

      {view === 'review' && shown.length > 0 && (
        <>
          <h2 style={{ margin: '0.5rem 0 0' }}>Due now <span className="badge">{due.length}</span></h2>
          <p className="muted" style={{ margin: 0 }}>
            Spaced repetition: each independent pass pushes a skill's next review further out (1 → 3 → 7 → 14 → 30 → 60 days); a miss brings it back tomorrow. With an interview date set, gaps shrink so everything gets another look first.
          </p>
          {!due.length && <div className="card muted">Nothing is due. Come back on {later[0]?.dueAt ? new Date(later[0].dueAt).toLocaleDateString() : 'a later day'}.</div>}
          {due.map((p) => (
            <Item key={p.id} p={p} busy={busy} onChange={load} onStart={(kind) => start(() => api.startProgress(p.id, kind))} />
          ))}
          {later.length > 0 && <h2 style={{ margin: '0.5rem 0 0' }}>Scheduled later <span className="badge">{later.length}</span></h2>}
          {later.map((p) => (
            <Item key={p.id} p={p} busy={busy} onChange={load} onStart={(kind) => start(() => api.startProgress(p.id, kind))} />
          ))}
        </>
      )}

      {view === 'review' && <>
      <h2 style={{ marginTop: '1.5rem' }}>Session history</h2>
      <div className="card table-wrap">
        <table>
          <thead>
            <tr><th>Date</th><th>Role</th><th>Round</th><th>Type</th><th>Signal</th><th>Scores (T/R/C)</th><th>Hints</th><th></th></tr>
          </thead>
          <tbody>
            {shownSessions.map((s) => (
              <tr key={s.id}>
                <td>{new Date(s.startedAt).toLocaleDateString()} <small className="muted">{new Date(s.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small></td>
                <td>{ROLE_LABELS[s.role]}</td>
                <td>{ROUND_LABELS[s.round]}</td>
                <td>
                  {s.isRetest ? <span className="badge warn">retest</span> : s.format === 'drill' ? <span className="badge">drill</span> : <span className="badge">round</span>}{' '}
                  <span className="badge">{s.mode}</span> {s.loopId && <span className="badge info">loop</span>} {s.demo && <span className="badge warn">demo</span>}
                </td>
                <td>{s.signal || <span className="muted">{s.status}</span>}</td>
                <td>{s.scores ? s.scores.join(' / ') : '—'}</td>
                <td>{s.hints}</td>
                <td>{s.status === 'completed' ? <a href={`#/review/${s.id}`}>Review</a> : <a href={`#/session/${s.id}`}>Resume</a>}</td>
              </tr>
            ))}
            {!shownSessions.length && <tr><td colSpan={8} className="muted">No sessions yet.</td></tr>}
          </tbody>
        </table>
      </div>
      </>}
    </div>
  );
}

function Item({ p, busy, onChange, onStart }: { p: ProgressView; busy: boolean; onChange: () => void; onStart: (k: 'drill' | 'retest') => void }) {
  const [notes, setNotes] = useState(p.notes);
  const [saved, setSaved] = useState(false);
  const verifiedPasses = p.verified.filter((v) => v.passed && v.independent);
  const last = p.verified[p.verified.length - 1];

  const save = async (patch: Parameters<typeof api.updateProgress>[1]) => {
    await api.updateProgress(p.id, patch);
    setSaved(true);
    setTimeout(() => setSaved(false), 1200);
    onChange();
  };

  return (
    <div className="card">
      <div className="item-head">
        <h3 style={{ margin: 0 }}>{p.skillLabel}</h3>
        <span className="badge">{ROLE_LABELS[p.role]}</span>
        <span className="badge">{ROUND_LABELS[p.round]}</span>
        {p.due ? (
          <span className="badge warn">{p.recheckDue ? 'Re-check due' : 'Due for review'}</span>
        ) : (
          p.dueAt && <span className="badge">Next review {new Date(p.dueAt).toLocaleDateString()}</span>
        )}
        <span className="badge" title="Spaced-repetition box: goes up with each independent pass">Box {p.srBox ?? 0}/5</span>
        <span className="spacer" />
        <label style={{ margin: 0 }} htmlFor={`st-${p.id}`}>My status</label>
        <select id={`st-${p.id}`} value={p.status} onChange={(e) => save({ status: e.target.value as SelfStatus })} style={{ width: 'auto' }}>
          {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
        </select>
        <span className={`badge ${statusClass[p.status]}`}>self-assessed</span>
      </div>

      <div className="grid2" style={{ marginTop: '0.75rem' }}>
        <div className="kv">
          <div>Where I got stuck</div><div>{p.stuck}</div>
          <div>Latest feedback</div><div>{p.latestFeedback}</div>
          <div>Hint on latest?</div><div>{p.latestUsedHint ? 'Yes — help was used' : 'No'}</div>
          <div>Next drill</div><div>{p.nextDrill}</div>
        </div>
        <div>
          <div className="section-title" style={{ marginTop: 0 }}>Verified evidence</div>
          {verifiedPasses.length ? (
            <div className="notice good">
              Passed independently {verifiedPasses.length}× — last {new Date(verifiedPasses[verifiedPasses.length - 1].ts).toLocaleDateString()} ({verifiedPasses[verifiedPasses.length - 1].source === 'ai' ? 'AI-verified' : 'demo-verified'}, fresh question, no hints)
            </div>
          ) : (
            <div className="notice warn">No verified independent pass yet.</div>
          )}
          {p.verified.length > 0 && (
            <ul style={{ paddingLeft: '1.1rem', margin: '0.5rem 0', fontSize: '0.88rem' }}>
              {p.verified.slice(-4).reverse().map((v, i) => (
                <li key={i}>
                  {new Date(v.ts).toLocaleDateString()}: {v.passed ? (v.independent ? 'passed, independent' : 'met rubric with help') : 'not passed'}{' '}
                  <a href={`#/review/${v.sessionId}`}>review</a>
                  {v.evidence && <div className="muted">{v.evidence}</div>}
                </li>
              ))}
            </ul>
          )}
          {last && !last.passed && <small className="muted">Last attempt did not meet the rubric.</small>}
        </div>
      </div>

      <details style={{ marginTop: '0.6rem' }}>
        <summary>Original question and answer · latest attempt</summary>
        <p style={{ marginTop: 8 }}><strong>Question:</strong> {p.originalQuestion}</p>
        <div className="section-title">Original answer / code</div>
        <pre>{p.originalAnswer}</pre>
        <div className="section-title">Latest attempt</div>
        <pre>{p.latestAttempt}</pre>
      </details>

      <div className="field" style={{ marginTop: '0.6rem' }}>
        <label htmlFor={`n-${p.id}`}>My notes {saved && <span className="badge good">saved</span>}</label>
        <textarea id={`n-${p.id}`} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== p.notes && save({ notes })} placeholder="What I'll do differently next time…" />
      </div>

      <div className="row">
        <button className="small" disabled={busy} onClick={() => onStart('drill')}>Drill (coaching)</button>
        <button className="small primary" disabled={busy || !p.freshAvailable} onClick={() => onStart('retest')} title={p.freshAvailable ? '' : 'No unused question left for this skill'}>
          Fresh retest (no hints)
        </button>
        {!p.freshAvailable && <small className="muted">All questions for this skill have been used. Turn on Claude to generate a new one.</small>}
        <span className="spacer" />
        <button className="small ghost danger" onClick={() => api.deleteProgress(p.id).then(onChange)}>Delete</button>
      </div>
    </div>
  );
}
