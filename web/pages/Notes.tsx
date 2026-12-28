import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, go, type NoteFolderSummary } from '../api';
import NoteChatPanel from '../components/NoteChat';
import QuizPanel from '../components/Quiz';
import { useApp } from '../appState';
import type { NoteDoc, NoteFolder, NoteTerm } from '../../shared/types';

const MAX_MB = 100;
const BUSY = ['queued', 'reading', 'writing'];
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

type Tab = 'notes' | 'ask' | 'quiz';

export default function Notes({ folderId, tab }: { folderId?: string; tab: Tab }) {
  return folderId ? <Folder id={folderId} tab={tab} /> : <Folders />;
}

// ── All folders ────────────────────────────────────────────────────────
function Folders() {
  const [folders, setFolders] = useState<NoteFolderSummary[] | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    api.noteFolders().then(setFolders).catch((e) => setError(e.message));
  }, []);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      go(`/notes/${(await api.createNoteFolder(name)).id}`);
    } catch (e: any) {
      setError(e.message);
    }
  };

  return (
    <div className="page stack">
      <div>
        <h1>Notes</h1>
        <p className="muted">Put related PDFs in a folder. Mockio turns them into interview notes you can ask about, quiz yourself on, and download.</p>
      </div>
      <form className="card" onSubmit={create}>
        <label htmlFor="nf-name">New folder</label>
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <input id="nf-name" value={name} maxLength={80} placeholder="For example, AI Infusion" onChange={(e) => setName(e.target.value)} />
          <button className="primary" disabled={!name.trim()} style={{ whiteSpace: 'nowrap' }}>Create folder</button>
        </div>
      </form>
      {error && <div className="notice bad" role="alert">{error}</div>}
      {folders && !folders.length && <p className="muted">No folders yet.</p>}
      <div className="note-folders">
        {folders?.map((f) => (
          <a key={f.id} className="card" href={`#/notes/${f.id}`}>
            <strong>{f.name}</strong>
            <span className="muted">{plural(f.docs, 'PDF')} · {plural(f.terms, 'term')}</span>
            {f.due > 0 && <span className="badge warn">{f.due} to review</span>}
            {f.busy && <span className="badge info">working</span>}
          </a>
        ))}
      </div>
    </div>
  );
}

