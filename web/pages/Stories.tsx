import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Resume, Story } from '../../shared/types';
import { COMPETENCIES, isUnfilled } from '../../shared/types';

const FIELDS: [keyof Story, string, string][] = [
  ['situation', 'Situation', 'Context in 1–2 sentences'],
  ['responsibility', 'My responsibility', 'What I personally owned (vs the team)'],
  ['decision', 'Decision I made', 'Options considered, what I chose, why'],
  ['tradeoffs', 'Trade-offs', 'What I gave up or rejected'],
  ['outcome', 'Outcome I can substantiate', 'Only what I can back up. If not measured, say so.'],
];

/** The question inside "(Fill in: …)", or the general hint for a field. */
const hintFor = (v: string, general: string) => v.match(/^\(Fill in:\s*([\s\S]+?)\)?$/)?.[1] || general;
const gapsIn = (s: Story) => FIELDS.filter(([k]) => isUnfilled(String(s[k] || ''))).length;

export default function Stories() {
  const [stories, setStories] = useState<Story[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [draft, setDraft] = useState<Story | null>(null);
  const [saved, setSaved] = useState(false);
  const [resume, setResume] = useState<Resume | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = () =>
    api.stories().then((s) => {
      setStories(s);
      if (!sel && s[0]) {
        setSel(s[0].id);
        setDraft(s[0]);
      }
    });
  useEffect(() => {
    load();
    api.resume().then(setResume).catch(() => {});
  }, []);

  const pick = (s: Story) => {
    setSel(s.id);
    setDraft(s);
  };
  const save = async () => {
    if (!draft) return;
    await api.updateStory(draft.id, draft);
    setSaved(true);
    setTimeout(() => setSaved(false), 1200);
    load();
  };
  // Jobs and projects with details that have no story yet.
  const missing = resume?.confirmed ? resume.entries.filter((e) => e.points.length && !stories.some((s) => s.resumeEntryId === e.id)).length : 0;
  const fromResume = async () => {
    setDrafting(true);
    setMsg(null);
    try {
      const r = await api.draftStories();
      setStories(r.stories);
      pick(r.stories[0]);
      setMsg({ ok: true, text: `Added ${r.added} ${r.added === 1 ? 'story' : 'stories'} from your resume. Answer the questions in each one to finish it.` });
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setDrafting(false);
    }
  };
  const add = async () => {
    const s = await api.createStory({ title: 'New story' });
    await load();
    pick(s);
  };

  return (
    <>
      <div className="row">
        <span className="muted" style={{ flex: 1, minWidth: 220 }}>Real examples you can use when an interviewer says “Tell me about a time…”.</span>
        {missing > 0 && <button className="primary" disabled={drafting} onClick={fromResume}>{drafting ? 'Writing your stories… (up to a minute)' : `Draft ${missing === 1 ? 'a story' : 'stories'} from my resume`}</button>}
        {!resume?.confirmed && <a className="btn" href="#/profile">Add your resume to draft stories</a>}
        <button onClick={add}>New story</button>
      </div>
      {msg && <div className={`notice ${msg.ok ? 'good' : 'bad'}`} role="status">{msg.text}</div>}

      <div className="card">
        <h2>Coverage</h2>
        <div className="coverage">
          {COMPETENCIES.map(([id, label]) => {
            const n = stories.filter((s) => s.tags.includes(id) && !gapsIn(s)).length;
            return (
              <div key={id} style={{ background: n ? 'var(--good-soft)' : 'var(--bad-soft)', color: n ? 'var(--good)' : 'var(--bad)' }}>
                <span>{label}</span>
                <strong>{n}</strong>
              </div>
            );
          })}
        </div>
        <small className="muted">Only finished stories count. Red means you have none yet, and interviewers often ask.</small>
      </div>

      <div className="story-layout">
        <div className="card stack" style={{ gap: '0.4rem' }}>
          {stories.map((s) => {
            const gaps = gapsIn(s);
            return (
              <button key={s.id} className={sel === s.id ? 'primary' : ''} style={{ justifyContent: 'space-between', textAlign: 'left' }} onClick={() => pick(s)}>
                <span>{s.title}</span>
                {gaps > 0 ? <span className="badge warn">{gaps} to fill</span> : <span className="badge good">ready</span>}
              </button>
            );
          })}
        </div>

        {draft && (
          <div className="card">
            <div className="field">
              <label htmlFor="st-title">Title</label>
              <input id="st-title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="st-source">Source (project / role)</label>
              <input id="st-source" value={draft.source} onChange={(e) => setDraft({ ...draft, source: e.target.value })} />
            </div>
            {FIELDS.map(([k, label, general]) => {
              const v = String(draft[k] || '');
              const original = String(stories.find((x) => x.id === draft.id)?.[k] || '');
              return (
                <div className="field" key={k}>
                  <label htmlFor={`st-${k}`}>{label}</label>
                  <small className="muted" id={`st-${k}-h`} style={{ display: 'block', marginBottom: 4 }}>{hintFor(original, general)}</small>
                  <textarea id={`st-${k}`} aria-describedby={`st-${k}-h`} rows={3} value={isUnfilled(v) ? '' : v} onChange={(e) => setDraft({ ...draft, [k]: e.target.value || (isUnfilled(original) ? original : '') })} />
                </div>
              );
            })}
            <div className="field">
              <label>Competencies</label>
              <div className="chips">
                {COMPETENCIES.map(([id, label]) => (
                  <button
                    key={id}
                    className={`small ${draft.tags.includes(id) ? 'primary' : ''}`}
                    onClick={() => setDraft({ ...draft, tags: draft.tags.includes(id) ? draft.tags.filter((t) => t !== id) : [...draft.tags, id] })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <p className="muted" style={{ fontSize: '0.88rem' }}>
              Used in {draft.usedIn.length} answer(s). Each reuse is probed from a different angle (ownership, decision, outcome evidence, what you would change).
            </p>
            <div className="row">
              <button className="primary" onClick={save}>Save story</button>
              {saved && <span className="badge good">saved</span>}
              <span className="spacer" />
              <button className="ghost danger" onClick={async () => { await api.deleteStory(draft.id); setSel(null); setDraft(null); load(); }}>Delete</button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
