import { useEffect, useState } from 'react';
import { api, go, type ResumeText } from '../api';
import { useApp } from '../appState';
import Stories from './Stories';
import type { Resume, ResumeEntry } from '../../shared/types';

const BLANK: Resume = { id: 'main', fileName: '', confirmed: false, headline: '', summary: '', skills: [], entries: [], education: [], updatedAt: 0 };

export default function ProfilePage({ tab }: { tab: 'resume' | 'stories' }) {
  return (
    <div className="page stack">
      <div>
        <h1>My profile</h1>
        <p className="muted">What the interviewer knows about you, and the stories you can tell.</p>
      </div>
      <nav className="tabs" style={{ marginBottom: 0 }} aria-label="My profile">
        <button className={tab === 'resume' ? 'on' : ''} aria-current={tab === 'resume' ? 'page' : undefined} onClick={() => go('/profile')}>Resume</button>
        <button className={tab === 'stories' ? 'on' : ''} aria-current={tab === 'stories' ? 'page' : undefined} onClick={() => go('/profile/stories')}>Story bank</button>
      </nav>
      {tab === 'stories' ? <Stories /> : <ResumeTab />}
    </div>
  );
}

function ResumeTab() {
  const [resume, setResume] = useState<Resume | null | undefined>(undefined);
  const [editing, setEditing] = useState<Resume | null>(null);
  const [preview, setPreview] = useState<ResumeText | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.resume().then(setResume).catch((e) => setError(e.message));
  }, []);

  const remove = async () => {
    if (!window.confirm('Delete your resume details from Mockio? Your stories and interviews are kept.')) return;
    try {
      await api.deleteResume();
      setResume(null);
      setEditing(null);
    } catch (e: any) {
      setError(e.message);
    }
  };

  const form = editing || (resume && !resume.confirmed ? resume : null);
  let body: React.ReactNode;
  if (resume === undefined) body = error ? null : <p className="muted">Loading…</p>;
  else if (preview)
    body = (
      <Preview
        value={preview}
        replacing={!!resume}
        onCancel={() => setPreview(null)}
        onDone={(r) => {
          setResume(r);
          setEditing(null);
          setPreview(null);
          window.scrollTo(0, 0);
        }}
      />
    );
  else if (form)
    body = (
      <ResumeForm
        key={`${form.updatedAt}`}
        value={form}
        onSaved={(r) => {
          setResume(r);
          setEditing(null);
          window.scrollTo(0, 0);
        }}
        onCancel={editing ? () => setEditing(null) : undefined}
        onDelete={resume ? remove : undefined}
      />
    );
  else if (resume) body = <ResumeView r={resume} onEdit={() => setEditing(resume)} onDelete={remove} onRead={setPreview} />;
  else
    body = (
      <div className="card stack">
        <div>
          <h2>Add your resume</h2>
          <p className="muted" style={{ margin: 0 }}>The interviewer will ask about your real jobs and projects.</p>
        </div>
        <Upload onRead={setPreview} />
        <button className="ghost small" style={{ alignSelf: 'center' }} onClick={() => setEditing(BLANK)}>No PDF? Fill it in yourself</button>
      </div>
    );

  return (
    <>
      {error && <div className="notice bad" role="alert">{error}</div>}
      {body}
      {!preview && !form && <OwnNotes />}
    </>
  );
}

