import { useEffect, useState } from 'react';
import { api, go, type LoopSuggestion, type PracticeNext, type ReviewQueue, type SessionSummary } from '../api';
import { useApp } from '../main';
import type { Loop, LoopRound, Mode, Profile, Role, RoundType } from '../../shared/types';
import { ROLE_LABELS, ROUND_LABELS } from '../../shared/types';

const ROLES: { id: Role; blurb: string }[] = [
  { id: 'backend', blurb: 'Java, Spring Boot, REST, SQL/PostgreSQL, concurrency, transactions, reliability' },
  { id: 'sde2', blurb: 'DSA (Java, Python or JavaScript), implementation, debugging, testing, system design, ownership' },
  { id: 'fde', blurb: 'Practical coding, auth & integrations, customer discovery, rollout, stakeholders' },
];

const ROUNDS_FOR: Record<Role, RoundType[]> = {
  backend: ['recruiter', 'coding', 'technical', 'system_design', 'project', 'behavioral'],
  sde2: ['recruiter', 'coding', 'technical', 'system_design', 'project', 'behavioral'],
  fde: ['recruiter', 'coding', 'technical', 'customer', 'system_design', 'project', 'behavioral'],
};

type Format = 'drill' | 'round' | 'loop';

// Rounds the AI can write fresh questions for (customer rounds use built-in briefs).
const GENERATABLE: RoundType[] = ['recruiter', 'coding', 'technical', 'system_design', 'project', 'behavioral'];

