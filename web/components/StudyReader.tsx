import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, go } from '../api';
import type { QuizVerdict, StudyAttempt, StudyExtras, StudyProgress, StudyQuestion, TeachSummary } from '../../shared/types';
import { CONFIDENCE_CHOICES, CONFIDENCE_LABELS, DIFFICULTY_LABELS, MASTERY_PASSES, STUDY_LEVEL_LABELS, STUDY_TYPE_LABELS } from '../../shared/types';
import { isDue } from '../../shared/studySearch';
import { AnswerDiagram } from './Diagram';
import Markdown, { Blocks } from './Markdown';
import { parseMarkdown, type Block, type Inline } from '../../shared/markdown';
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

const letter = (i: number) => String.fromCharCode(65 + i);
/** A multiple-choice question with usable options. */
export const isChoice = (q: StudyQuestion) => q.type === 'choice' && !!q.choices?.length && q.correct !== undefined && !!q.choices[q.correct];

const dueText = (p?: StudyProgress) =>
  !p?.dueAt ? '' : isDue(p) ? 'Due for review now' : `Next review ${new Date(p.dueAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;

/** One question with its answer. Give it a `key` of question and view, so that each starts fresh. */
export default function StudyReader({ q, p, extras, teachings, ai, onExtras, view, setView, at, total, onPrev, onNext, save, onDelete, onEdit }: {
  q: StudyQuestion;
  p?: StudyProgress;
  extras?: StudyExtras;
  /** This question's teaching sessions, newest first. */
  teachings: TeachSummary[];
  /** Whether an AI provider is connected, for diagrams. */
  ai: boolean;
  onExtras: (x: StudyExtras) => void;
  view: StudyView;
  setView: (v: StudyView) => void;
  at: number;
  total: number;
  onPrev?: () => void;
  onNext?: () => void;
  save: SaveProgress;
  onDelete: () => void;
  onEdit: () => void;
}) {
  const choice = isChoice(q);
  const [shown, setShown] = useState(view !== 'test' && !choice);
  const [picked, setPicked] = useState<number | null>(null);
  const [rating, setRating] = useState<'' | 'saving' | 'saved'>('');
  const heading = useRef<HTMLHeadingElement>(null);
  const bookmark = () => save(api.updateStudy(q.id, { bookmarked: !p?.bookmarked }));
  const rate = async (r: QuizVerdict) => {
    if (rating) return;
    setRating('saving');
    setRating((await save(api.rateStudy(q.id, r))) ? 'saved' : '');
  };
  /** Choosing an option shows the answer and records the result, once per opening. */
  const pick = (i: number) => {
    if (shown || picked !== null) return;
    setPicked(i);
    setShown(true);
    rate(i === q.correct ? 'right' : 'wrong');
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
      if (choice) {
        const n = Number(e.key);
        if (!shown && n >= 1 && n <= q.choices!.length) pick(n - 1);
        return;
      }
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
          {q.priority && <span className="badge accent" title="Priority">{q.priority}</span>}
          <small className="muted">{q.levels.map((l) => STUDY_LEVEL_LABELS[l]).join(', ')}</small>
          <span className="spacer" />
          <button className="small ghost" aria-pressed={!!p?.bookmarked} onClick={bookmark} title="Bookmark (b)">{p?.bookmarked ? '★ Bookmarked' : '☆ Bookmark'}</button>
          <Segmented small label="How to study" options={VIEWS} value={view} onChange={setView} />
        </div>
      </header>

      {choice && <Options q={q} picked={picked} shown={shown} onPick={pick} />}
      {choice && shown && (
        <div className="study-rate" role="status">
          {picked === null ? <span className="muted">Answer shown. Nothing was recorded.</span> : (
            <>
              <strong>{picked === q.correct ? 'Right.' : `Not quite. The answer is ${letter(q.correct!)}.`}</strong>
              {rating === 'saved' && <span>{dueText(p)}.</span>}
              {rating === 'saved' && onNext && <button className="small primary" onClick={onNext}>Next question</button>}
            </>
          )}
        </div>
      )}
      {shown ? (
        <>
          {q.simple && (
            <section className="study-simple">
              <h3><span aria-hidden>💡</span> In plain words</h3>
              <Markdown text={q.simple} />
            </section>
          )}
          <AnswerDiagram q={q} extras={extras} ai={ai} onExtras={onExtras} />
          <section className="study-answer">
            <h3>{choice ? 'Explanation' : 'Interview answer'}</h3>
            {q.answer ? <Answer text={q.answer} terms={q.keywords} /> : <p className="muted">No answer yet. Your sheet lists this question without one. Practise it aloud, then write your answer with Edit.</p>}
          </section>
          {q.mistakes.length > 0 && (
            <section className="study-callout bad">
              <h3><span aria-hidden>✕</span> Don't say or do</h3>
              <Bullets items={q.mistakes} />
            </section>
          )}
          {(q.pros.length > 0 || q.cons.length > 0) && (
            <div className="study-proscons">
              {q.pros.length > 0 && <section className="study-callout good"><h3><span aria-hidden>+</span> Advantages</h3><Bullets items={q.pros} /></section>}
              {q.cons.length > 0 && <section className="study-callout warn"><h3><span aria-hidden>−</span> Disadvantages</h3><Bullets items={q.cons} /></section>}
            </div>
          )}
          {view === 'test' && !choice && (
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
          <Footer q={q} p={p} teachings={teachings} save={save} onDelete={onDelete} onEdit={onEdit} />
        </>
      ) : choice ? (
        <div className="row">
          <small className="muted">Choose an option, or press 1 to {q.choices!.length}.</small>
          <button className="small ghost" onClick={() => setShown(true)}>Show the answer</button>
        </div>
      ) : (
        <div>
          <p>Say your answer aloud first, as you would in an interview. Or teach it to a learner who asks questions back, to find out what you really understand.</p>
          <button className="primary" onClick={() => setShown(true)}>Show the answer</button>
          <TeachButton q={q} ai={ai} going={teachings.find((t) => t.status === 'active')} />
          <div style={{ marginTop: 8 }}><small className="muted">Space shows the answer.</small></div>
        </div>
      )}
    </article>
  );
}

/** Starts teaching this question to the AI learner, or goes back to an unfinished session. */
function TeachButton({ q, ai, going }: { q: StudyQuestion; ai: boolean; going?: TeachSummary }) {
  const [state, setState] = useState<'' | 'busy' | 'needs-ai'>('');
  const [err, setErr] = useState('');
  const start = async () => {
    if (going) return go(`/teach/${going.id}`);
    if (!ai) return setState('needs-ai');
    setState('busy');
    setErr('');
    try {
      go(`/teach/${(await api.startTeaching(q.id)).teaching.id}`);
    } catch (e: any) {
      setErr(e.message);
      setState('');
    }
  };
  return (
    <>
      {' '}<button onClick={start} disabled={state === 'busy'}>{state === 'busy' ? 'Getting the learner ready…' : going ? 'Continue teaching' : 'Teach it'}</button>
      {state === 'needs-ai' && <div className="notice warn" role="status" style={{ marginTop: 10 }}>Teaching needs an AI provider. <a href="#/settings">Connect one in Settings</a>.</div>}
      {err && <div className="notice bad" role="alert" style={{ marginTop: 10 }}>{err}</div>}
    </>
  );
}

/** The options of a multiple-choice question. Once answered, the right one and the one picked are marked. */
function Options({ q, picked, shown, onPick }: { q: StudyQuestion; picked: number | null; shown: boolean; onPick: (i: number) => void }) {
  return (
    <div className="quiz-options" role="group" aria-label="Options">
      {q.choices!.map((c, i) => {
        const state = !shown ? '' : i === q.correct ? 'right' : i === picked ? 'wrong' : 'off';
        return (
          <button key={i} className={state} disabled={shown} onClick={() => onPick(i)}>
            <span><strong>{letter(i)}.</strong> {c}</span>
            {state === 'right' && <span className="badge good">Right answer</span>}
            {state === 'wrong' && <span className="badge bad">Your choice</span>}
          </button>
        );
      })}
    </div>
  );
}

type PartKind = 'inside' | 'example' | 'code' | 'alt' | 'follow';
const PART_ICONS: Record<PartKind, string> = { inside: '⚙', example: '▶', code: '</>', alt: '⇄', follow: 'Q' };

function Part({ title, kind, open, children }: { title: string; kind: PartKind; open: boolean; children: ReactNode }) {
  return (
    <details className={`study-part ${kind}`} open={open}>
      <summary><span className="study-part-icon" aria-hidden>{PART_ICONS[kind]}</span><span>{title}</span></summary>
      <div>{children}</div>
    </details>
  );
}

const Bullets = ({ items }: { items: string[] }) => <Markdown text={items.map((x) => `- ${x}`).join('\n')} />;

/** Splits off the first sentence of a paragraph, if more follows it. */
function firstSentence(runs: Inline[]): [Inline[], Inline[]] | null {
  for (let i = 0; i < runs.length; i++) {
    if (runs[i].code) continue;
    const m = /[.!?](\s+)(?=[A-Z`"(])/.exec(runs[i].text);
    if (!m) continue;
    const cut = m.index + 1;
    const lead = [...runs.slice(0, i), { ...runs[i], text: runs[i].text.slice(0, cut) }];
    const restText = runs[i].text.slice(cut + m[1].length);
    const rest = [...(restText ? [{ ...runs[i], text: restText }] : []), ...runs.slice(i + 1)];
    return rest.length ? [lead, rest] : null;
  }
  return null;
}

