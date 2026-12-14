import { useEffect, useState } from 'react';
import { api, go, type LoopSuggestion, type NoteFolderSummary, type PracticeNext, type ReviewQueue, type SessionSummary } from '../api';
import { useApp } from '../main';
import type { CustomRole, Loop, LoopRound, Mode, Profile, Resume, Role, RoundType } from '../../shared/types';
import { LEVEL_LABELS, ROLE_LABELS, ROLE_ROUNDS, ROLES, ROUND_LABELS, roleLabel, roundLabel } from '../../shared/types';
import CustomRoleEditor from '../components/CustomRoleEditor';

const BLURBS: Record<Exclude<Role, 'custom'>, string> = {
  fresher: 'Programming basics, OOP, data structures, SQL, web basics, easy coding, college projects',
  backend: 'Java, Spring Boot, REST, SQL/PostgreSQL, concurrency, transactions, reliability',
  sde2: 'DSA (Java, Python or JavaScript), implementation, debugging, testing, system design, ownership',
  ai: 'LLMs, RAG, agents and tools, evaluation, AI safety, cost and latency, AI system design',
  fde: 'Practical coding, auth & integrations, customer discovery, rollout, stakeholders',
};

type Format = 'drill' | 'round' | 'loop';

// Rounds the AI can write fresh questions for (customer rounds use built-in briefs).
const GENERATABLE: RoundType[] = ['recruiter', 'coding', 'technical', 'system_design', 'project', 'behavioral'];

