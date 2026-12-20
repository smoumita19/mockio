import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../api';
import type { QuizVerdict, StudyAttempt, StudyProgress, StudyQuestion } from '../../shared/types';
import { CONFIDENCE_CHOICES, CONFIDENCE_LABELS, DIFFICULTY_LABELS, MASTERY_PASSES, STUDY_LEVEL_LABELS, STUDY_TYPE_LABELS } from '../../shared/types';
import { isDue } from '../../shared/studySearch';
import Markdown from './Markdown';
import Segmented from './Segmented';

export type StudyView = 'quick' | 'deep' | 'test';
const VIEWS: [StudyView, string, string][] = [
  ['quick', 'Quick', 'The interview answer, with details you can open'],
  ['deep', 'In depth', 'Everything open'],
  ['test', 'Test myself', 'The answer stays hidden until you have tried'],
];
/** In the order of the keys 1, 2 and 3. */
const RATINGS: [QuizVerdict, string][] = [['wrong', 'Missed it'], ['partly', 'Partly'], ['right', 'Got it']];

/** Saves a change and says whether it worked. */
export type SaveProgress = (change: Promise<StudyProgress>) => Promise<boolean>;

const dueText = (p?: StudyProgress) =>
  !p?.dueAt ? '' : isDue(p) ? 'Due for review now' : `Next review ${new Date(p.dueAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;

/** One question with its answer. Give it a `key` of question and view, so that each starts fresh. */
export default function StudyReader({ q, p, view, setView, at, total, onPrev, onNext, save, onDelete }: {
  q: StudyQuestion;
  p?: StudyProgress;
  view: StudyView;
  setView: (v: StudyView) => void;
  at: number;
  total: number;
  onPrev?: () => void;
  onNext?: () => void;
  save: SaveProgress;
  onDelete: () => void;
}) {
  const [shown, setShown] = useState(view !== 'test');
  const [rating, setRating] = useState<'' | 'saving' | 'saved'>('');
  const heading = useRef<HTMLHeadingElement>(null);
  const bookmark = () => save(api.updateStudy(q.id, { bookmarked: !p?.bookmarked }));
  const rate = async (r: QuizVerdict) => {
    if (rating) return;
    setRating('saving');
    setRating((await save(api.rateStudy(q.id, r))) ? 'saved' : '');
  };

  useEffect(() => {
    const el = heading.current;
    if (el && (el.getBoundingClientRect().top < 70 || window.innerWidth <= 900)) el.scrollIntoView({ block: 'start' });
  }, []);
  // No dependency list: the handler always needs the latest state.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      if (e.key === 'b') bookmark();
      if (view !== 'test') return;
      if (e.key === ' ' && !shown && !/^(BUTTON|A|SUMMARY)$/.test(el.tagName)) {
        e.preventDefault();
        setShown(true);
      } else if (shown && ['1', '2', '3'].includes(e.key)) rate(RATINGS[Number(e.key) - 1][0]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <article className="card study-reader">
      <header>
        <div className="row">
          <a href="#/study">All topics</a>
          <small className="muted">{q.technology} › {q.topic} › {q.subtopic}</small>
          <span className="spacer" />
          {at >= 0 && <small className="muted">{at + 1} of {total}</small>}
          <button className="small" disabled={!onPrev} onClick={onPrev} title="Previous (k or ←)">Previous</button>
          <button className="small" disabled={!onNext} onClick={onNext} title="Next (j or →)">Next</button>
        </div>
        <h2 className="study-question" ref={heading}>{q.question}</h2>
        <div className="row">
          <span className="badge">{DIFFICULTY_LABELS[q.difficulty]}</span>
          <span className="badge">{STUDY_TYPE_LABELS[q.type]}</span>
          <small className="muted">{q.levels.map((l) => STUDY_LEVEL_LABELS[l]).join(', ')}</small>
          <span className="spacer" />
          <button className="small ghost" aria-pressed={!!p?.bookmarked} onClick={bookmark} title="Bookmark (b)">{p?.bookmarked ? '★ Bookmarked' : '☆ Bookmark'}</button>
          <Segmented small label="How to study" options={VIEWS} value={view} onChange={setView} />
        </div>
      </header>

      {shown ? (
        <>
          {q.simple && (
            <section className="study-simple">
              <h3>In plain words</h3>
              <Markdown text={q.simple} />
            </section>
          )}
          <section className="study-answer">
            <h3>Interview answer</h3>
            <Markdown text={q.answer} />
          </section>
          {view === 'test' && (
            <div className="study-rate" role="status">
              {rating === 'saved' ? (
                <>
                  <span>Saved. {dueText(p)}.</span>
                  {onNext && <button className="small primary" onClick={onNext}>Next question</button>}
                </>
              ) : (
                <>
                  <strong>How did you do?</strong>
                  {RATINGS.map(([r, text], i) => <button key={r} className="small" disabled={rating === 'saving'} onClick={() => rate(r)}>{i + 1} · {text}</button>)}
                </>
              )}
            </div>
          )}
          <Details q={q} open={view === 'deep'} />
          <Footer q={q} p={p} save={save} onDelete={onDelete} />
        </>
      ) : (
        <div>
          <p>Say your answer aloud first, as you would in an interview.</p>
          <button className="primary" onClick={() => setShown(true)}>Show the answer</button> <small className="muted">or press space</small>
        </div>
      )}
    </article>
  );
}

function Part({ title, open, children }: { title: string; open: boolean; children: ReactNode }) {
  return (
    <details className="study-part" open={open}>
      <summary>{title}</summary>
      <div>{children}</div>
    </details>
  );
}

const Bullets = ({ items }: { items: string[] }) => <Markdown text={items.map((x) => `- ${x}`).join('\n')} />;

/** Everything behind the answer. Parts that a question does not have are left out. */
function Details({ q, open }: { q: StudyQuestion; open: boolean }) {
  const parts: [string, ReactNode][] = [];
  if (q.internals) parts.push(['How it works inside', <Markdown text={q.internals} />]);
  if (q.example) parts.push(['Practical example', <Markdown text={q.example} />]);
  if (q.code) parts.push(['Code', <pre><code>{q.code}</code></pre>]);
  if (q.pros.length) parts.push(['Advantages', <Bullets items={q.pros} />]);
  if (q.cons.length) parts.push(['Disadvantages', <Bullets items={q.cons} />]);
  if (q.alternatives) parts.push(['Alternatives and trade-offs', <Markdown text={q.alternatives} />]);
  if (q.mistakes.length) parts.push(['Common mistakes', <Bullets items={q.mistakes} />]);
  return (
    <>
      {parts.length > 0 && (
        <section>
          <h3>More detail</h3>
          {parts.map(([title, body]) => <Part key={title} title={title} open={open}>{body}</Part>)}
        </section>
      )}
      {q.followUps.length > 0 && (
        <section>
          <h3>Follow-up questions</h3>
          {q.followUps.map((f) => <Part key={f.question} title={f.question} open={open}><Markdown text={f.answer} /></Part>)}
        </section>
      )}
    </>
  );
}

/** What the user knows, past attempts, and where the answer comes from. */
function Footer({ q, p, save, onDelete }: { q: StudyQuestion; p?: StudyProgress; save: SaveProgress; onDelete: () => void }) {
  const confidence = p?.confidence || 'not_started';
  return (
    <footer className="study-foot">
      <div className="row">
        <Segmented small label="My confidence" options={CONFIDENCE_CHOICES.map((c) => [c, CONFIDENCE_LABELS[c]])} value={confidence} onChange={(c) => save(api.updateStudy(q.id, { confidence: c }))} />
        {confidence === 'mastered' ? <span className="badge good">Mastered</span> : <small className="muted">Mastered: {p?.passes || 0} of {MASTERY_PASSES} reviews passed</small>}
        <small className="muted">{dueText(p)}</small>
      </div>
      {!!p?.attempts.length && (
        <details>
          <summary>History ({p.attempts.length})</summary>
          <ul className="resume-points">
            {[...p.attempts].reverse().slice(0, 10).map((a) => <Attempt key={a.ts} a={a} />)}
          </ul>
        </details>
      )}
      <div className="study-sources">
        <CheckBadge q={q} p={p} />
        {q.sources.map((s) => <a key={s.url} href={s.url} target="_blank" rel="noreferrer noopener">{s.title}</a>)}
      </div>
      <div className="row">
        <button className="small" onClick={() => save(api.updateStudy(q.id, { verified: !p?.verifiedAt }))}>{p?.verifiedAt ? 'Undo my check' : 'I checked this answer'}</button>
        {q.origin !== 'built-in' && <button className="small ghost danger" onClick={() => confirm('Delete this question and your progress on it?') && onDelete()}>Delete</button>}
      </div>
    </footer>
  );
}

function Attempt({ a }: { a: StudyAttempt }) {
  const result = { right: 'got it', partly: 'partly', wrong: 'missed' }[a.result];
  return (
    <li>
      {new Date(a.ts).toLocaleDateString()}: {result}
      {a.via === 'interview' && <> in <a href={`#/review/${a.sessionId}`}>an interview</a></>}
      {!a.counted && ' (practice only, schedule unchanged)'}
    </li>
  );
}

function CheckBadge({ q, p }: { q: StudyQuestion; p?: StudyProgress }) {
  if (p?.verifiedAt) return <span className="badge good">Checked by you</span>;
  if (q.verification === 'checked')
    return <span className="badge info" title="Written by AI. Its key facts were checked against the sources below, but no human expert has reviewed it.">AI-written, checked against sources {q.checkedOn}</span>;
  return <span className="badge warn">{q.origin === 'import' ? 'Imported, not checked' : q.origin === 'mock' ? 'From a mock interview, AI-written, not checked' : 'AI-written, not checked'}</span>;
}
