import { useState } from 'react';
import { api } from '../api';
import type { StudyImportResult } from '../../shared/types';

const COLUMNS = 'technology,topic,subtopic,question,answer,simple,internals,example,code,pros,cons,alternatives,mistakes,followUps,difficulty,levels,type,keywords,sources';

/** Import questions from CSV or JSON: the file is checked first, and nothing is saved until the user agrees. */
export default function StudyImport({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const [file, setFile] = useState<{ name: string; format: 'csv' | 'json'; text: string } | null>(null);
  const [similar, setSimilar] = useState(false);
  const [report, setReport] = useState<StudyImportResult | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const run = async (f: NonNullable<typeof file>, allowSimilar: boolean, dryRun: boolean) => {
    setBusy(true);
    setErr('');
    try {
      setReport(await api.importStudy({ format: f.format, text: f.text, allowSimilar, dryRun }));
      setSaved(!dryRun);
      if (!dryRun) onDone();
    } catch (e: any) {
      setReport(null);
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const choose = async (f?: File) => {
    if (!f) return;
    const next = { name: f.name, format: /\.json$/i.test(f.name) ? 'json' as const : 'csv' as const, text: await f.text() };
    setFile(next);
    run(next, similar, true);
  };
  const near = report?.duplicates.filter((d) => !d.exact).length || 0;

  return (
    <div className="card stack">
      <div className="row">
        <h2>Import questions</h2>
        <span className="spacer" />
        <button className="small ghost" onClick={onClose}>Close</button>
      </div>
      <p className="muted">Use a CSV or JSON file. Each question needs a technology, topic, question and answer; the rest is optional. <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(COLUMNS + '\n')}`} download="study-hub-template.csv">Download an empty CSV template</a></p>
      <div className="row">
        <label className="btn file-btn">
          {file ? 'Choose another file' : 'Choose file'}
          <input type="file" accept=".csv,.json,text/csv,application/json" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        {file && <small className="muted">{file.name}</small>}
      </div>
      {err && <div className="notice bad" role="alert">{err}</div>}
      {report && (
        <div className="stack">
          <div className={`notice ${saved ? 'good' : 'info'}`} role="status">
            {saved ? `Added ${report.added}.` : `${report.added} ready to add.`} {report.duplicates.length} already here. {report.invalid.length} with problems.
          </div>
          {report.invalid.length > 0 && (
            <details open><summary>Problems</summary><ul className="resume-points">{report.invalid.slice(0, 50).map((x) => <li key={x.row}>Row {x.row}{x.question ? ` (${x.question.slice(0, 80)})` : ''}: {x.errors.join('; ')}</li>)}</ul></details>
          )}
          {report.duplicates.length > 0 && (
            <details><summary>Already here</summary><ul className="resume-points">{report.duplicates.slice(0, 50).map((x) => <li key={x.row}>Row {x.row}: “{x.question}” {x.exact ? 'is the same as' : 'is very close to'} “{x.sameAs}”</li>)}</ul></details>
          )}
          {!saved && file && (
            <div className="row">
              <button className="primary" disabled={busy || !report.added} onClick={() => run(file, similar, false)}>Add {report.added} question{report.added === 1 ? '' : 's'}</button>
              {(near > 0 || similar) && <label className="row" style={{ margin: 0 }}><input type="checkbox" checked={similar} onChange={(e) => { setSimilar(e.target.checked); run(file, e.target.checked, true); }} /> Also add close matches</label>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
