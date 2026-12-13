import { useState } from 'react';
import { api } from '../api';
import type { CustomRole, Level } from '../../shared/types';
import { LEVEL_LABELS } from '../../shared/types';

const EMPTY: CustomRole = { title: '', level: 'junior', skills: [] };

/** Describe any job: typed in, or suggested from the saved resume. */
export default function CustomRoleEditor({ value, onChange }: { value?: CustomRole; onChange: (r: CustomRole) => void }) {
  const r = value || EMPTY;
  const [skills, setSkills] = useState(r.skills.join(', '));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const suggest = async () => {
    setBusy(true);
    setError('');
    try {
      const s = await api.suggestRole();
      onChange(s);
      setSkills(s.skills.join(', '));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="role-editor">
      <div className="row" style={{ marginBottom: '0.7rem' }}>
        <button type="button" className="small" disabled={busy} onClick={suggest}>{busy ? 'Reading your resume…' : 'Fill in from my resume'}</button>
        <small className="muted">or type it yourself. You can change anything.</small>
      </div>
      {error && <div className="notice bad" role="alert" style={{ marginBottom: '0.7rem' }}>{error} {/profile/i.test(error) && <a href="#/profile">Open My profile</a>}</div>}
      <div className="grid2" style={{ gap: '0 1rem' }}>
        <div className="field">
          <label htmlFor="cr-title">Job title</label>
          <input id="cr-title" maxLength={80} value={r.title} placeholder="For example, Data Analyst" onChange={(e) => onChange({ ...r, title: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="cr-level">Level</label>
          <select id="cr-level" value={r.level} onChange={(e) => onChange({ ...r, level: e.target.value as Level })}>
            {(Object.keys(LEVEL_LABELS) as Level[]).map((l) => <option key={l} value={l}>{LEVEL_LABELS[l]}</option>)}
          </select>
        </div>
      </div>
      <div className="field" style={{ marginBottom: 0 }}>
        <label htmlFor="cr-skills">Main skills (separated by commas)</label>
        <input
          id="cr-skills"
          value={skills}
          placeholder="For example, SQL, Excel, Power BI, Python"
          onChange={(e) => {
            setSkills(e.target.value);
            onChange({ ...r, skills: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) });
          }}
        />
      </div>
    </div>
  );
}