/**
 * The interview answer: its first sentence stands out as the short answer, and
 * the key words are marked where they first appear.
 */
function Answer({ text, terms }: { text: string; terms: string[] }) {
  const blocks = parseMarkdown(text);
  const seen = new Set<string>();
  const first = blocks[0];
  const split = first?.type === 'p' ? firstSentence(first.text) : null;
  if (!split) return <div className="study-answer-body"><Blocks blocks={blocks} terms={terms} seen={seen} /></div>;
  const rest: Block[] = [{ type: 'p', text: split[1] }, ...blocks.slice(1)];
  return (
    <>
      <div className="study-lead"><Blocks blocks={[{ type: 'p', text: split[0] }]} terms={terms} seen={seen} /></div>
      <div className="study-answer-body"><Blocks blocks={rest} terms={terms} seen={seen} /></div>
    </>
  );
}

/** Everything behind the answer. Parts that a question does not have are left out. */
function Details({ q, open }: { q: StudyQuestion; open: boolean }) {
  const parts: [string, PartKind, ReactNode][] = [];
  if (q.internals) parts.push(['How it works inside', 'inside', <Markdown text={q.internals} />]);
  if (q.example) parts.push(['Practical example', 'example', <Markdown text={q.example} />]);
  if (q.code) parts.push(['Code', 'code', <pre><code>{q.code}</code></pre>]);
  if (q.alternatives) parts.push(['Alternatives and trade-offs', 'alt', <Markdown text={q.alternatives} />]);
  return (
    <>
      {parts.length > 0 && (
        <section>
          <h3>More detail</h3>
          <div className="study-parts">
            {parts.map(([title, kind, body]) => <Part key={title} title={title} kind={kind} open={open}>{body}</Part>)}
          </div>
        </section>
      )}
      {q.followUps.length > 0 && (
        <section>
          <h3>Follow-up questions they may ask</h3>
          <div className="study-parts">
            {q.followUps.map((f) => <Part key={f.question} title={f.question} kind="follow" open={open}><Markdown text={f.answer} /></Part>)}
          </div>
        </section>
      )}
    </>
  );
}

