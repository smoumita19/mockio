import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useApp } from '../main';
import CodeText from './CodeText';
import type { NoteDoc, Quiz, QuizOverview, QuizQuestion, QuizVerdict } from '../../shared/types';

const COUNTS = [5, 10, 20];
const VERDICT: Record<QuizVerdict, [string, string]> = { right: ['good', 'Correct'], partly: ['warn', 'Partly correct'], wrong: ['bad', 'Not correct'] };
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const scoreOf = (q: { right: number; partly: number; answered: number }) => `${q.right} of ${q.answered} correct${q.partly ? `, ${q.partly} partly` : ''}`;
const day = (ts: number) => new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** Quiz on one notes folder: start, answer one question at a time, results. */
export default function QuizPanel({ folderId, docs }: { folderId: string; docs: NoteDoc[] }) {
  const { ai } = useApp();
  const [info, setInfo] = useState<QuizOverview | null>(null);
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [index, setIndex] = useState(0);
  const [count, setCount] = useState(10);
  const [docId, setDocId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(() => api.quizOverview(folderId).then(setInfo).catch((e) => setError(e.message)), [folderId]);
  useEffect(() => {
    load();
  }, [load]);

  const open = (q: Quiz) => {
    setQuiz(q);
    setIndex(Math.max(0, q.questions.findIndex((x) => !x.result)));
  };
  const start = async (b: Parameters<typeof api.startQuiz>[1]) => {
    setBusy(true);
    setError('');
    try {
      open(await api.startQuiz(folderId, b));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const close = () => {
    setQuiz(null);
    setError('');
    load();
  };
  const end = async () => {
    if (!quiz || !window.confirm('End this quiz now? Questions you have not answered are left out.')) return;
    try {
      const q = await api.finishQuiz(quiz.id);
      if (q.questions.some((x) => x.result)) {
        setQuiz(q);
        setIndex(q.questions.length);
      } else close();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const ready = docs.filter((d) => d.terms.length);
  if (!info) return error ? <div className="notice bad" role="alert">{error}</div> : <p className="muted">Loading…</p>;

  if (quiz && index < quiz.questions.length)
    return (
      <Question
        key={quiz.questions[index].id}
        quiz={quiz}
        index={index}
        docs={docs}
        onAnswered={setQuiz}
        onNext={() => {
          const rest = quiz.questions.findIndex((x, i) => i > index && !x.result);
          setIndex(rest < 0 ? quiz.questions.length : rest);
        }}
        onEnd={end}
      />
    );
  if (quiz) return <Results quiz={quiz} docs={docs} busy={busy} error={error} onRetry={() => start({ missedFrom: quiz.id })} onClose={close} />;

  if (!info.terms) return <div className="card"><p className="muted" style={{ margin: 0 }}>Add a PDF on the Notes tab first. The quiz asks about its terms.</p></div>;
  return (
    <div className="stack">
      {info.current && (
        <div className="card row">
          <div>
            <strong>You have an unfinished quiz</strong>
            <div className="muted">{info.current.questions.filter((q) => q.result).length} of {info.current.questions.length} answered</div>
          </div>
          <span className="spacer" />
          <button className="primary" onClick={() => open(info.current!)}>Continue</button>
        </div>
      )}
      {info.due > 0 && (
        <div className="card row">
          <div>
            <strong>{plural(info.due, 'term')} to review today</strong>
            <div className="muted">You missed {info.due === 1 ? 'it' : 'these'} before.</div>
          </div>
          <span className="spacer" />
          <button className={info.current ? '' : 'primary'} disabled={busy} onClick={() => start({ review: true })}>Review now</button>
        </div>
      )}
      <div className="card">
        <h2>New quiz</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          {ai?.active === 'ai' ? 'Multiple-choice and short written questions, with an explanation after each answer.' : 'Multiple-choice questions from your definitions. Connect an AI provider in Settings to also get situation questions and written answers.'}
        </p>
        <div className="grid2" style={{ gap: '0 1rem' }}>
          <div className="field">
            <label>Questions</label>
            <div className="seg">
              {COUNTS.map((n) => <button key={n} className={count === n ? 'on' : ''} aria-pressed={count === n} onClick={() => setCount(n)}>{n}</button>)}
            </div>
            {!docId && info.terms < count && <small className="muted" style={{ display: 'block', marginTop: 4 }}>This folder has {plural(info.terms, 'term')}, so you will get {info.terms}.</small>}
          </div>
          {ready.length > 1 && (
            <div className="field">
              <label htmlFor="qz-doc">From</label>
              <select id="qz-doc" value={docId} onChange={(e) => setDocId(e.target.value)}>
                <option value="">The whole folder</option>
                {ready.map((d) => <option key={d.id} value={d.id}>{d.fileName}</option>)}
              </select>
            </div>
          )}
        </div>
        {error && <div className="notice bad" role="alert" style={{ marginBottom: 8 }}>{error}</div>}
        <button className={info.current || info.due ? '' : 'primary'} disabled={busy} onClick={() => start({ count, docId: docId || undefined })}>
          {busy ? (ai?.active === 'ai' ? 'Writing your questions… (usually under a minute)' : 'Preparing…') : 'Start quiz'}
        </button>
        {info.scheduled > 0 && info.nextDueAt && <p className="muted" style={{ margin: '0.8rem 0 0' }}>{plural(info.scheduled, 'missed term')} will come back for review, the next on {day(info.nextDueAt)}.</p>}
      </div>
      <div className="card row">
        <span><strong>Mock interview on these notes</strong> <span className="muted">Explain the topics aloud, with follow-up questions.</span></span>
        <span className="spacer" />
        <a className="btn" href={`#/practice/notes/${folderId}`}>Set up interview</a>
      </div>
      {info.history.length > 0 && (
        <div className="card">
          <h2>Past quizzes</h2>
          <ul className="quiz-history">
            {info.history.slice(0, 8).map((h) => (
              <li key={h.id}>
                <span>{day(h.at)}</span>
                <span>{scoreOf(h)}</span>
                <button className="small ghost" onClick={() => api.getQuiz(h.id).then((q) => { setQuiz(q); setIndex(q.questions.length); }).catch((e) => setError(e.message))}>View</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Question({ quiz, index, docs, onAnswered, onNext, onEnd }: { quiz: Quiz; index: number; docs: NoteDoc[]; onAnswered: (q: Quiz) => void; onNext: () => void; onEnd: () => void }) {
  const q = quiz.questions[index];
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const next = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (q.result) next.current?.focus();
    else heading.current?.focus();
  }, [!!q.result]);
  const send = async (b: Parameters<typeof api.answerQuiz>[2]) => {
    if (busy || q.result) return;
    setBusy(true);
    setError('');
    try {
      onAnswered(await api.answerQuiz(quiz.id, q.id, b));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const answered = quiz.questions.filter((x) => x.result).length;
  return (
    <div className="card quiz">
      <div className="row">
        <small className="muted">Question {index + 1} of {quiz.questions.length}</small>
        <span className="spacer" />
        {!quiz.finishedAt && <button className="small ghost" onClick={onEnd}>End quiz</button>}
      </div>
      <div className="note-progress" role="progressbar" aria-label="Questions answered" aria-valuemin={0} aria-valuemax={quiz.questions.length} aria-valuenow={answered}><span style={{ width: `${(answered / quiz.questions.length) * 100}%` }} /></div>
      <h2 ref={heading} tabIndex={-1} className="quiz-prompt"><CodeText text={q.prompt} /></h2>

      {q.type === 'choice' ? (
        <div className="quiz-options">
          {q.options!.map((o, i) => {
            const state = !q.result ? '' : i === q.correct ? 'right' : i === q.result.choice ? 'wrong' : 'off';
            return (
              <button key={i} className={state} disabled={busy || !!q.result} onClick={() => send({ choice: i })}>
                <span><CodeText text={o} /></span>
                {state === 'right' && <span className="badge good">Correct answer</span>}
                {state === 'wrong' && <span className="badge bad">Your answer</span>}
              </button>
            );
          })}
        </div>
      ) : q.result ? (
        q.result.text && <div className="quiz-mine"><small className="muted">Your answer</small><div style={{ whiteSpace: 'pre-wrap' }}>{q.result.text}</div></div>
      ) : (
        <textarea
          aria-label="Your answer"
          rows={4}
          maxLength={4000}
          placeholder="Answer in one to three sentences"
          value={text}
          disabled={busy}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && text.trim()) send({ text });
          }}
        />
      )}

      {error && <div className="notice bad" role="alert" style={{ marginTop: '0.8rem' }}>{error}</div>}
      {q.result ? (
        <div role="status">
          <Outcome q={q} docs={docs} />
          <button ref={next} className="primary" style={{ marginTop: '1rem' }} onClick={onNext}>{quiz.questions.some((x) => !x.result) ? 'Next question' : 'See results'}</button>
        </div>
      ) : (
        <div className="row" style={{ marginTop: '0.9rem' }}>
          {q.type === 'short' && <button className="primary" disabled={busy || !text.trim()} onClick={() => send({ text })}>{busy ? 'Checking…' : 'Check answer'}</button>}
          <button className="ghost" disabled={busy} onClick={() => send({ skip: true })}>I don't know</button>
        </div>
      )}
    </div>
  );
}

function Outcome({ q, docs }: { q: QuizQuestion; docs: NoteDoc[] }) {
  const r = q.result!;
  const [cls, label] = VERDICT[r.verdict];
  const live = docs.some((d) => d.id === q.docId);
  const page = q.pages[0];
  const source = `${q.fileName}${page ? `, page ${page}` : ''}`;
  return (
    <div className="quiz-outcome">
      <div className="row"><span className={`badge ${r.skipped ? '' : cls}`}>{r.skipped ? 'Skipped' : label}</span><strong>{q.term}</strong></div>
      {r.feedback && <p><CodeText text={r.feedback} /></p>}
      {q.answer && <p><strong>A good answer:</strong> <CodeText text={q.answer} /></p>}
      {q.explanation && <p><CodeText text={q.explanation} /></p>}
      <small className="muted">From {live ? <a href={`/api/notes/pdfs/${q.docId}/file${page ? `#page=${page}` : ''}`} target="_blank" rel="noreferrer">{source}</a> : `${source} (deleted)`}</small>
    </div>
  );
}

function Results({ quiz, docs, busy, error, onRetry, onClose }: { quiz: Quiz; docs: NoteDoc[]; busy: boolean; error: string; onRetry: () => void; onClose: () => void }) {
  const done = quiz.questions.filter((q) => q.result);
  const n = (v: QuizVerdict) => done.filter((q) => q.result!.verdict === v).length;
  const missed = done.filter((q) => q.result!.verdict !== 'right');
  return (
    <div className="stack">
      <div className="card">
        <h2 style={{ marginBottom: '0.2rem' }}>{scoreOf({ right: n('right'), partly: n('partly'), answered: done.length })}</h2>
        <p className="muted" style={{ marginTop: 0 }}>{missed.length ? `${plural(missed.length, 'missed term')} will come back for review tomorrow.` : 'Nothing to review from this quiz.'}</p>
        {error && <div className="notice bad" role="alert" style={{ marginBottom: 8 }}>{error}</div>}
        <div className="row">
          {missed.length > 0 && <button className="primary" disabled={busy} onClick={onRetry}>{busy ? 'Writing new questions…' : 'Practice the missed terms now'}</button>}
          <button className={missed.length ? '' : 'primary'} disabled={busy} onClick={onClose}>Back to quizzes</button>
        </div>
      </div>
      {[...missed, ...done.filter((q) => q.result!.verdict === 'right')].map((q) => (
        <details className="card note-term" key={q.id}>
          <summary>
            <strong><CodeText text={q.prompt} /></strong>
            <span className={`badge ${q.result!.skipped ? '' : VERDICT[q.result!.verdict][0]}`}>{q.result!.skipped ? 'Skipped' : VERDICT[q.result!.verdict][1]}</span>
          </summary>
          {q.type === 'choice' && (
            <>
              {q.result!.choice !== undefined && q.result!.choice !== q.correct && <p><strong>Your answer:</strong> {q.options![q.result!.choice]}</p>}
              <p><strong>Correct answer:</strong> {q.options![q.correct!]}</p>
            </>
          )}
          {q.result!.text && <p style={{ whiteSpace: 'pre-wrap' }}><strong>Your answer:</strong> {q.result!.text}</p>}
          <Outcome q={q} docs={docs} />
        </details>
      ))}
    </div>
  );
}
