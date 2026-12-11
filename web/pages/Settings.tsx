import { useEffect, useState } from 'react';
import { api, type GeneratedQuestion } from '../api';
import type { Language, Role, RoundType } from '../../shared/types';
import { LANGUAGE_LABELS, ROLE_LABELS, ROUND_LABELS } from '../../shared/types';

const GEN_ROUNDS: RoundType[] = ['technical', 'system_design', 'coding', 'behavioral', 'project', 'recruiter'];
import { useApp } from '../main';
import { recognitionSupported, synthesisSupported } from '../speech';
import { recordingSupported } from '../recorder';

export default function SettingsPage() {
  const { ai, settings, refresh, whisper } = useApp();
  const [bg, setBg] = useState('');
  const [test, setTest] = useState<string>('');
  const [testing, setTesting] = useState(false);
  const [msg, setMsg] = useState('');
  const [runtimes, setRuntimes] = useState<Record<Language, boolean> | null>(null);
  const [bank, setBank] = useState<GeneratedQuestion[]>([]);
  const [gRole, setGRole] = useState<Role>('backend');
  const [gRound, setGRound] = useState<RoundType>('technical');
  const [gCount, setGCount] = useState(3);
  const [gCompany, setGCompany] = useState('');
  const [gBusy, setGBusy] = useState(false);
  const [gMsg, setGMsg] = useState('');

  const loadBank = () => api.generated().then(setBank);
  useEffect(() => {
    api.status().then((s) => setRuntimes(s.runtimes));
    loadBank();
  }, []);
  useEffect(() => {
    if (settings) {
      setBg(settings.background);
      if (settings.role) setGRole(settings.role);
      setGCompany(settings.company || '');
    }
  }, [settings?.background, settings?.role, settings?.company]);

  const generate = async () => {
    setGBusy(true);
    setGMsg('');
    try {
      const r = await api.generate({ role: gRole, round: gRound, count: gCount, company: gCompany.trim() || undefined, jd: settings?.jd || undefined, profileId: settings?.profileId });
      setGMsg(`Added ${r.created} question${r.created === 1 ? '' : 's'}.`);
      loadBank();
    } catch (e: any) {
      setGMsg('Failed: ' + e.message);
    } finally {
      setGBusy(false);
    }
  };

  const save = async (patch: any) => {
    await api.saveSettings(patch);
    await refresh();
    setMsg('Saved');
    setTimeout(() => setMsg(''), 1200);
  };

  if (!ai || !settings) return <div className="page muted">Loading…</div>;

  return (
    <div className="page stack">
      <h1>Settings {msg && <span className="badge good">{msg}</span>}</h1>

      <div className="card">
        <h2>AI interviewer</h2>
        <div className={`notice ${ai.active === 'ai' ? 'good' : 'warn'}`}>
          <strong>{ai.active === 'ai' ? 'Claude is active.' : 'Demo mode is active.'}</strong> {ai.detail}
        </div>
        {ai.binary && <p style={{ marginTop: 8 }}><small className="muted">Claude CLI: <code>{ai.binary}</code></small></p>}
        <div className="row" style={{ marginTop: 8 }}>
          <label className="row" style={{ margin: 0, fontWeight: 500 }}>
            <input type="checkbox" style={{ width: 'auto' }} checked={settings.forceDemo} onChange={(e) => save({ forceDemo: e.target.checked })} />
            Force demo mode (no Claude usage)
          </label>
        </div>
        <div className="row" style={{ marginTop: 8 }}>
          <label htmlFor="model" style={{ margin: 0 }}>Model</label>
          <select id="model" value={settings.model} onChange={(e) => save({ model: e.target.value })} style={{ width: 'auto' }}>
            <option value="sonnet">Sonnet (recommended)</option>
            <option value="haiku">Haiku (faster, lighter)</option>
            <option value="opus">Opus (slower, uses more of your plan)</option>
          </select>
          <button
            disabled={!ai.available || testing}
            onClick={async () => {
              setTesting(true);
              setTest('');
              try {
                const r = await api.testAi();
                setTest(`OK in ${(r.ms / 1000).toFixed(1)}s — “${r.msg}”`);
              } catch (e: any) {
                setTest('Failed: ' + e.message);
              } finally {
                setTesting(false);
              }
            }}
          >
            {testing ? 'Testing…' : 'Test connection'}
          </button>
          {test && <small>{test}</small>}
        </div>
      </div>

      <div className="card">
        <h2>Fresh questions</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Claude can write new questions in the bank's format so grading, progress and retests keep working. With web search on, it first looks up what candidates report being asked recently (Glassdoor, Blind, LeetCode Discuss, Reddit and similar) for your role and target company. Coding problems are only kept if Claude's reference solution passes its own tests.
        </p>
        <label className="row" style={{ margin: 0, fontWeight: 500 }}>
          <input type="checkbox" style={{ width: 'auto' }} checked={settings.useWebSearch !== false} onChange={(e) => save({ useWebSearch: e.target.checked })} />
          Search the web for recently reported questions (slower, more accurate)
        </label>
        <label className="row" style={{ marginTop: 6, fontWeight: 500 }}>
          <input type="checkbox" style={{ width: 'auto' }} checked={!!settings.freshQuestions} onChange={(e) => save({ freshQuestions: e.target.checked })} />
          Use fresh questions by default when starting a session
        </label>

        <div className="section-title">Add questions to the bank now</div>
        <div className="row">
          <select aria-label="Role" value={gRole} onChange={(e) => setGRole(e.target.value as Role)} style={{ width: 'auto' }}>
            {(Object.keys(ROLE_LABELS) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
          </select>
          <select aria-label="Round" value={gRound} onChange={(e) => setGRound(e.target.value as RoundType)} style={{ width: 'auto' }}>
            {GEN_ROUNDS.map((r) => <option key={r} value={r}>{ROUND_LABELS[r]}</option>)}
          </select>
          <select aria-label="How many" value={gCount} onChange={(e) => setGCount(Number(e.target.value))} style={{ width: 'auto' }}>
            {(gRound === 'coding' ? [1, 2] : [1, 3, 5]).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <input aria-label="Company" value={gCompany} onChange={(e) => setGCompany(e.target.value)} placeholder="Company (optional)" style={{ width: 200 }} />
          <button className="primary" disabled={gBusy || ai.active !== 'ai'} onClick={generate}>{gBusy ? 'Searching and writing… (up to 2 min)' : 'Generate'}</button>
          {gMsg && <small>{gMsg}</small>}
        </div>
        {ai.active !== 'ai' && <small className="muted">Needs the Claude CLI.</small>}
        {settings.jd && <small className="muted" style={{ display: 'block', marginTop: 4 }}>Your saved job description is used to tailor them.</small>}

        <div className="section-title">AI-generated questions in your bank ({bank.length})</div>
        {!bank.length ? (
          <p className="muted" style={{ margin: 0 }}>None yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Round</th><th>Question</th><th>Source</th><th></th></tr></thead>
              <tbody>
                {bank.map((q) => (
                  <tr key={q.id}>
                    <td>{ROUND_LABELS[q.round]}<div><small className="muted">{q.roles.map((r) => ROLE_LABELS[r]).join(', ')}</small></div></td>
                    <td>{q.prompt}</td>
                    <td>
                      <small>{q.generated?.company && <strong>{q.generated.company} · </strong>}{q.generated?.basis}</small>
                      {q.generated?.urls.slice(0, 3).map((u, i) => (
                        <div key={u}><a href={u} target="_blank" rel="noreferrer noopener"><small>source {i + 1}</small></a></div>
                      ))}
                      {q.generated?.validated && <div><small className="muted">Tested in {q.generated.validated.map((l) => LANGUAGE_LABELS[l]).join(', ')}</small></div>}
                    </td>
                    <td><button className="small ghost danger" onClick={() => api.retireGenerated(q.id).then(loadBank)}>Remove</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h2>Coding</h2>
        <div className="row">
          <label htmlFor="lang" style={{ margin: 0 }}>Default language</label>
          <select id="lang" value={settings.codeLanguage || 'java'} onChange={(e) => save({ codeLanguage: e.target.value as Language })} style={{ width: 'auto' }}>
            {(Object.keys(LANGUAGE_LABELS) as Language[]).map((l) => (
              <option key={l} value={l} disabled={runtimes ? !runtimes[l] : false}>{LANGUAGE_LABELS[l]}{runtimes && !runtimes[l] ? ' (not installed)' : ''}</option>
            ))}
          </select>
          <small className="muted">You can switch language inside a coding round. Java needs a JDK; Python needs python3.</small>
        </div>
      </div>

      <div className="card">
        <h2>Voice</h2>
        <ul style={{ margin: 0, paddingLeft: '1.1rem' }}>
          <li>Speech input: {recognitionSupported ? <span className="badge good">supported</span> : <span className="badge warn">not supported — use Chrome or Edge</span>}</li>
          <li>Spoken questions: {synthesisSupported ? <span className="badge good">supported</span> : <span className="badge warn">not supported</span>}</li>
          <li>Recording for delivery feedback: {recordingSupported ? <span className="badge good">supported</span> : <span className="badge warn">not supported</span>}</li>
          <li>
            Local Whisper (verbatim transcript, filler words):{' '}
            {whisper?.available ? <span className="badge good">installed</span> : <span className="badge warn">not installed</span>} <small className="muted">{whisper?.detail}</small>
          </li>
        </ul>
        <label className="row" style={{ marginTop: 8, fontWeight: 500 }}>
          <input type="checkbox" style={{ width: 'auto' }} checked={settings.speakQuestions} onChange={(e) => save({ speakQuestions: e.target.checked })} />
          Read questions aloud by default
        </label>
      </div>

      <div className="card">
        <h2>My background notes</h2>
        <p className="muted">The interviewer uses these to ask about what you personally owned. Edit freely — never add numbers you can’t back up.</p>
        <textarea rows={9} value={bg} onChange={(e) => setBg(e.target.value)} />
        <button className="primary" style={{ marginTop: 8 }} onClick={() => save({ background: bg })}>Save notes</button>
      </div>

      <div className="card">
        <h2>Backup</h2>
        <p className="muted">All data is stored locally in <code>data/db.json</code>.</p>
        <div className="row">
          <a className="btn" href="/api/export">Export JSON</a>
          <label className="btn" style={{ margin: 0 }}>
            Import JSON
            <input
              type="file"
              accept="application/json"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                  await api.importData(JSON.parse(await f.text()));
                  setMsg('Imported');
                  await refresh();
                } catch (err: any) {
                  setMsg('Import failed: ' + err.message);
                }
              }}
            />
          </label>
        </div>
      </div>
    </div>
  );
}