/** What the user knows, past attempts, and where the answer comes from. */
function Footer({ q, p, teachings, save, onDelete, onEdit }: { q: StudyQuestion; p?: StudyProgress; teachings: TeachSummary[]; save: SaveProgress; onDelete: () => void; onEdit: () => void }) {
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
      {teachings.some((t) => t.stopped) && (
        <details>
          <summary>Teaching sessions stopped early ({teachings.filter((t) => t.stopped).length})</summary>
          <ul className="resume-points">
            {teachings.filter((t) => t.stopped).slice(0, 10).map((t) => <li key={t.id}><a href={`#/teach/${t.id}`}>{new Date(t.startedAt).toLocaleDateString()}</a></li>)}
          </ul>
        </details>
      )}
      <div className="study-sources">
        <CheckBadge q={q} p={p} />
        {q.sources.map((s) => <a key={s.url} href={s.url} target="_blank" rel="noreferrer noopener">{s.title}</a>)}
      </div>
      <div className="row">
        <button className="small" onClick={() => save(api.updateStudy(q.id, { verified: !p?.verifiedAt }))}>{p?.verifiedAt ? 'Undo my check' : 'I checked this answer'}</button>
        {q.origin !== 'built-in' && <button className="small" onClick={onEdit}>Edit</button>}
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
      {a.via === 'teach' && <> by <a href={`#/teach/${a.sessionId}`}>teaching it</a></>}
      {!a.counted && ' (practice only, schedule unchanged)'}
    </li>
  );
}

function CheckBadge({ q, p }: { q: StudyQuestion; p?: StudyProgress }) {
  if (p?.verifiedAt) return <span className="badge good">Checked by you</span>;
  if (q.verification === 'checked')
    return <span className="badge info" title="Written by AI. Its key facts were checked against the sources below, but no human expert has reviewed it.">AI-written, checked against sources {q.checkedOn}</span>;
  if (q.origin === 'manual') return <span className="badge good">Written by you</span>;
  const text = q.origin === 'import' ? (q.from ? `Imported from ${q.from.bookName} › ${q.from.sheet}, not checked` : 'Imported, not checked')
    : q.origin === 'mock' ? 'From a mock interview, AI-written, not checked' : 'AI-written, not checked';
  return <span className="badge warn">{text}{q.edited ? ' (edited by you)' : ''}</span>;
}
