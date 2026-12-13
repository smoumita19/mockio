import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useApp } from '../main';
import type { NoteChatMessage, NoteDoc, NoteSource } from '../../shared/types';
import { parseMarkdown, type Inline } from '../../shared/markdown';

const STARTERS = [
  'Explain the hardest idea in these notes in simple words.',
  'Which two concepts here are easiest to confuse, and how do they differ?',
  'Ask me an interview question from these notes and grade my answer.',
];

/** Questions and answers about one notes folder. */
export default function NoteChatPanel({ folderId, docs }: { folderId: string; docs: NoteDoc[] }) {
  const { ai } = useApp();
  const [messages, setMessages] = useState<NoteChatMessage[] | null>(null);
  const [text, setText] = useState('');
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    api.noteChat(folderId).then((c) => setMessages(c.messages)).catch((e) => setError(e.message));
  }, [folderId]);
  useEffect(() => {
    if (messages?.length || pending) end.current?.scrollIntoView({ block: 'nearest' });
  }, [messages, pending]);

  const ready = ai?.active === 'ai';
  const ask = async (q: string) => {
    q = q.trim();
    if (!q || pending || !ready) return;
    setPending(q);
    setText('');
    setError('');
    try {
      setMessages((await api.askNotes(folderId, q)).messages);
    } catch (e: any) {
      setError(e.message);
      setText((t) => t || q); // keep the question so it can be sent again
    } finally {
      setPending('');
      input.current?.focus();
    }
  };

  return (
    <div className="card note-chat">
      <div className="note-chat-log" role="log" aria-label="Conversation">
        {messages && !messages.length && !pending && (
          <div className="stack" style={{ gap: '0.5rem' }}>
            <p className="muted" style={{ margin: 0 }}>Ask anything about the PDFs in this folder. Answers link to the pages they came from.</p>
            {ready && STARTERS.map((s) => <button key={s} className="note-starter" onClick={() => ask(s)}>{s}</button>)}
          </div>
        )}
        {messages?.map((m) => (
          <div key={m.id} className={`msg ${m.who === 'user' ? 'candidate' : 'interviewer'}`}>
            {m.who === 'user' ? <div style={{ whiteSpace: 'pre-wrap' }}>{m.text}</div> : <Answer m={m} docs={docs} />}
          </div>
        ))}
        {pending && (
          <>
            <div className="msg candidate" style={{ whiteSpace: 'pre-wrap' }}>{pending}</div>
            <div className="thinking">Reading your notes…</div>
          </>
        )}
        <div ref={end} />
      </div>
      {error && <div className="notice bad" role="alert">{error}</div>}
      {ai && !ready && <div className="notice warn">Chat needs an AI provider. <a href="#/settings">Connect one in Settings</a>.</div>}
      <form className="composer" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
        <textarea
          ref={input}
          aria-label="Your question"
          placeholder="Ask about your notes"
          rows={2}
          maxLength={4000}
          value={text}
          disabled={!ready}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              ask(text);
            }
          }}
        />
        <div className="row" style={{ marginTop: '0.5rem' }}>
          <button className="primary" disabled={!ready || !!pending || !text.trim()}>Ask</button>
          <span className="spacer" />
          {!!messages?.length && (
            <>
              <a className="btn" href={`/api/notes/folders/${folderId}/chat/pdf`}>Download chat as PDF</a>
              <button
                type="button"
                className="ghost danger"
                disabled={!!pending}
                onClick={() => window.confirm('Clear this conversation? This cannot be undone.') && api.clearNoteChat(folderId).then((c) => setMessages(c.messages)).catch((e) => setError(e.message))}
              >
                Clear chat
              </button>
            </>
          )}
        </div>
      </form>
    </div>
  );
}

const Runs = ({ runs }: { runs: Inline[] }) => <>{runs.map((r, i) => (r.code ? <code key={i} style={r.bold ? { fontWeight: 700 } : undefined}>{r.text}</code> : r.bold ? <strong key={i}>{r.text}</strong> : r.text))}</>;

function Answer({ m, docs }: { m: NoteChatMessage; docs: NoteDoc[] }) {
  return (
    <div className="note-answer">
      {parseMarkdown(m.text).map((b, i) => {
        if (b.type === 'code') return <pre key={i}><code>{b.text}</code></pre>;
        if ('items' in b) {
          const items = b.items.map((it, n) => <li key={n}><Runs runs={it} /></li>);
          return b.type === 'ol' ? <ol key={i} start={b.start}>{items}</ol> : <ul key={i}>{items}</ul>;
        }
        return <p key={i}>{b.type === 'h' ? <strong><Runs runs={b.text} /></strong> : <Runs runs={b.text} />}</p>;
      })}
      {m.basis === 'general' && <span className="badge warn">Not in your PDFs: general knowledge</span>}
      {m.basis === 'mixed' && <span className="badge">Includes general knowledge</span>}
      {!!m.sources?.length && (
        <div className="note-sources">
          <span>Sources:</span>
          {m.sources.map((s, i) => <Source key={i} s={s} live={docs.some((d) => d.id === s.docId)} />)}
        </div>
      )}
    </div>
  );
}

function Source({ s, live }: { s: NoteSource; live: boolean }) {
  const label = `${s.term ? `${s.term} · ` : ''}${s.fileName}${s.page ? `, page ${s.page}` : ''}`;
  return live ? <a href={`/api/notes/pdfs/${s.docId}/file${s.page ? `#page=${s.page}` : ''}`} target="_blank" rel="noreferrer">{label}</a> : <span>{label} (deleted)</span>;
}