// ── Step 1: choose a PDF ───────────────────────────────────────────────
function Upload({ onRead, compact }: { onRead: (t: ResumeText) => void; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const read = async (f?: File) => {
    if (!f || busy) return;
    setBusy(true);
    setError('');
    try {
      onRead(await api.readResume(f));
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
    }
  };
  const input = <input type="file" accept="application/pdf,.pdf" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; read(f); }} />;
  return (
    <>
      {compact ? (
        <label className="btn small file-btn">{busy ? 'Reading…' : 'Upload a new resume'}{input}</label>
      ) : (
        <label
          className={`dropzone ${dragging ? 'on' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); read(e.dataTransfer.files[0]); }}
        >
          {input}
          <strong>{busy ? 'Reading your resume…' : 'Choose your resume (PDF) or drop it here'}</strong>
          <small>It is read on this computer. You check the text before anything goes to the AI.</small>
        </label>
      )}
      {error && <div className="notice bad" role="alert">{error}</div>}
    </>
  );
}

// ── Step 2: check the text that will be sent ───────────────────────────
function Preview({ value, replacing, onCancel, onDone }: { value: ResumeText; replacing: boolean; onCancel: () => void; onDone: (r: Resume) => void }) {
  const { ai } = useApp();
  const [text, setText] = useState(value.text);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = async () => {
    if (replacing && !window.confirm('Replace your current resume details, including any corrections you made?')) return;
    setBusy(true);
    setError('');
    try {
      onDone(await api.extractResume(value.fileName, text));
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
    }
  };
  return (
    <div className="card stack">
      <div>
        <h2>Check what will be sent to the AI</h2>
        <p className="muted" style={{ margin: 0 }}>
          This is the text of {value.fileName}. {value.removed.length ? `Already removed: ${value.removed.join(', ')}.` : 'No contact details were found to remove.'} Delete anything else you want to keep private, such as your name or address.
        </p>
      </div>
      {value.unclear && <div className="notice warn">Some of this scan was hard to read. Correct any mistakes below.</div>}
      <textarea aria-label="Resume text" rows={18} value={text} disabled={busy} onChange={(e) => setText(e.target.value)} />
      {error && <div className="notice bad" role="alert">{error}</div>}
      {ai?.active === 'demo' && <div className="notice warn">Reading a resume needs an AI provider. <a href="#/settings">Connect one in Settings</a>, or go back and fill in your profile yourself.</div>}
      <div className="row">
        <button className="primary" disabled={busy || ai?.active !== 'ai'} onClick={send}>
          {busy ? 'Finding your jobs and projects… (usually under a minute)' : `Send to ${ai?.provider === 'claude-cli' || ai?.provider === 'anthropic' ? 'Claude' : ai?.model || 'the AI'}`}
        </button>
        <button className="ghost" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

// ── Step 3: check what was found ───────────────────────────────────────
const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);
const commas = (s: string) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
type Draft = { id: string; kind: ResumeEntry['kind']; title: string; org: string; dates: string; skills: string; points: string; toCheck?: string[] };
const toDraft = (e: ResumeEntry): Draft => ({ ...e, skills: e.skills.join(', '), points: e.points.join('\n') });

function ResumeForm({ value, onSaved, onCancel, onDelete }: { value: Resume; onSaved: (r: Resume) => void; onCancel?: () => void; onDelete?: () => void }) {
  const [headline, setHeadline] = useState(value.headline);
  const [summary, setSummary] = useState(value.summary);
  const [skills, setSkills] = useState(value.skills.join(', '));
  const [education, setEducation] = useState(value.education.join('\n'));
  const [entries, setEntries] = useState<Draft[]>(value.entries.map(toDraft));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fromPdf = !value.confirmed && value.updatedAt > 0;

  const change = (id: string, patch: Partial<Draft>) => setEntries((l) => l.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  const add = (kind: Draft['kind']) => setEntries((l) => [...l, { id: `new${Date.now()}`, kind, title: '', org: '', dates: '', skills: '', points: '' }]);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      onSaved(
        await api.saveResume({
          headline, summary, skills: commas(skills), education: lines(education),
          entries: entries.map(({ toCheck: _seen, ...d }) => ({ ...d, skills: commas(d.skills), points: lines(d.points) })),
        }),
      );
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <form className="stack" onSubmit={save}>
      {fromPdf && <div className="notice info">Check these details against your resume and fix anything that is wrong. Interviews use them only after you save.</div>}
      <div className="card">
        <h2>About you</h2>
        <div className="field">
          <label htmlFor="r-head">Current or most recent title</label>
          <input id="r-head" value={headline} maxLength={160} onChange={(e) => setHeadline(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="r-skills">Skills (separated by commas)</label>
          <textarea id="r-skills" rows={3} value={skills} onChange={(e) => setSkills(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="r-sum">Summary (optional)</label>
          <textarea id="r-sum" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="r-edu">Education and certificates (one per line, optional)</label>
          <textarea id="r-edu" rows={2} value={education} onChange={(e) => setEducation(e.target.value)} />
        </div>
      </div>

      {(['job', 'project'] as const).map((kind) => {
        const list = entries.filter((e) => e.kind === kind);
        const job = kind === 'job';
        return (
          <section key={kind} className="stack">
            <h2 style={{ margin: 0 }}>{job ? 'Jobs' : 'Projects'}</h2>
            {!list.length && <p className="muted" style={{ margin: 0 }}>{job ? 'No jobs yet.' : 'No projects yet. Interviewers usually ask about at least one.'}</p>}
            {list.map((e) => (
              <div className="card" key={e.id}>
                {!!e.toCheck?.length && (
                  <div className="notice warn" style={{ marginBottom: '0.8rem' }}>
                    Please check. This does not quite match your resume:
                    <ul style={{ margin: '0.2rem 0 0', paddingLeft: '1.2rem' }}>{e.toCheck.map((t) => <li key={t}>{t}</li>)}</ul>
                  </div>
                )}
                <div className="grid3">
                  <div className="field">
                    <label htmlFor={`${e.id}-t`}>{job ? 'Job title' : 'Project name'}</label>
                    <input id={`${e.id}-t`} required maxLength={160} value={e.title} onChange={(x) => change(e.id, { title: x.target.value })} />
                  </div>
                  <div className="field">
                    <label htmlFor={`${e.id}-o`}>{job ? 'Company' : 'Company (empty if personal)'}</label>
                    <input id={`${e.id}-o`} maxLength={160} value={e.org} onChange={(x) => change(e.id, { org: x.target.value })} />
                  </div>
                  <div className="field">
                    <label htmlFor={`${e.id}-d`}>Dates</label>
                    <input id={`${e.id}-d`} maxLength={60} value={e.dates} onChange={(x) => change(e.id, { dates: x.target.value })} />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor={`${e.id}-p`}>What you did (one point per line)</label>
                  <textarea id={`${e.id}-p`} rows={Math.min(12, Math.max(3, lines(e.points).length * 2))} value={e.points} onChange={(x) => change(e.id, { points: x.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor={`${e.id}-s`}>Technologies (separated by commas)</label>
                  <input id={`${e.id}-s`} value={e.skills} onChange={(x) => change(e.id, { skills: x.target.value })} />
                </div>
                <div className="row">
                  <button type="button" className="small ghost" onClick={() => change(e.id, { kind: job ? 'project' : 'job' })}>Move to {job ? 'projects' : 'jobs'}</button>
                  <span className="spacer" />
                  <button type="button" className="small ghost danger" onClick={() => setEntries((l) => l.filter((x) => x.id !== e.id))}>Remove</button>
                </div>
              </div>
            ))}
            <div><button type="button" className="small" onClick={() => add(kind)}>Add a {kind}</button></div>
          </section>
        );
      })}

      {error && <div className="notice bad" role="alert">{error}</div>}
      <div className="row">
        <button className="primary" disabled={busy}>{fromPdf ? 'This is correct, save it' : 'Save profile'}</button>
        {onCancel && <button type="button" className="ghost" onClick={onCancel}>Cancel</button>}
        <span className="spacer" />
        {onDelete && <button type="button" className="ghost danger" onClick={onDelete}>Delete resume</button>}
      </div>
    </form>
  );
}

// ── The saved profile ──────────────────────────────────────────────────
function ResumeView({ r, onEdit, onDelete, onRead }: { r: Resume; onEdit: () => void; onDelete: () => void; onRead: (t: ResumeText) => void }) {
  return (
    <>
      <div className="card">
        <div className="row">
          <h2 style={{ margin: 0 }}>{r.headline || 'Your resume'}</h2>
          <span className="badge good">Used in interviews</span>
          <span className="spacer" />
          <button className="small primary" onClick={onEdit}>Edit</button>
        </div>
        {r.summary && <p>{r.summary}</p>}
        {r.skills.length > 0 && <div className="chips" style={{ marginTop: '0.7rem' }}>{r.skills.map((s) => <span key={s} className="badge">{s}</span>)}</div>}
        {r.education.length > 0 && <p className="muted" style={{ margin: '0.7rem 0 0' }}>{r.education.join(' · ')}</p>}
      </div>
      {(['project', 'job'] as const).map((kind) => {
        const list = r.entries.filter((e) => e.kind === kind);
        return list.length > 0 && (
          <section key={kind} className="stack" style={{ gap: '0.5rem' }}>
            <h2 className="section-title">{kind === 'job' ? 'Jobs' : 'Projects'} ({list.length})</h2>
            {list.map((e) => (
              <details className="card note-term" key={e.id}>
                <summary><strong>{e.title}</strong> <span className="muted">{[e.org, e.dates].filter(Boolean).join(' · ')}</span></summary>
                {e.points.length ? <ul className="resume-points">{e.points.map((p, i) => <li key={i}>{p}</li>)}</ul> : <p className="muted">No details yet. Choose Edit to add what you did.</p>}
                {e.skills.length > 0 && <div className="chips">{e.skills.map((s) => <span key={s} className="badge">{s}</span>)}</div>}
              </details>
            ))}
          </section>
        );
      })}
      <div className="card row">
        <span><strong>Practice with your resume</strong> <span className="muted">Answer questions about it, or turn it into stories.</span></span>
        <span className="spacer" />
        <a className="btn small" href="#/profile/stories">Story bank</a>
        <a className="btn small" href="#/practice/resume">Resume interview</a>
      </div>
      <div className="row">
        <Upload compact onRead={onRead} />
        <span className="spacer" />
        <button className="small ghost danger" onClick={onDelete}>Delete resume</button>
      </div>
    </>
  );
}

function OwnNotes() {
  const { settings, refresh } = useApp();
  const saved = settings?.background?.startsWith('(Replace this with your own background') ? '' : settings?.background || '';
  const [text, setText] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  if (!settings) return null;
  const save = async () => {
    try {
      await api.saveSettings({ background: text ?? saved });
      await refresh();
      setText(null);
      setMsg('Saved');
    } catch (e: any) {
      setMsg(`Not saved: ${e.message}`);
    }
  };
  return (
    <div className="card">
      <h2><label htmlFor="own-notes">Anything else the interviewer should know? (optional)</label></h2>
      <textarea id="own-notes" rows={4} maxLength={2500} value={text ?? saved} placeholder="For example: I am moving from support into backend work, and I led the last project on my own." onChange={(e) => { setText(e.target.value); setMsg(''); }} />
      <div className="row" style={{ marginTop: 8 }}>
        <button disabled={text === null || text === saved} onClick={save}>Save</button>
        {msg && <small role="status">{msg}</small>}
      </div>
    </div>
  );
}
