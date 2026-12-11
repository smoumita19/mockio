import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Story } from '../../shared/types';

// Competencies interviewers commonly probe with stories.
const COMPETENCIES: [string, string][] = [
  ['ownership', 'Ownership'],
  ['decisions', 'Technical decisions'],
  ['conflict', 'Disagreement / conflict'],
  ['feedback', 'Feedback'],
  ['mistakes', 'Mistakes'],
  ['leadership', 'Leadership'],
  ['collaboration', 'Collaboration / stakeholders'],
  ['delivery', 'Delivery / scope'],
  ['reliability', 'Reliability / production'],
  ['auth', 'Auth & integrations'],
  ['applied-ai', 'Applied AI'],
  ['reflection', 'Reflection / learning'],
];

const FIELDS: [keyof Story, string, string][] = [
  ['situation', 'Situation', 'Context in 1–2 sentences'],
  ['responsibility', 'My responsibility', 'What I personally owned (vs the team)'],
  ['decision', 'Decision I made', 'Options considered, what I chose, why'],
  ['tradeoffs', 'Trade-offs', 'What I gave up or rejected'],
  ['outcome', 'Outcome I can substantiate', 'Only what I can back up. If not measured, say so.'],
];

const unfilled = (v: string) => !v.trim() || v.trim().startsWith('(Fill in');

export default function Stories() {
  const [stories, setStories] = useState<Story[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [draft, setDraft] = useState<Story | null>(null);
  const [saved, setSaved] = useState(false);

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
  const add = async () => {
    const s = await api.createStory({ title: 'New story' });
    await load();
    pick(s);
  };

  return (
    <div className="page stack">
      <div className="row">
        <h1 style={{ margin: 0 }}>Story bank</h1>
        <span className="spacer" />
        <button className="primary" onClick={add}>New story</button>
      </div>

      <div className="card">
        <h2>Coverage</h2>
        <div className="coverage">
          {COMPETENCIES.map(([id, label]) => {
            const n = stories.filter((s) => s.tags.includes(id)).length;
            return (
              <div key={id} style={{ background: n ? 'var(--good-soft)' : 'var(--bad-soft)', color: n ? 'var(--good)' : 'var(--bad)' }}>
                <span>{label}</span>
                <strong>{n}</strong>
              </div>
            );
          })}
        </div>
        <small className="muted">Tag stories with competencies. Red means no story yet — interviewers will ask.</small>
      </div>

      <div className="grid2" style={{ gridTemplateColumns: 'minmax(220px, 320px) 1fr' }}>
        <div className="card stack" style={{ gap: '0.4rem' }}>
          {stories.map((s) => {
            const gaps = FIELDS.filter(([k]) => unfilled(String(s[k] || ''))).length;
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
            {FIELDS.map(([k, label, ph]) => (
              <div className="field" key={k}>
                <label htmlFor={`st-${k}`}>{label}</label>
                <textarea id={`st-${k}`} rows={3} placeholder={ph} value={String(draft[k] || '')} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
                {k === 'outcome' && unfilled(draft.outcome) && <small className="muted">Interviewers will ask how you know. Write only what you can substantiate.</small>}
              </div>
            ))}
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
    </div>
  );
}
