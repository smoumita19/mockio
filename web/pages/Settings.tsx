import { useEffect, useState } from 'react';
import { api } from '../api';
import { useApp } from '../main';
import { recognitionSupported, synthesisSupported } from '../speech';
import { recordingSupported } from '../recorder';

export default function SettingsPage() {
  const { ai, settings, refresh, whisper } = useApp();
  const [bg, setBg] = useState('');
  const [test, setTest] = useState<string>('');
  const [testing, setTesting] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (settings) setBg(settings.background);
  }, [settings?.background]);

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