// ── One folder ─────────────────────────────────────────────────────────
function Folder({ id, tab }: { id: string; tab: Tab }) {
  const { ai } = useApp();
  const [folder, setFolder] = useState<NoteFolder | null>(null);
  const [docs, setDocs] = useState<NoteDoc[]>([]);
  const [docFilter, setDocFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [onlyReview, setOnlyReview] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [uploading, setUploading] = useState('');
  const [dragging, setDragging] = useState(false);
  const [newName, setNewName] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await api.noteFolder(id);
    setFolder(r.folder);
    setDocs(r.docs);
  }, [id]);
  useEffect(() => {
    load().catch((e) => setErrors([e.message]));
  }, [load]);

  const busy = docs.some((d) => BUSY.includes(d.status));
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => load().catch(() => {}), 1500);
    return () => clearInterval(t);
  }, [busy, load]);

  const attempt = async (fn: () => Promise<unknown>) => {
    setErrors([]);
    try {
      await fn();
      await load();
    } catch (e: any) {
      setErrors([e.message]);
    }
  };

  const upload = async (files: File[]) => {
    const failed: string[] = [];
    setErrors([]);
    for (const [i, f] of files.entries()) {
      setUploading(`Uploading ${i + 1} of ${files.length}: ${f.name}`);
      try {
        if (f.size > MAX_MB * 1024 * 1024) throw new Error(`larger than ${MAX_MB} MB`);
        await api.uploadPdf(id, f);
      } catch (e: any) {
        failed.push(`${f.name}: ${e.message}`);
      }
    }
    setUploading('');
    setErrors(failed);
    load().catch(() => {});
  };

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return docs
      .filter((d) => docFilter === 'all' || d.id === docFilter)
      .flatMap((d) => d.terms.map((t) => ({ d, t })))
      .filter(({ t }) => (!onlyReview || t.needsReview) && (!q || `${t.term} ${t.topic} ${t.definition} ${t.question} ${t.answer}`.toLowerCase().includes(q)));
  }, [docs, docFilter, query, onlyReview]);
  const topics = useMemo(() => {
    const m = new Map<string, typeof rows>();
    for (const r of rows) m.set(r.t.topic, [...(m.get(r.t.topic) || []), r]);
    return [...m].sort((a, b) => a[0].localeCompare(b[0]));
  }, [rows]);
  const total = docs.reduce((n, d) => n + d.terms.length, 0);
  const toReview = docs.reduce((n, d) => n + d.terms.filter((t) => t.needsReview).length, 0);

  if (!folder) return <div className="page">{errors[0] ? <div className="notice bad" role="alert">{errors[0]}</div> : 'Loading…'}</div>;

  return (
    <div className="page stack">
      <a href="#/notes">← All folders</a>
      <div className="row">
        {newName === null ? (
          <>
            <h1 style={{ margin: 0 }}>{folder.name}</h1>
            <button className="ghost small" onClick={() => setNewName(folder.name)}>Rename</button>
          </>
        ) : (
          <form className="row" onSubmit={(e) => { e.preventDefault(); attempt(async () => { await api.renameNoteFolder(id, newName); setNewName(null); }); }}>
            <input aria-label="Folder name" autoFocus style={{ width: 280 }} maxLength={80} value={newName} onChange={(e) => setNewName(e.target.value)} />
            <button className="small primary">Save</button>
            <button type="button" className="small ghost" onClick={() => setNewName(null)}>Cancel</button>
          </form>
        )}
        <span className="spacer" />
        <button
          className="ghost danger"
          onClick={() => {
            if (window.confirm(`Delete "${folder.name}" with its ${plural(docs.length, 'PDF')} and ${plural(total, 'term')}? This cannot be undone.`))
              api.deleteNoteFolder(id).then(() => go('/notes')).catch((e) => setErrors([e.message]));
          }}
        >
          Delete folder
        </button>
        {total > 0 && <a className="btn" href={`/api/notes/folders/${id}/pdf`}>Download PDF</a>}
        {total > 0 && <a className="btn btn-primary" href={`/api/notes/folders/${id}/xlsx`}>Download Excel</a>}
      </div>
      {busy && total > 0 && <small className="muted">Notes are still being written. Downloads have what is finished so far.</small>}
      <div className="tabs" style={{ marginBottom: 0 }}>
        <button className={tab === 'notes' ? 'on' : ''} aria-current={tab === 'notes' ? 'page' : undefined} onClick={() => go(`/notes/${id}`)}>Notes</button>
        <button className={tab === 'ask' ? 'on' : ''} aria-current={tab === 'ask' ? 'page' : undefined} onClick={() => go(`/notes/${id}/ask`)}>Ask</button>
        <button className={tab === 'quiz' ? 'on' : ''} aria-current={tab === 'quiz' ? 'page' : undefined} onClick={() => go(`/notes/${id}/quiz`)}>Quiz</button>
      </div>
      {tab === 'ask' ? <NoteChatPanel folderId={id} docs={docs} /> : tab === 'quiz' ? <QuizPanel key={`${id}-${total > 0}`} folderId={id} docs={docs} /> : <>

      <label
        className={`dropzone ${dragging ? 'on' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); if (!uploading) upload([...e.dataTransfer.files]); }}
      >
        <input type="file" accept="application/pdf,.pdf" multiple disabled={!!uploading} onChange={(e) => { const f = [...(e.target.files || [])]; e.target.value = ''; if (f.length) upload(f); }} />
        <strong>{uploading || 'Choose PDFs or drop them here'}</strong>
        <small>
          {ai?.active === 'ai'
            ? `Scanned pages are read on this computer. The text is then sent to your AI provider (${ai.provider === 'claude-cli' ? 'Claude' : ai.model}).`
            : 'You can upload now; writing notes needs an AI provider (see Settings).'}
        </small>
      </label>
      {errors.map((e) => <div key={e} className="notice bad" role="alert">{e}</div>)}

      {docs.map((d) => (
        <DocRow key={d.id} d={d} attempt={attempt} onDeleted={() => docFilter === d.id && setDocFilter('all')} />
      ))}

      {total > 0 && (
        <div className="row">
          <input type="search" aria-label="Search notes" placeholder="Search notes" style={{ width: 240 }} value={query} onChange={(e) => setQuery(e.target.value)} />
          <select aria-label="Show notes from" style={{ width: 'auto', maxWidth: 320 }} value={docFilter} onChange={(e) => setDocFilter(e.target.value)}>
            <option value="all">All PDFs</option>
            {docs.map((d) => <option key={d.id} value={d.id}>{d.fileName}</option>)}
          </select>
          {(toReview > 0 || onlyReview) && <button className={`small ${onlyReview ? 'primary' : ''}`} onClick={() => setOnlyReview(!onlyReview)}>To check ({toReview})</button>}
          <span className="spacer" />
          <small className="muted">{plural(rows.length, 'term')}</small>
        </div>
      )}
      {topics.map(([topic, list]) => (
        <section key={topic}>
          <h2 className="section-title">{topic}</h2>
          <div className="stack" style={{ gap: '0.5rem' }}>
            {list.map(({ d, t }) => <Term key={t.id} d={d} t={t} attempt={attempt} />)}
          </div>
        </section>
      ))}
      {total > 0 && !rows.length && <p className="muted">No terms match.</p>}
      </>}
    </div>
  );
}

type Attempt = (fn: () => Promise<unknown>) => Promise<void>;

function DocRow({ d, attempt, onDeleted }: { d: NoteDoc; attempt: Attempt; onDeleted: () => void }) {
  const status: Record<NoteDoc['status'], [string, string]> = {
    queued: ['', 'Waiting'],
    reading: ['info', d.pageCount ? `Reading page ${Math.min(d.pagesRead + 1, d.pageCount)} of ${d.pageCount}` : 'Opening'],
    writing: ['info', `Writing notes: section ${Math.min(d.sectionsDone.length + 1, d.sectionCount)} of ${d.sectionCount}`],
    ready: ['good', 'Ready'],
    needs_ai: ['warn', 'Needs AI'],
    paused: ['warn', 'Paused'],
    error: ['bad', 'Could not read'],
  };
  const [cls, label] = status[d.status];
  const progress = d.status === 'reading' && d.pageCount ? d.pagesRead / d.pageCount : d.status === 'writing' && d.sectionCount ? d.sectionsDone.length / d.sectionCount : null;
  return (
    <div className="card note-doc">
      <div className="row">
        <a href={`/api/notes/pdfs/${d.id}/file`} target="_blank" rel="noreferrer"><strong>{d.fileName}</strong></a>
        <span className={`badge ${cls}`}>{label}</span>
        <small className="muted">
          {[d.pageCount ? plural(d.pageCount, 'page') : '', d.terms.length ? plural(d.terms.length, 'term') : '', d.ocrPages.length ? `${plural(d.ocrPages.length, 'scanned page')}` : ''].filter(Boolean).join(' · ')}
        </small>
        <span className="spacer" />
        {d.status === 'ready' && (
          <button
            className="small ghost"
            onClick={() => {
              const kept = d.terms.filter((t) => t.edited).length;
              if (window.confirm(`Write the notes for "${d.fileName}" again? This uses your AI provider and replaces ${plural(d.terms.length - kept, 'term')}.${kept ? ` The ${plural(kept, 'term')} you edited will be kept.` : ''}`))
                attempt(() => api.rewritePdf(d.id));
            }}
          >
            Rewrite notes
          </button>
        )}
        {BUSY.includes(d.status) && <button className="small" onClick={() => attempt(() => api.pausePdf(d.id))}>Pause</button>}
        {['paused', 'needs_ai', 'error'].includes(d.status) && (
          <button className="small primary" onClick={() => attempt(() => api.resumePdf(d.id))}>{d.status === 'needs_ai' ? 'Write notes' : d.status === 'error' ? 'Try again' : 'Resume'}</button>
        )}
        <button
          className="small ghost danger"
          onClick={() => {
            if (window.confirm(`Delete "${d.fileName}" and its ${plural(d.terms.length, 'term')}?`)) attempt(async () => { await api.deletePdf(d.id); onDeleted(); });
          }}
        >
          Delete
        </button>
      </div>
      {progress !== null && <div className="note-progress" aria-hidden="true"><span style={{ width: `${Math.round(progress * 100)}%` }} /></div>}
      {d.message && <small className={d.status === 'error' ? 'bad-text' : 'muted'}>{d.message}</small>}
      {d.unclearPages.length > 0 && (
        <small className="muted">
          Hard to read, check against the PDF:{' '}
          {d.unclearPages.slice(0, 30).map((p, i) => <span key={p}>{i ? ', ' : ''}<PageLink d={d} p={p} /></span>)}
          {d.unclearPages.length > 30 && ` and ${d.unclearPages.length - 30} more`}
        </small>
      )}
    </div>
  );
}

const PageLink = ({ d, p }: { d: NoteDoc; p: number }) => <a href={`/api/notes/pdfs/${d.id}/file#page=${p}`} target="_blank" rel="noreferrer">page {p}</a>;

const EDIT: ['topic' | 'term' | 'definition' | 'example' | 'question' | 'answer', string, number][] = [
  ['topic', 'Topic', 1],
  ['term', 'Term', 1],
  ['definition', 'Definition', 3],
  ['example', 'Example', 3],
  ['question', 'Likely question', 2],
  ['answer', 'Interview answer', 6],
];

function Term({ d, t, attempt }: { d: NoteDoc; t: NoteTerm; attempt: Attempt }) {
  const [draft, setDraft] = useState<NoteTerm | null>(null);
  return (
    <details className="card note-term">
      <summary>
        <strong>{t.term}</strong>
        {t.needsReview && <span className="badge warn">check this</span>}
        {t.edited && <span className="badge">edited</span>}
      </summary>
      {draft ? (
        <form onSubmit={(e) => { e.preventDefault(); attempt(async () => { await api.updateTerm(d.id, draft); setDraft(null); }); }}>
          {EDIT.map(([k, label, rows]) => (
            <div className="field" key={k}>
              <label htmlFor={`${t.id}-${k}`}>{label}</label>
              {rows === 1 ? (
                <input id={`${t.id}-${k}`} required={k === 'term'} value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
              ) : (
                <textarea id={`${t.id}-${k}`} rows={rows} value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
              )}
            </div>
          ))}
          <div className="row">
            <button className="primary">Save</button>
            <button type="button" className="ghost" onClick={() => setDraft(null)}>Cancel</button>
          </div>
        </form>
      ) : (
        <>
          <p>{t.definition}</p>
          <p>
            <strong>Example.</strong> {t.example} {t.example && t.exampleSource === 'ai' && <span className="badge">AI-added</span>}
          </p>
          <div className="model-body">
            <strong>{t.question}</strong>
            <br />
            {t.answer}
          </div>
          <div className="row" style={{ marginTop: '0.6rem' }}>
            <small className="muted">
              {d.fileName}
              {t.pages.map((p) => <span key={p}>, <PageLink d={d} p={p} /></span>)}
            </small>
            <span className="spacer" />
            <button className="small" onClick={() => setDraft(t)}>Edit</button>
            <button className="small ghost danger" onClick={() => window.confirm(`Delete "${t.term}"?`) && attempt(() => api.deleteTerm(d.id, t.id))}>Delete</button>
          </div>
        </>
      )}
    </details>
  );
}