export default function Home() {
  const { settings, refresh, ai } = useApp();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [profileId, setProfileId] = useState('general');
  const [company, setCompany] = useState('');
  const [fresh, setFresh] = useState(false);
  const [suggestion, setSuggestion] = useState<LoopSuggestion | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [rq, setRq] = useState<ReviewQueue | null>(null);
  const [role, setRole] = useState<Role>('backend');
  const [format, setFormat] = useState<Format>('round');
  const [round, setRound] = useState<RoundType>('technical');
  const [mode, setMode] = useState<Mode>('mock');
  const [jd, setJd] = useState('');
  const [date, setDate] = useState('');
  const [loopRounds, setLoopRounds] = useState<RoundType[]>([]);
  const [addRound, setAddRound] = useState<RoundType>('coding');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [loops, setLoops] = useState<Loop[]>([]);
  const [active, setActive] = useState<SessionSummary[]>([]);
  const [pn, setPn] = useState<PracticeNext | null>(null);

  useEffect(() => {
    if (settings) {
      if (settings.role) setRole(settings.role);
      setJd(settings.jd || '');
      setDate(settings.interviewDate || '');
      setProfileId(settings.profileId || 'general');
      setCompany(settings.company || '');
      setFresh(!!settings.freshQuestions);
    }
  }, [settings?.role, settings?.jd, settings?.interviewDate, settings?.profileId, settings?.company, settings?.freshQuestions]);
  useEffect(() => {
    api.profiles().then(setProfiles);
  }, []);

  useEffect(() => {
    api.defaultLoop(role).then(setLoopRounds);
    if (!ROUNDS_FOR[role].includes(round)) setRound('technical');
  }, [role]);

  const load = () => {
    api.loops().then(setLoops);
    api.sessions().then((s) => setActive(s.filter((x) => x.status === 'active')));
    api.practiceNext().then(setPn).catch(() => {});
    api.reviewQueue().then(setRq).catch(() => {});
  };
  useEffect(load, []);

  const context = { role, jd, interviewDate: date, profileId, company, freshQuestions: fresh };
  const aiOn = ai?.active === 'ai';
  const freshApplies = aiOn && fresh && (format === 'loop' || GENERATABLE.includes(round));
  const extras = { profileId, company: company.trim() || undefined, fresh: aiOn && fresh };

  const suggest = async () => {
    setSuggesting(true);
    setErr('');
    try {
      const sg = await api.suggestLoop(role, jd);
      setSuggestion(sg);
      setLoopRounds(sg.rounds);
      setProfileId(sg.profileId);
      if (sg.company && !company) setCompany(sg.company);
      setFormat('loop');
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSuggesting(false);
    }
  };

  const saveContext = async () => {
    await api.saveSettings(context);
    await refresh();
    api.practiceNext().then(setPn);
  };

  const start = async () => {
    setBusy(true);
    setErr('');
    try {
      await api.saveSettings(context);
      if (format === 'loop') {
        const loop = await api.createLoop({ role, mode, jd: jd || undefined, interviewDate: date || undefined, rounds: loopRounds, focusSkills: suggestion?.focusSkills, ...extras });
        const v = await api.continueLoop(loop.id);
        go(`/session/${v.session.id}`);
      } else {
        const v = await api.start({ role, round, format, mode, jd: jd || undefined, interviewDate: date || undefined, ...extras });
        go(`/session/${v.session.id}`);
      }
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  };

  const startNext = async () => {
    setBusy(true);
    try {
      const v = await api.startPracticeNext();
      go(`/session/${v.session.id}`);
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  };

  const move = (i: number, d: number) => {
    const r = [...loopRounds];
    const j = i + d;
    if (j < 0 || j >= r.length) return;
    [r[i], r[j]] = [r[j], r[i]];
    setLoopRounds(r);
  };

  const activeLoops = loops.filter((l) => l.status === 'active');

  return (
    <div className="page stack">
      {(activeLoops.length > 0 || active.filter((a) => !a.loopId).length > 0) && (
        <div className="card">
          <h2>Resume</h2>
          <div className="stack">
            {activeLoops.map((l) => (
              <LoopRow key={l.id} loop={l} onChange={load} />
            ))}
            {active
              .filter((a) => !a.loopId)
              .map((a) => (
                <div className="row" key={a.id}>
                  <span className="badge accent">{ROUND_LABELS[a.round]}</span>
                  <span>{ROLE_LABELS[a.role]}</span>
                  <small>{a.format === 'drill' ? '15-min drill' : 'full round'} · {a.mode} · started {new Date(a.startedAt).toLocaleString()}</small>
                  <span className="spacer" />
                  <button className="small primary" onClick={() => go(`/session/${a.id}`)}>Resume</button>
                  <button className="small ghost danger" onClick={() => api.deleteSession(a.id).then(load)}>Discard</button>
                </div>
              ))}
          </div>
        </div>
      )}

      <div className="hero">
        <div className="row" style={{ alignItems: 'flex-end', gap: '1rem' }}>
          <div style={{ flex: 1, minWidth: 260 }}>
            <small style={{ textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 700 }}>Practice next</small>
            <h1>{pn?.item ? pn.item.skillLabel : 'Find your weak spots'}</h1>
            <p>{pn ? pn.reason : 'Loading…'}</p>
            {rq && rq.items.length > 0 && (
              <div style={{ margin: '4px 0' }}>
                <span className={`badge ${rq.dueNow ? 'warn' : 'good'}`}>{rq.dueNow ? `${rq.dueNow} skill${rq.dueNow > 1 ? 's' : ''} due for review` : 'Nothing due'}</span>{' '}
                {rq.next && <small className="muted">Next: {rq.next.skillLabel} on {new Date(rq.next.at).toLocaleDateString()}</small>}
              </div>
            )}
            {pn && (
              <small>
                {pn.action === 'retest' ? 'Fresh-question retest (mock, no hints)' : pn.action === 'drill' ? '15-min coaching drill on a fresh question' : '15-min drill'} · {ROLE_LABELS[pn.role]} · {ROUND_LABELS[pn.round]}
              </small>
            )}
          </div>
          <div className="hero-actions">
            <button className="primary" disabled={busy || !pn} onClick={startNext}>Start 15-min drill →</button>
          </div>
        </div>
      </div>

      <div className="card">
        <h2>Start a practice session</h2>
        <div className="field">
          <label>Role</label>
          <div className="choice">
            {ROLES.map((r) => (
              <button key={r.id} className={role === r.id ? 'on' : ''} onClick={() => setRole(r.id)}>
                <strong>{ROLE_LABELS[r.id]}</strong>
                <small className="muted">{r.blurb}</small>
              </button>
            ))}
          </div>
        </div>

        <div className="grid2">
          <div className="field">
            <label>Format</label>
            <div className="seg">
              {(['drill', 'round', 'loop'] as Format[]).map((f) => (
                <button key={f} className={format === f ? 'on' : ''} onClick={() => setFormat(f)}>
                  {f === 'drill' ? '15-min drill' : f === 'round' ? 'Full round' : 'Interview loop'}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <label>Mode</label>
            <div className="seg">
              <button className={mode === 'mock' ? 'on' : ''} onClick={() => setMode('mock')}>Mock</button>
              <button className={mode === 'coaching' ? 'on' : ''} onClick={() => setMode('coaching')}>Coaching</button>
            </div>
            <small className="muted" style={{ display: 'block', marginTop: 4 }}>
              {mode === 'mock' ? 'Realistic: follow-ups, no help, feedback at the end.' : 'Ask for hints (nudge → pattern → strategy → explanation); help is recorded.'}
            </small>
          </div>
        </div>

        <div className="grid2">
          <div className="field">
            <label htmlFor="profile">Interview style</label>
            <select id="profile" value={profileId} onChange={(e) => setProfileId(e.target.value)}>
              {profiles.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
            <small className="muted" style={{ display: 'block', marginTop: 4 }}>{profiles.find((p) => p.id === profileId)?.blurb}</small>
          </div>
          <div className="field">
            <label htmlFor="company">Target company (optional)</label>
            <input id="company" value={company} onChange={(e) => setCompany(e.target.value)} placeholder="e.g. Stripe, Atlassian, a Series B fintech" maxLength={80} />
            <small className="muted" style={{ display: 'block', marginTop: 4 }}>Steers fresh questions and the interviewer's style. The app never pretends to be that company.</small>
          </div>
        </div>

        <div className="field">
          <label className="row" style={{ margin: 0, fontWeight: 500 }}>
            <input type="checkbox" style={{ width: 'auto' }} checked={fresh} disabled={!aiOn} onChange={(e) => setFresh(e.target.checked)} />
            Fresh questions: let the AI {settings?.useWebSearch === false || ai?.webSearch === false ? 'write' : 'search recent interview reports and write'} new questions{company.trim() ? ` for ${company.trim()}` : ''}{jd.trim() ? ' tailored to your JD' : ''}
          </label>
          <small className="muted" style={{ display: 'block', marginTop: 4 }}>
            {!aiOn
              ? 'Needs an AI provider (Settings); demo mode uses the built-in question bank.'
              : fresh && format !== 'loop' && !GENERATABLE.includes(round)
                ? 'Customer-simulation rounds use the built-in briefs, so this round will use the bank.'
                : 'Takes about 30 s to 2 min longer to start, and uses more of your plan. New questions are saved to your bank for later sessions.'}
          </small>
        </div>

        {format !== 'loop' ? (
          <div className="field">
            <label>Round</label>
            <div className="seg">
              {ROUNDS_FOR[role].map((r) => (
                <button key={r} className={round === r ? 'on' : ''} onClick={() => setRound(r)}>{ROUND_LABELS[r]}</button>
              ))}
            </div>
          </div>
        ) : (
          <div className="field">
            <label>Loop rounds (complete them across sessions; your place is saved)</label>
            <div className="loop-rounds">
              {loopRounds.map((r, i) => (
                <div className="loop-round" key={i}>
                  <span className="muted">{i + 1}.</span>
                  <span className="name">{ROUND_LABELS[r]}</span>
                  <button className="small ghost" aria-label="Move up" onClick={() => move(i, -1)}>↑</button>
                  <button className="small ghost" aria-label="Move down" onClick={() => move(i, 1)}>↓</button>
                  <button className="small ghost danger" onClick={() => setLoopRounds(loopRounds.filter((_, j) => j !== i))}>Remove</button>
                </div>
              ))}
              <div className="row">
                <select value={addRound} onChange={(e) => setAddRound(e.target.value as RoundType)} style={{ width: 'auto' }}>
                  {ROUNDS_FOR[role].map((r) => <option key={r} value={r}>{ROUND_LABELS[r]}</option>)}
                </select>
                <button className="small" onClick={() => setLoopRounds([...loopRounds, addRound])}>Add round</button>
              </div>
            </div>
          </div>
        )}

        <details style={{ marginBottom: '0.8rem' }} open={!!jd}>
          <summary>Target interview (optional): job description and date</summary>
          <div className="grid2" style={{ marginTop: '0.6rem' }}>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label>Job description</label>
              <textarea value={jd} onChange={(e) => setJd(e.target.value)} placeholder="Paste the job description to tailor coverage and difficulty…" rows={5} />
            </div>
            <div className="field">
              <label>Interview date</label>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="field" style={{ alignSelf: 'end' }}>
              <div className="row">
                <button onClick={saveContext}>Save as my target interview</button>
                <button onClick={suggest} disabled={suggesting || jd.trim().length < 40} title="Plan the rounds this company most likely runs">
                  {suggesting ? 'Reading the JD…' : 'Build a loop from this JD'}
                </button>
              </div>
            </div>
          </div>
          {suggestion && (
            <div className="notice info" style={{ marginTop: 6 }}>
              <strong>Suggested loop{suggestion.source === 'demo' ? ' (rule-based)' : ''}:</strong> {suggestion.summary}
              {suggestion.focusSkills.length > 0 && <div><small>Focus: {suggestion.focusSkills.join(', ')}</small></div>}
              <div><small>The rounds and interview style above were updated. Tick “Fresh questions” to have each round's questions written for this JD.</small></div>
            </div>
          )}
        </details>

        {err && <div className="notice bad" style={{ marginBottom: 8 }}>{err}</div>}
        <button className="primary" disabled={busy || (format === 'loop' && !loopRounds.length)} onClick={start}>
          {busy ? (freshApplies ? 'Finding fresh questions… (up to 2 min)' : 'Starting…') : format === 'loop' ? 'Start interview loop' : 'Start'}
        </button>
      </div>
    </div>
  );
}

function LoopRow({ loop, onChange }: { loop: Loop; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const next = loop.rounds.findIndex((r) => r.status === 'in_progress' || r.status === 'pending');
  const setRounds = async (rounds: LoopRound[]) => {
    await api.updateLoop(loop.id, { rounds });
    onChange();
  };
  const move = (i: number, d: number) => {
    const r = [...loop.rounds];
    const j = i + d;
    if (j < 0 || j >= r.length || r[i].status === 'done' || r[j].status === 'done') return;
    [r[i], r[j]] = [r[j], r[i]];
    setRounds(r);
  };
  return (
    <div className="card" style={{ boxShadow: 'none' }}>
      <div className="row" style={{ marginBottom: 8 }}>
        <strong>Interview loop — {ROLE_LABELS[loop.role]}</strong>
        <span className="badge">{loop.mode}</span>
        {loop.interviewDate && <span className="badge info">Interview {loop.interviewDate}</span>}
        <span className="spacer" />
        <button
          className="small primary"
          disabled={busy || next < 0}
          onClick={async () => {
            setBusy(true);
            const v = await api.continueLoop(loop.id);
            go(`/session/${v.session.id}`);
          }}
        >
          {next >= 0 && loop.rounds[next].status === 'in_progress' ? 'Resume' : 'Start'} round {next + 1}: {next >= 0 ? ROUND_LABELS[loop.rounds[next].round] : ''}
        </button>
        <button className="small ghost danger" onClick={() => api.deleteLoop(loop.id).then(onChange)}>Delete</button>
      </div>
      <div className="loop-rounds">
        {loop.rounds.map((r, i) => (
          <div key={i} className={`loop-round ${r.status === 'skipped' ? 'skipped' : ''}`}>
            <span className="muted">{i + 1}.</span>
            <span className="name">{ROUND_LABELS[r.round]}</span>
            <span className={`badge ${r.status === 'done' ? 'good' : r.status === 'in_progress' ? 'info' : ''}`}>{r.status.replace('_', ' ')}</span>
            {r.status === 'done' && r.sessionId && <a href={`#/review/${r.sessionId}`}>feedback</a>}
            {(r.status === 'pending' || r.status === 'skipped') && (
              <>
                <button className="small ghost" onClick={() => move(i, -1)}>↑</button>
                <button className="small ghost" onClick={() => move(i, 1)}>↓</button>
                <button className="small ghost" onClick={() => setRounds(loop.rounds.map((x, j) => (j === i ? { ...x, status: x.status === 'skipped' ? 'pending' : 'skipped' } : x)))}>
                  {r.status === 'skipped' ? 'Unskip' : 'Skip'}
                </button>
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
