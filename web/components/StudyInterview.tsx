import { useState } from 'react';
import { api, go } from '../api';
import { useApp } from '../appState';
import type { Mode } from '../../shared/types';
import Segmented from './Segmented';

/** Start an interview on the questions in the current Study Hub list. */
export default function StudyInterview({ ids, label }: { ids: string[]; label: string }) {
  const { settings, ai } = useApp();
  const [format, setFormat] = useState<'drill' | 'round'>('round');
  const [mode, setMode] = useState<Mode>('mock');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const start = async () => {
    setBusy(true);
    setErr('');
    try {
      const v = await api.start({ role: settings?.role || 'backend', round: 'technical', format, mode, source: { kind: 'study', questionIds: ids, label } });
      go(`/session/${v.session.id}`);
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  };

  return (
    <div className="card">
      <h2>Mock interview: {label}</h2>
      <p className="muted">
        Questions come from the {ids.length} in your current list, starting with those that need revision.
        {ai?.active === 'ai' ? ' The interviewer asks follow-ups based on your answers.' : ' Without an AI provider, follow-ups are simple and the result does not change your review dates.'}
      </p>
      {err && <div className="notice bad" role="alert">{err}</div>}
      <div className="row">
        <Segmented label="Length" value={format} onChange={setFormat} options={[['drill', 'Short (2 questions)'], ['round', 'Full (4 questions)']]} />
        <Segmented<Mode> label="Mode" value={mode} onChange={setMode} options={[['mock', 'Mock'], ['coaching', 'Coaching']]} />
        <button className="primary" disabled={busy || !ids.length} onClick={start}>{busy ? 'Starting…' : 'Start interview'}</button>
      </div>
    </div>
  );
}
