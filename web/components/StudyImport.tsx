import { useState } from 'react';
import { api } from '../api';
import type { ImportRow, ImportRowStatus, SheetField, SheetKind, SheetPlan, StudyImportPreview, StudyImportResult, StudyImportSaved, StudyWorkbook } from '../../shared/types';
import { CONFIDENCE_CHOICES, CONFIDENCE_LABELS, IMPORT_ROW_LABELS, SHEET_FIELD_LABELS, SHEET_KIND_LABELS } from '../../shared/types';

const SHOWN_ROWS = 300;
/** Rows that can be written; the first two are ticked at the start. */
const TICKED: ImportRowStatus[] = ['new', 'update'];
const CAN_TICK: ImportRowStatus[] = [...TICKED, 'similar'];
const BADGE: Record<ImportRowStatus, string> = { new: 'good', update: 'info', same: '', kept: '', duplicate: '', similar: 'warn', invalid: 'bad' };
const KINDS = (Object.keys(SHEET_KIND_LABELS) as SheetKind[]).filter((k) => k !== 'skip');
const FIELDS = Object.entries(SHEET_FIELD_LABELS) as [Exclude<SheetField, ''>, string][];
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const cut = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n)}…` : s);

const base64 = (f: File) => new Promise<string>((ok, fail) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, ''));
  r.onerror = () => fail(new Error('The file could not be read.'));
  r.readAsDataURL(f);
});

/** Import from a spreadsheet (file or Google Sheets link) or a JSON file. Nothing is saved until the user agrees. */
export default function StudyImport({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const [step, setStep] = useState<'source' | 'tabs' | 'preview' | 'done'>('source');
  const [url, setUrl] = useState('');
  const [book, setBook] = useState<StudyWorkbook | null>(null);
  const [plans, setPlans] = useState<SheetPlan[]>([]);
  const [guessed, setGuessed] = useState<Record<string, SheetKind>>({});
  const [preview, setPreview] = useState<StudyImportPreview | null>(null);
  const [keys, setKeys] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState<StudyImportSaved | null>(null);
  const [json, setJson] = useState<{ name: string; text: string; report?: StudyImportResult; saved?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setErr('');
    try {
      await work();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const opened = (b: StudyWorkbook) => {
    setBook(b);
    setPlans(b.sheets);
    setGuessed(Object.fromEntries(b.sheets.map((s) => [s.sheet, s.kind])));
    setStep('tabs');
  };
  const choose = (f?: File) => f && run(async () => {
    if (/\.json$/i.test(f.name)) {
      const text = await f.text();
      setJson({ name: f.name, text, report: await api.importStudy({ format: 'json', text, dryRun: true }) });
      return;
    }
    setJson(null);
    opened(await api.readSheets({ fileName: f.name, data: await base64(f) }));
  });
  const fromLink = () => run(async () => {
    setJson(null);
    opened(await api.readSheets({ url: url.trim() }));
  });
  const toPreview = () => run(async () => {
    const p = await api.previewSheets({ bookId: book!.bookId, plans });
    setPreview(p);
    setKeys(new Set(p.rows.filter((r) => TICKED.includes(r.status)).map((r) => r.key)));
    setStep('preview');
  });
  const save = () => run(async () => {
    setSaved(await api.saveSheets({ bookId: book!.bookId, plans, keys: [...keys] }));
    setStep('done');
    onDone();
  });
  const saveJson = () => json && run(async () => {
    setJson({ ...json, report: await api.importStudy({ format: 'json', text: json.text }), saved: true });
    onDone();
  });
  const setPlan = (i: number, patch: Partial<SheetPlan>) => setPlans(plans.map((p, n) => (n === i ? { ...p, ...patch } : p)));
  const using = plans.filter((p) => p.kind !== 'skip');

  return (
    <div className="card stack">
      <div className="row">
        <h2>Import questions</h2>
        {book && step !== 'source' && <small className="muted">{book.name}</small>}
        <span className="spacer" />
        <button className="small ghost" onClick={onClose}>Close</button>
      </div>

      {step === 'source' && (
        <>
          <p className="muted">Use an Excel or CSV file, a Google Sheets link, or a JSON file. Each sheet can be laid out differently: Mockio works out the columns, and you can check them before anything is saved.</p>
          <div className="row">
            <label className="btn file-btn">
              Choose file
              <input type="file" accept=".xlsx,.csv,.json,text/csv,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            <small className="muted">or</small>
            <form className="row study-link" onSubmit={(e) => { e.preventDefault(); if (url.trim()) fromLink(); }}>
              <input type="url" aria-label="Google Sheets link" placeholder="https://docs.google.com/spreadsheets/d/…" value={url} onChange={(e) => setUrl(e.target.value)} />
              <button disabled={busy || !url.trim()}>Open link</button>
            </form>
          </div>
          <small className="muted">A Google Sheet must be shared as “Anyone with the link can view”.</small>
          {busy && <p className="muted">Reading…</p>}
          {json?.report && <JsonResult json={json} busy={busy} onSave={saveJson} />}
        </>
      )}

      {step === 'tabs' && (
        <>
          <p className="muted">Mockio found {plural(plans.length, 'tab')}. Choose the ones to import and check how each is read.</p>
          {plans.map((p, i) => <SheetCard key={p.sheet} plan={p} guess={guessed[p.sheet]} onChange={(patch) => setPlan(i, patch)} />)}
          <div className="row">
            <button className="ghost" onClick={() => setStep('source')}>Back</button>
            <button className="primary" disabled={busy || !using.length} onClick={toPreview}>{busy ? 'Reading…' : 'Preview'}</button>
            {!using.length && <small className="muted">Choose at least one tab.</small>}
          </div>
        </>
      )}

      {step === 'preview' && preview && (
        <>
          <Counts rows={preview.rows} />
          {using.map((p) => <PreviewTab key={p.sheet} sheet={p.sheet} rows={preview.rows.filter((r) => r.sheet === p.sheet)} keys={keys} setKeys={setKeys} />)}
          <div className="row">
            <button className="ghost" onClick={() => setStep('tabs')}>Back</button>
            <button className="primary" disabled={busy || !keys.size} onClick={save}>{busy ? 'Importing…' : `Import ${plural(keys.size, 'question')}`}</button>
          </div>
        </>
      )}

      {step === 'done' && saved && (
        <>
          <div className="notice good" role="status">Added {saved.added}, updated {saved.updated}.{saved.skipped ? ` Left out ${saved.skipped}.` : ''} Progress on questions you had already is kept.</div>
          <div className="row">
            <button onClick={() => { setStep('source'); setBook(null); setPreview(null); setSaved(null); }}>Import another</button>
            <button className="ghost" onClick={onClose}>Close</button>
          </div>
        </>
      )}

      {err && <div className="notice bad" role="alert">{err}</div>}
    </div>
  );
}

function JsonResult({ json, busy, onSave }: { json: { name: string; report?: StudyImportResult; saved?: boolean }; busy: boolean; onSave: () => void }) {
  const r = json.report!;
  return (
    <div className="stack">
      <div className={`notice ${json.saved ? 'good' : 'info'}`} role="status">
        {json.name}: {json.saved ? `Added ${r.added}.` : `${r.added} ready to add.`} {r.duplicates.length} already here. {r.invalid.length} with problems.
      </div>
      {r.invalid.length > 0 && (
        <details><summary>Problems</summary><ul className="resume-points">{r.invalid.slice(0, 50).map((x) => <li key={x.row}>Row {x.row}{x.question ? ` (${cut(x.question, 80)})` : ''}: {x.errors.join('; ')}</li>)}</ul></details>
      )}
      {!json.saved && <div><button className="primary" disabled={busy || !r.added} onClick={onSave}>Add {plural(r.added, 'question')}</button></div>}
    </div>
  );
}

/** One tab: whether to import it, what it holds, and which column goes where. */
function SheetCard({ plan, guess, onChange }: { plan: SheetPlan; guess: SheetKind; onChange: (patch: Partial<SheetPlan>) => void }) {
  const on = plan.kind !== 'skip';
  const hasStatus = plan.columns.some((c) => c.field === 'status');
  const setField = (index: number, field: SheetField) => onChange({ columns: plan.columns.map((c) => (c.index === index ? { ...c, field } : c)) });
  return (
    <section className={`study-sheet ${on ? '' : 'off'}`}>
      <div className="row">
        <label className="row" style={{ margin: 0 }}>
          <input type="checkbox" checked={on} onChange={(e) => onChange({ kind: e.target.checked ? (guess === 'skip' ? 'qa' : guess) : 'skip' })} />
          <strong>{plan.sheet}</strong>
        </label>
        <small className="muted">{plural(plan.rowCount, 'row')}{plan.headerRow ? `, column names on row ${plan.headerRow}` : ', no column names'}</small>
        {on && plan.confidence === 'check' && <span className="badge warn">Check this</span>}
      </div>
      {plan.notes.length > 0 && <ul className="study-sheet-notes muted">{plan.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      {on && (
        <>
          <div className="study-form-grid">
            <div>
              <label htmlFor={`k-${plan.sheet}`}>What it holds</label>
              <select id={`k-${plan.sheet}`} value={plan.kind} onChange={(e) => onChange({ kind: e.target.value as SheetKind })}>
                {KINDS.map((k) => <option key={k} value={k}>{SHEET_KIND_LABELS[k]}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor={`s-${plan.sheet}`}>Subject</label>
              <input id={`s-${plan.sheet}`} value={plan.technology} onChange={(e) => onChange({ technology: e.target.value })} />
            </div>
            <div>
              <label htmlFor={`t-${plan.sheet}`}>Topic <small className="muted">(when a row has none)</small></label>
              <input id={`t-${plan.sheet}`} value={plan.topic} onChange={(e) => onChange({ topic: e.target.value })} />
            </div>
          </div>
          <details open={plan.confidence === 'check'}>
            <summary>Columns</summary>
            <div className="table-scroll">
              <table className="study-columns">
                <thead><tr><th>Column</th><th>Name</th><th>Example</th><th>Imported as</th></tr></thead>
                <tbody>
                  {plan.columns.map((c) => (
                    <tr key={c.index}>
                      <td>{c.letter}</td>
                      <td>{c.header || <span className="muted">(none)</span>}</td>
                      <td className="muted" title={c.samples[0]}>{cut(c.samples[0] || '', 60)}</td>
                      <td>
                        <select aria-label={`Column ${c.letter} is imported as`} title={c.why} value={c.field} onChange={(e) => setField(c.index, e.target.value as SheetField)}>
                          <option value="">Don’t import</option>
                          {FIELDS.map(([f, l]) => <option key={f} value={f}>{l}</option>)}
                        </select>
                        {c.why && <small className="muted study-why">{c.why}</small>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          {hasStatus && Object.keys(plan.statusMap).length > 0 && (
            <details>
              <summary>Status values</summary>
              <p className="muted">Used only for questions that are new to Mockio. After that, your progress here counts.</p>
              <div className="study-form-grid">
                {Object.entries(plan.statusMap).map(([raw, c]) => (
                  <div key={raw}>
                    <label htmlFor={`st-${plan.sheet}-${raw}`}>“{raw}”</label>
                    <select id={`st-${plan.sheet}-${raw}`} value={c} onChange={(e) => onChange({ statusMap: { ...plan.statusMap, [raw]: e.target.value as typeof c } })}>
                      {CONFIDENCE_CHOICES.map((x) => <option key={x} value={x}>{CONFIDENCE_LABELS[x]}</option>)}
                    </select>
                  </div>
                ))}
              </div>
            </details>
          )}
        </>
      )}
    </section>
  );
}

function Counts({ rows }: { rows: ImportRow[] }) {
  const counts = (Object.keys(IMPORT_ROW_LABELS) as ImportRowStatus[]).map((s) => [s, rows.filter((r) => r.status === s).length] as const).filter(([, n]) => n);
  return (
    <div className="row" role="status">
      {counts.map(([s, n]) => <span key={s} className={`badge ${BADGE[s]}`}>{IMPORT_ROW_LABELS[s]}: {n}</span>)}
    </div>
  );
}

function PreviewTab({ sheet, rows, keys, setKeys }: { sheet: string; rows: ImportRow[]; keys: Set<string>; setKeys: (k: Set<string>) => void }) {
  const tick = (list: string[], on: boolean) => {
    const next = new Set(keys);
    for (const k of list) on ? next.add(k) : next.delete(k);
    setKeys(next);
  };
  const ticked = rows.filter((r) => keys.has(r.key)).length;
  return (
    <section className="study-sheet">
      <div className="row">
        <strong>{sheet}</strong>
        <small className="muted">{ticked} of {plural(rows.length, 'row')} chosen</small>
        <span className="spacer" />
        <button className="small ghost" onClick={() => tick(rows.filter((r) => TICKED.includes(r.status)).map((r) => r.key), true)}>All new and changed</button>
        <button className="small ghost" onClick={() => tick(rows.map((r) => r.key), false)}>None</button>
      </div>
      {!rows.length && <p className="muted">Nothing to import from this tab.</p>}
      <ul className="study-preview">
        {rows.slice(0, SHOWN_ROWS).map((r) => {
          const can = CAN_TICK.includes(r.status) || (r.status === 'duplicate' && !!r.matchBuiltIn);
          return (
            <li key={r.key}>
              <input type="checkbox" aria-label={`Import row ${r.row}`} disabled={!can} checked={keys.has(r.key)} onChange={(e) => tick([r.key], e.target.checked)} />
              <div>
                <div>{cut(r.question || '(no question)', 140)}</div>
                <small className="muted">
                  Row {r.row} · {r.technology} › {r.topic}
                  {r.type === 'choice' && ' · multiple choice'}
                  {r.confidence && ` · status: ${CONFIDENCE_LABELS[r.confidence]}`}
                </small>
                {r.matchQuestion && <small className="muted study-match">{r.status === 'update' || r.status === 'same' || r.status === 'kept' ? 'Was: ' : r.matchBuiltIn ? 'Same as the starter pack’s ' : 'Same as: '}“{cut(r.matchQuestion, 120)}”{r.matchBuiltIn && r.status === 'duplicate' ? '. Tick it to add your version too.' : ''}</small>}
                {!r.answer && r.status !== 'invalid' && <small className="muted">No answer in the sheet yet</small>}
                {r.errors?.length ? <small className="study-errors">{r.errors.join('; ')}</small> : null}
              </div>
              <span className={`badge ${BADGE[r.status]}`}>{IMPORT_ROW_LABELS[r.status]}</span>
            </li>
          );
        })}
      </ul>
      {rows.length > SHOWN_ROWS && <small className="muted">And {rows.length - SHOWN_ROWS} more, chosen the same way.</small>}
    </section>
  );
}