type Kind = 'job' | 'resume' | 'notes' | 'drill';
const KINDS: Kind[] = ['job', 'resume', 'notes', 'drill'];
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** `kind` and `folderId` come from the address, for links that open one kind of practice. */
export default function Home({ kind: wantedKind, folderId }: { kind?: string; folderId?: string }) {
  const [kind, setKind] = useState<Kind>(KINDS.includes(wantedKind as Kind) ? (wantedKind as Kind) : 'job');
  const [resume, setResume] = useState<Resume | null | undefined>(undefined);
  const [folders, setFolders] = useState<NoteFolderSummary[] | null>(null);
  const [folder, setFolder] = useState(folderId || '');
  const [notesMode, setNotesMode] = useState<'quiz' | 'interview'>(folderId ? 'interview' : 'quiz');
  const { settings, refresh, ai } = useApp();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [profileId, setProfileId] = useState('general');
  const [company, setCompany] = useState('');
  const [fresh, setFresh] = useState(false);
  const [suggestion, setSuggestion] = useState<LoopSuggestion | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [rq, setRq] = useState<ReviewQueue | null>(null);
  const [role, setRole] = useState<Role>('backend');
  const [customRole, setCustomRole] = useState<CustomRole | undefined>();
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
      setCustomRole(settings.customRole);
      setJd(settings.jd || '');
      setDate(settings.interviewDate || '');
      setProfileId(settings.profileId || 'general');
      setCompany(settings.company || '');
      setFresh(!!settings.freshQuestions);
    }
  }, [settings?.role, settings?.customRole?.title, settings?.jd, settings?.interviewDate, settings?.profileId, settings?.company, settings?.freshQuestions]);
  useEffect(() => {
    api.profiles().then(setProfiles);
  }, []);

  useEffect(() => {
    api.defaultLoop(role).then(setLoopRounds);
    if (!ROLE_ROUNDS[role].includes(round)) setRound('technical');
    if (!ROLE_ROUNDS[role].includes(addRound)) setAddRound('coding');
  }, [role, settings?.customRole?.title, settings?.customRole?.level]);

  const load = () => {
    api.loops().then(setLoops);
    api.sessions().then((s) => setActive(s.filter((x) => x.status === 'active')));
    api.practiceNext().then(setPn).catch(() => {});
    api.reviewQueue().then(setRq).catch(() => {});
    api.resume().then(setResume).catch(() => setResume(null));
    api.noteFolders().then((f) => {
      const ready = f.filter((x) => x.terms > 0);
      setFolders(ready);
      // Open on the folder with the most to review, unless a link chose one.
      setFolder((cur) => (ready.some((x) => x.id === cur) ? cur : [...ready].sort((a, b) => b.due - a.due)[0]?.id || ''));
    }).catch(() => setFolders([]));
  };
  useEffect(load, []);

  const noRole = role === 'custom' && !customRole?.title.trim();
  const written = role === 'custom' && format !== 'loop' && ['technical', 'system_design', 'project'].includes(round);
  const context = { role, ...(role === 'custom' ? { customRole } : {}), jd, interviewDate: date, profileId, company, freshQuestions: fresh };
  const aiOn = ai?.active === 'ai';
  const freshApplies = aiOn && fresh && (format === 'loop' || GENERATABLE.includes(round));
  const extras = { profileId, company: company.trim() || undefined, fresh: aiOn && fresh };

  const suggest = async () => {
    setSuggesting(true);
    setErr('');
    try {
      await api.saveSettings(context);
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

  const startSource = async (source: { kind: 'resume' } | { kind: 'notes'; folderId: string }) => {
    setBusy(true);
    setErr('');
    try {
      await api.saveSettings({ role, ...(role === 'custom' ? { customRole } : {}) });
      const v = await api.start({ role, round: source.kind === 'resume' ? 'project' : 'technical', format: format === 'drill' ? 'drill' : 'round', mode, jd: jd || undefined, interviewDate: date || undefined, source, ...extras });
      go(`/session/${v.session.id}`);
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
  const dueTerms = folders?.reduce((n, f) => n + f.due, 0) || 0;
  const resumeReady = !!resume?.confirmed && resume.entries.length > 0;
  const options = [profileId !== 'general' && profiles.find((p) => p.id === profileId)?.label, company.trim(), jd.trim() && 'job description', date && `interview on ${date}`, aiOn && fresh && 'fresh questions'].filter(Boolean);

  const lengthAndMode = (loop: boolean) => (
    <div className="grid2">
      <div className="field">
        <label>Length</label>
        <div className="seg">
          {((loop ? ['drill', 'round', 'loop'] : ['drill', 'round']) as Format[]).map((f) => {
            const on = format === f || (!loop && f === 'round' && format === 'loop');
            return (
              <button key={f} className={on ? 'on' : ''} aria-pressed={on} onClick={() => setFormat(f)}>
                {f === 'drill' ? 'Short (15 min)' : f === 'round' ? (loop ? 'Full round' : 'Full (40 min)') : 'Several rounds'}
              </button>
            );
          })}
        </div>
      </div>
      <div className="field">
        <label>Mode</label>
        <div className="seg">
          <button className={mode === 'mock' ? 'on' : ''} aria-pressed={mode === 'mock'} onClick={() => setMode('mock')}>Mock</button>
          <button className={mode === 'coaching' ? 'on' : ''} aria-pressed={mode === 'coaching'} onClick={() => setMode('coaching')}>Coaching</button>
        </div>
        <small className="muted" style={{ display: 'block', marginTop: 4 }}>{mode === 'mock' ? 'Like the real thing: no help, feedback at the end.' : 'Ask for hints as you go.'}</small>
      </div>
    </div>
  );

  /** A compact role choice, for interviews where the role only sets the level. */
  const roleSelect = (
    <>
      <div className="field">
        <label htmlFor="role">Role</label>
        <select id="role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
          {ROLES.map((r) => <option key={r} value={r}>{r === 'custom' && customRole?.title ? customRole.title : ROLE_LABELS[r]}</option>)}
        </select>
        <small className="muted" style={{ display: 'block', marginTop: 4 }}>Sets how hard the questions and the grading are.</small>
      </div>
      {role === 'custom' && <CustomRoleEditor value={customRole} onChange={setCustomRole} />}
    </>
  );

  return (
    <div className="page stack">
      {(activeLoops.length > 0 || active.filter((a) => !a.loopId).length > 0) && (
        <div className="card">
          <h2>Continue where you left off</h2>
          <div className="stack">
            {activeLoops.map((l) => (
              <LoopRow key={l.id} loop={l} onChange={load} />
            ))}
            {active
              .filter((a) => !a.loopId)
              .map((a) => (
                <div className="row" key={a.id}>
                  <span className="badge accent">{roundLabel(a)}</span>
                  <span>{roleLabel(a)}</span>
                  <small>{a.format === 'drill' ? '15-min drill' : 'full round'} · {a.mode} · started {new Date(a.startedAt).toLocaleString()}</small>
                  <span className="spacer" />
                  <button className="small primary" onClick={() => go(`/session/${a.id}`)}>Continue</button>
                  <button className="small ghost danger" onClick={() => api.deleteSession(a.id).then(load)}>Discard</button>
                </div>
              ))}
          </div>
        </div>
      )}

      <h1 style={{ margin: 0 }}>What do you want to practice?</h1>
      <div className="choice kinds">
        <button className={kind === 'job' ? 'on' : ''} aria-pressed={kind === 'job'} onClick={() => setKind('job')}>
          <strong>Job interview</strong>
          <small className="muted">A real interview round for your role</small>
        </button>
        <button className={kind === 'resume' ? 'on' : ''} aria-pressed={kind === 'resume'} onClick={() => setKind('resume')}>
          <strong>Resume interview</strong>
          <small className="muted">Questions about your own jobs and projects</small>
        </button>
        <button className={kind === 'notes' ? 'on' : ''} aria-pressed={kind === 'notes'} onClick={() => setKind('notes')}>
          <strong>My notes</strong>
          <small className="muted">A quiz or interview from your PDFs</small>
          {dueTerms > 0 && <span className="badge warn">{plural(dueTerms, 'term')} to review</span>}
        </button>
        <button className={kind === 'drill' ? 'on' : ''} aria-pressed={kind === 'drill'} onClick={() => setKind('drill')}>
          <strong>Quick drill</strong>
          <small className="muted">15 minutes on your weakest skill</small>
          {!!rq?.dueNow && <span className="badge warn">{plural(rq.dueNow, 'skill')} to review</span>}
        </button>
      </div>

      {err && <div className="notice bad" role="alert">{err}</div>}

      {kind === 'job' && <div className="card">
        <div className="field">
          <label>Role</label>
          <div className="choice roles">
            {ROLES.map((r) => (
              <button key={r} className={role === r ? 'on' : ''} aria-pressed={role === r} onClick={() => setRole(r)}>
                <strong>{r === 'custom' && customRole?.title ? customRole.title : ROLE_LABELS[r]}</strong>
                <small className="muted">
                  {r !== 'custom' ? BLURBS[r] : customRole?.title ? `${LEVEL_LABELS[customRole.level].split(' (')[0]}${customRole.skills.length ? ` · ${customRole.skills.slice(0, 6).join(', ')}` : ''}` : 'Any other job: taken from your resume, or typed in'}
                </small>
              </button>
            ))}
          </div>
          {role === 'custom' && <CustomRoleEditor value={customRole} onChange={setCustomRole} />}
        </div>

        {format !== 'loop' ? (
          <div className="field">
            <label>Round</label>
            <div className="seg">
              {ROLE_ROUNDS[role].map((r) => (
                <button key={r} className={round === r ? 'on' : ''} onClick={() => setRound(r)}>{ROUND_LABELS[r]}</button>
              ))}
            </div>
          </div>
        ) : (
          <div className="field">
            <label>Rounds (do them in separate sittings; your place is saved)</label>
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
                  {ROLE_ROUNDS[role].map((r) => <option key={r} value={r}>{ROUND_LABELS[r]}</option>)}
                </select>
                <button className="small" onClick={() => setLoopRounds([...loopRounds, addRound])}>Add round</button>
              </div>
            </div>
          </div>
        )}

        {lengthAndMode(true)}

        <details className="more">
          <summary>More options{options.length ? <span className="muted">: {options.join(', ')}</span> : ''}</summary>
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

          <div className="grid2" style={{ marginTop: '0.6rem' }}>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="jd">Job description (optional)</label>
              <textarea id="jd" value={jd} onChange={(e) => setJd(e.target.value)} placeholder="Paste the job description to tailor coverage and difficulty…" rows={5} />
            </div>
            <div className="field">
              <label htmlFor="jd-date">Interview date (optional)</label>
              <input id="jd-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="field" style={{ alignSelf: 'end' }}>
              <div className="row">
                <button onClick={saveContext}>Save as my target interview</button>
                <button onClick={suggest} disabled={suggesting || noRole || jd.trim().length < 40} title="Plan the rounds this company most likely runs">
                  {suggesting ? 'Reading the JD…' : 'Plan the rounds from this job description'}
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

        <button className="primary" disabled={busy || noRole || (format === 'loop' && !loopRounds.length)} onClick={start}>
          {busy ? (freshApplies ? 'Finding fresh questions… (up to 2 min)' : written && aiOn ? 'Writing questions for your role… (up to a minute)' : 'Starting…') : format === 'loop' ? 'Start first round' : 'Start interview'}
        </button>
      </div>}

      {kind === 'resume' && <div className="card">
        {resume === undefined ? <p className="muted">Loading…</p> : !resumeReady ? (
          <>
            <h2>{resume ? 'Finish your resume first' : 'Add your resume first'}</h2>
            <p className="muted">{resume ? 'Check the details on the My profile page and save them. They need at least one job or project.' : 'Upload it once, and the interviewer will ask about your real jobs and projects.'}</p>
            <a className="btn btn-primary" href="#/profile">{resume ? 'Check my resume' : 'Add my resume'}</a>
          </>
        ) : (
          <>
            <p style={{ marginTop: 0 }}>The interviewer has read your resume and asks what you built, why, and how you know it worked.</p>
            {roleSelect}
            {lengthAndMode(false)}
            <button className="primary" disabled={busy || noRole} onClick={() => startSource({ kind: 'resume' })}>{busy ? (aiOn ? 'Reading your resume and writing questions…' : 'Starting…') : 'Start interview'}</button>
          </>
        )}
      </div>}

      {kind === 'notes' && <div className="card">
        {!folders ? <p className="muted">Loading…</p> : !folders.length ? (
          <>
            <h2>Add some notes first</h2>
            <p className="muted">Upload PDFs you are studying, and practice with questions made from them.</p>
            <a className="btn btn-primary" href="#/notes">Add notes</a>
          </>
        ) : (
          <>
            <div className="grid2">
              <div className="field">
                <label htmlFor="folder">Notes</label>
                <select id="folder" value={folder} onChange={(e) => setFolder(e.target.value)}>
                  {folders.map((f) => <option key={f.id} value={f.id}>{f.name} ({plural(f.terms, 'term')}{f.due ? `, ${f.due} to review` : ''})</option>)}
                </select>
              </div>
              <div className="field">
                <label>Practice as</label>
                <div className="seg">
                  <button className={notesMode === 'quiz' ? 'on' : ''} aria-pressed={notesMode === 'quiz'} onClick={() => setNotesMode('quiz')}>Quiz</button>
                  <button className={notesMode === 'interview' ? 'on' : ''} aria-pressed={notesMode === 'interview'} onClick={() => setNotesMode('interview')}>Mock interview</button>
                </div>
                <small className="muted" style={{ display: 'block', marginTop: 4 }}>{notesMode === 'quiz' ? 'Multiple choice and short answers, checked one at a time.' : 'Explain the topics aloud, with follow-up questions.'}</small>
              </div>
            </div>
            {notesMode === 'quiz' ? (
              <a className="btn btn-primary" href={`#/notes/${folder}/quiz`}>Open quiz</a>
            ) : (
              <>
                {roleSelect}
                {lengthAndMode(false)}
                <button className="primary" disabled={busy || noRole} onClick={() => startSource({ kind: 'notes', folderId: folder })}>{busy ? (aiOn ? 'Writing questions from your notes…' : 'Starting…') : 'Start interview'}</button>
              </>
            )}
          </>
        )}
      </div>}

      {kind === 'drill' && <div className="card">
        <h2>{pn?.item ? pn.item.skillLabel : 'Find your weak spots'}</h2>
        <p style={{ marginTop: 0 }}>{pn ? pn.reason : 'Loading…'}</p>
        {pn && <p className="muted">{pn.action === 'retest' ? 'A new question with no hints, to check that you have it' : pn.action === 'drill' ? 'A new question, with hints if you need them' : 'One question to start with'} · {roleLabel(pn)} · {roundLabel(pn)}</p>}
        <div className="row">
          <button className="primary" disabled={busy || !pn} onClick={startNext}>{busy ? 'Starting…' : 'Start drill'}</button>
          {!!rq?.items.length && <a className="btn ghost" href="#/progress">See all skills</a>}
        </div>
      </div>}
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
        <strong>Interview loop — {roleLabel(loop)}</strong>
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
          {next >= 0 && loop.rounds[next].status === 'in_progress' ? 'Continue' : 'Start'} round {next + 1}: {next >= 0 ? ROUND_LABELS[loop.rounds[next].round] : ''}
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
