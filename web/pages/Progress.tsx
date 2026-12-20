import { useEffect, useState } from 'react';
import { api, go, type PracticeNext, type ProgressView, type SessionSummary } from '../api';
import type { Role, RoundType, SelfStatus, Trends } from '../../shared/types';
import Segmented from '../components/Segmented';
import TrendsPanel from '../components/Trends';
import { roleLabel, ROLE_LABELS, ROUND_LABELS, roundLabel, STATUS_LABELS } from '../../shared/types';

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
  const [all, setAll] = useState(false);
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
        <h1 style={{ margin: 0 }}>Progress</h1>
        <Segmented<typeof view> label="View" options={[['review', 'Skills to review'], ['trends', 'Trends']]} value={view}
          onChange={(v) => { setView(v); history.replaceState(null, '', v === 'trends' ? '#/progress/trends' : '#/progress'); }} />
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
            <div><small className="muted">{pn.action === 'retest' ? 'Fresh-question retest, mock rules' : '15-minute coaching drill on a fresh question'} · {roundLabel(pn)}</small></div>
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
          <p className="muted" style={{ margin: 0 }}>Skills you pass come back after 1, 3, 7, 14, 30 and 60 days, or sooner if you have an interview date. Open one to see what went wrong.</p>
          {!due.length && <div className="card muted">Nothing is due. Come back on {later[0]?.dueAt ? new Date(later[0].dueAt).toLocaleDateString() : 'a later day'}.</div>}
          <div className="skill-list">{due.map((p) => (
            <Item key={p.id} p={p} busy={busy} onChange={load} onStart={(kind) => start(() => api.startProgress(p.id, kind))} />
          ))}</div>
          {later.length > 0 && (
            <details className="later">
              <summary>Scheduled later ({later.length})</summary>
              <div className="skill-list">{later.map((p) => (
                <Item key={p.id} p={p} busy={busy} onChange={load} onStart={(kind) => start(() => api.startProgress(p.id, kind))} />
              ))}</div>
            </details>
          )}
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
            {(all ? shownSessions : shownSessions.slice(0, 10)).map((s) => (
              <tr key={s.id}>
                <td>{new Date(s.startedAt).toLocaleDateString()} <small className="muted">{new Date(s.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small></td>
                <td>{roleLabel(s)}</td>
                <td>{roundLabel(s)}</td>
                <td>
                  {s.isRetest ? <span className="badge warn">retest</span> : s.format === 'drill' ? <span className="badge">drill</span> : <span className="badge">round</span>}{' '}
                  <span className="badge">{s.mode}</span> {s.loopId && <span className="badge info">loop</span>} {s.demo && <span className="badge warn">demo</span>}
                </td>
                <td>{s.signal || <span className="muted">{s.stale ? 'abandoned?' : s.status}</span>}</td>
                <td>{s.scores ? s.scores.join(' / ') : '—'}</td>
                <td>{s.hints}</td>
                <td>
                  <span className="row" style={{ gap: '0.75rem', flexWrap: 'nowrap' }}>
                    {s.status === 'completed' ? <a href={`#/review/${s.id}`}>Review</a> : <a href={`#/session/${s.id}`}>Continue</a>}
                    <button className="small ghost danger" title={s.status === 'completed' ? 'Delete this session' : 'Stop this session and delete it'}
                      onClick={() => confirm(s.status === 'completed' ? 'Delete this session and its feedback?' : 'Stop this unfinished session and delete it?') && api.deleteSession(s.id).then(load)}>
                      {s.status === 'completed' ? 'Delete' : 'Stop & delete'}
                    </button>
                  </span>
                </td>
              </tr>
            ))}
            {!shownSessions.length && <tr><td colSpan={8} className="muted">No sessions yet.</td></tr>}
          </tbody>
        </table>
      </div>
      {!all && shownSessions.length > 10 && <div><button onClick={() => setAll(true)}>Show all {shownSessions.length} sessions</button></div>}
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
    <details className="card skill">
      <summary>
        <strong>{p.skillLabel}</strong>
        <span className="muted">{roleLabel(p)} · {roundLabel(p)}</span>
        <span className="spacer" />
        {p.due ? (
          <span className="badge warn">{p.recheckDue ? 'Check again' : 'Due'}</span>
        ) : (
          p.dueAt && <span className="badge">{new Date(p.dueAt).toLocaleDateString()}</span>
        )}
        <span className={`badge ${statusClass[p.status]}`}>{STATUS_LABELS[p.status]}</span>
      </summary>
      <div className="row" style={{ marginTop: '0.75rem' }}>
        <label style={{ margin: 0 }} htmlFor={`st-${p.id}`}>My own rating</label>
        <select id={`st-${p.id}`} value={p.status} onChange={(e) => save({ status: e.target.value as SelfStatus })} style={{ width: 'auto' }}>
          {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
        </select>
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
        <button className="small primary" disabled={busy || !p.freshAvailable} onClick={() => onStart('retest')} title={p.freshAvailable ? '' : 'This skill has no unused question, or its notes were deleted'}>
          Fresh retest (no hints)
        </button>
        {!p.freshAvailable && <small className="muted">{p.skill === 'notes-knowledge' ? 'The notes this came from were deleted.' : p.skill === 'study-knowledge' ? 'The Study Hub questions this came from were removed.' : 'All questions for this skill have been used. Connect an AI provider to get new ones.'}</small>}
        <span className="spacer" />
        <button className="small ghost danger" onClick={() => api.deleteProgress(p.id).then(onChange)}>Delete</button>
      </div>
    </details>
  );
}
