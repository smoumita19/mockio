// Flip cards, Anki style, for the questions in the current list. Cards that
// are due come first, then a few new ones. Each card has its own schedule.
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import type { CardRating, StudyCard, StudyCardProgress, StudyExtras, StudyQuestion } from '../../shared/types';
import { CARD_RATINGS } from '../../shared/types';
import { ankiExport, cardsFor, deckFor } from '../../shared/studyCards';
import { aiPicture, OwnDiagram, SvgView } from './Diagram';
import Markdown from './Markdown';

const BATCH = 5;
const NEW_LIMITS = [10, 20, 50, 1000];
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const inDays = (at: number) => {
  const d = Math.round((at - Date.now()) / 86400000);
  return d < 1 ? 'later today' : d === 1 ? 'tomorrow' : `in ${d} days`;
};

export default function StudyCards({ questions, extras, progress, ai, label, onExtras, onProgress, onClose }: {
  questions: StudyQuestion[];
  extras: Record<string, StudyExtras>;
  progress: Record<string, StudyCardProgress>;
  ai: boolean;
  label: string;
  onExtras: (xs: StudyExtras[]) => void;
  onProgress: (p: StudyCardProgress) => void;
  onClose: () => void;
}) {
  const all = useMemo(() => questions.flatMap((q) => cardsFor(q, extras[q.id])), [questions, extras]);
  const byQuestion = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);
  const [newLimit, setNewLimit] = useState(() => Number(localStorage.getItem('cards-new')) || 20);
  // The queue is made once per round, so ratings do not reshuffle it.
  const [queue, setQueue] = useState<StudyCard[]>(() => deckFor(all, progress, newLimit));
  const [flipped, setFlipped] = useState(false);
  const [picture, setPicture] = useState(false);
  const [done, setDone] = useState(0);
  const [busy, setBusy] = useState(false);
  const [writing, setWriting] = useState<{ done: number; of: number } | null>(null);
  const [err, setErr] = useState('');
  const card = queue[0];
  const q = card && byQuestion.get(card.questionId);
  const due = all.filter((c) => progress[c.id] && progress[c.id].dueAt <= Date.now()).length;
  const fresh = all.filter((c) => !progress[c.id]).length;
  // Only questions with an answer: cards are written from it, never made up.
  const withoutAi = questions.filter((x) => !extras[x.id]?.cards?.length && (x.answer || x.simple));
  const unanswered = questions.filter((x) => !x.answer && !x.simple).length;
  const next = all.map((c) => progress[c.id]?.dueAt).filter((t): t is number => !!t && t > Date.now()).sort((a, b) => a - b)[0];

  const restart = (limit = newLimit) => {
    setQueue(deckFor(all, progress, limit));
    setFlipped(false);
    setDone(0);
  };
  useEffect(() => localStorage.setItem('cards-new', String(newLimit)), [newLimit]);

  const rate = async (r: CardRating) => {
    if (!card || busy) return;
    setBusy(true);
    try {
      const p = await api.reviewCard(card.id, r);
      onProgress(p);
      setErr('');
      // "Again" comes back a few cards later in this round.
      setQueue((old) => (r === 'again' ? [...old.slice(1, 4), old[0], ...old.slice(4)] : old.slice(1)));
      if (r !== 'again') setDone((n) => n + 1);
      setFlipped(false);
      setPicture(false);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const write = async () => {
    const todo = withoutAi.map((x) => x.id);
    const batches: string[][] = [];
    for (let i = 0; i < todo.length; i += BATCH) batches.push(todo.slice(i, i + BATCH));
    setWriting({ done: 0, of: todo.length });
    setErr('');
    const made: StudyExtras[] = [];
    let failed = '';
    let at = 0;
    const worker = async () => {
      while (at < batches.length) {
        const b = batches[at++];
        try {
          const r = await api.writeCards(b);
          made.push(...r.extras);
          onExtras(r.extras);
        } catch (e: any) {
          failed = e.message;
        }
        setWriting((w) => w && { ...w, done: Math.min(w.of, w.done + b.length) });
      }
    };
    await Promise.all([worker(), worker()]);
    setWriting(null);
    if (failed) setErr(`Some cards could not be written: ${failed}`);
    // Start a new round with the new cards.
    const merged = { ...extras, ...Object.fromEntries(made.map((x) => [x.id, x])) };
    setQueue(deckFor(questions.flatMap((x) => cardsFor(x, merged[x.id])), progress, newLimit));
    setFlipped(false);
  };

  const exportAnki = () => {
    const blob = new Blob([ankiExport(all, byQuestion)], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `mockio-cards-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'all'}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      if (e.key === 'Escape') return onClose();
      if (!card) return;
      if ((e.key === ' ' || e.key === 'Enter') && !flipped && !/^(BUTTON|A)$/.test(el.tagName)) {
        e.preventDefault();
        setFlipped(true);
      } else if (flipped && ['1', '2', '3', '4'].includes(e.key)) rate(CARD_RATINGS[Number(e.key) - 1][0]);
      else if (flipped && e.key === 'd') setPicture((x) => !x);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const pic = q && aiPicture(extras[q.id]);
  const diagram = q?.diagram ? <OwnDiagram text={q.diagram} /> : pic ? <SvgView svg={pic.source} /> : null;

  return (
    <section className="card stack study-cards" aria-label="Flip cards">
      <div className="row">
        <h2>Flip cards · {label}</h2>
        <small className="muted">{plural(all.length, 'card')} · {due} due · {fresh} new</small>
        <span className="spacer" />
        <select className="small" aria-label="New cards per round" title="New cards per round" value={newLimit} onChange={(e) => { const n = Number(e.target.value); setNewLimit(n); restart(n); }}>
          {NEW_LIMITS.map((n) => <option key={n} value={n}>{n >= 1000 ? 'All new cards' : `${n} new per round`}</option>)}
        </select>
        <button className="small ghost" onClick={exportAnki} disabled={!all.length} title="A text file for Anki: File › Import">Export to Anki</button>
        <button className="small ghost" onClick={onClose}>Close</button>
      </div>
      {ai && withoutAi.length > 0 && (
        <div className="row notice">
          {writing ? <span role="status">Writing cards… {writing.done} of {plural(writing.of, 'question')}</span> : (
            <>
              <span>{plural(withoutAi.length, 'question')} {withoutAi.length === 1 ? 'uses' : 'use'} cards made from the whole answer. The AI can split each into 3 to 6 small cards, one idea each.</span>
              <button className="small primary" onClick={write}>Write small cards with AI</button>
            </>
          )}
        </div>
      )}
      {err && <div className="notice bad" role="alert">{err}</div>}
      {unanswered > 0 && <small className="muted">{plural(unanswered, 'question')} in this list {unanswered === 1 ? 'has' : 'have'} no answer yet, so {unanswered === 1 ? 'it has' : 'they have'} no cards.</small>}

      {card && q ? (
        <>
          <div className="row"><small className="muted">{done} done · {queue.length} left in this round</small><span className="spacer" /><small className="muted">{q.topic}{card.by === 'ai' ? ' · AI-written card' : ''}</small></div>
          <div className={`flip ${flipped ? 'flipped' : ''}`}>
            <button type="button" className="flip-front" onClick={() => setFlipped(true)} disabled={flipped} aria-label={flipped ? undefined : 'Show the back'}>
              <Markdown text={card.front} />
              {!flipped && <small className="muted">Say the answer, then click or press space</small>}
            </button>
            {flipped && (
              <div className="flip-back">
                <Markdown text={card.back} />
                {diagram && (picture ? <div className="flip-diagram">{diagram}</div> : <button className="small ghost" onClick={() => setPicture(true)}>Show the picture (d)</button>)}
                <a href={`#/study/${q.id}`} onClick={onClose}><small>Open the full question</small></a>
              </div>
            )}
          </div>
          {flipped ? (
            <div className="row study-rate" role="group" aria-label="How well did you remember?">
              <strong>How well did you remember?</strong>
              {CARD_RATINGS.map(([r, text], i) => <button key={r} className={`small ${r === 'good' ? 'primary' : ''}`} disabled={busy} onClick={() => rate(r)}>{i + 1} · {text}</button>)}
            </div>
          ) : <div className="row"><button className="primary" onClick={() => setFlipped(true)}>Show the back</button></div>}
        </>
      ) : (
        <div className="stack">
          <p><strong>{done ? `Round done: ${plural(done, 'card')}.` : 'Nothing to review right now.'}</strong> {next ? `The next card is due ${inDays(next)}.` : ''}</p>
          <div className="row">
            {fresh > 0 && <button className="primary" onClick={() => restart()}>Study {Math.min(fresh, newLimit)} new cards</button>}
            <button onClick={onClose}>Back to the questions</button>
          </div>
        </div>
      )}
    </section>
  );
}
