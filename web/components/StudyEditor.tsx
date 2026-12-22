import { useState } from 'react';
import { api, type StudyQuestionInput } from '../api';
import type { StudyQuestion } from '../../shared/types';
import { DIFFICULTY_LABELS } from '../../shared/types';

const unique = (xs: string[]) => [...new Set(xs.filter(Boolean))].sort();
const letter = (i: number) => String.fromCharCode(65 + i);

function start(q?: StudyQuestion): StudyQuestionInput {
  if (!q) return { technology: '', topic: '', subtopic: '', question: '', answer: '', simple: '', example: '', diagram: '', difficulty: 2, priority: '' };
  return {
    technology: q.technology, topic: q.topic, subtopic: q.subtopic === 'General' ? '' : q.subtopic, question: q.question, answer: q.answer,
    simple: q.simple || '', example: q.example || '', diagram: q.diagram || '', difficulty: q.difficulty, priority: q.priority || '', type: q.type,
    choices: q.choices, correct: q.correct,
  };
}

/** Write a new question, or change one that is not built in. */
export default function StudyEditor({ q, bank, onSaved, onClose }: { q?: StudyQuestion; bank: StudyQuestion[]; onSaved: (q: StudyQuestion) => void; onClose: () => void }) {
  const [f, setF] = useState<StudyQuestionInput>(() => start(q));
  const [choice, setChoice] = useState(q?.type === 'choice');
  const [options, setOptions] = useState<string[]>(() => q?.choices?.length ? q.choices : ['', '', '', '']);
  const [correct, setCorrect] = useState(q?.correct ?? 0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (patch: Partial<StudyQuestionInput>) => setF((old) => ({ ...old, ...patch }));
  const inSubject = bank.filter((x) => x.technology === f.technology);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const filled = options.map((o) => o.trim());
    if (choice && (filled.filter(Boolean).length < 2 || !filled[correct])) return setErr('Give at least two options, and pick the right one.');
    setBusy(true);
    setErr('');
    try {
      const kept = filled.filter(Boolean);
      const body: StudyQuestionInput = {
        ...f, subtopic: f.subtopic?.trim() || undefined, simple: f.simple?.trim() || undefined, example: f.example?.trim() || undefined, diagram: f.diagram?.trim() || '', priority: f.priority?.trim() || undefined,
        ...(choice ? { type: 'choice', choices: kept, correct: kept.indexOf(filled[correct]) } : { type: f.type === 'choice' ? 'concept' : f.type, choices: undefined, correct: undefined }),
      };
      onSaved(await (q ? api.editStudyQuestion(q.id, body) : api.createStudyQuestion(body)));
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="card stack" onSubmit={submit}>
      <div className="row">
        <h2>{q ? 'Edit question' : 'New question'}</h2>
        <span className="spacer" />
        <button type="button" className="small ghost" onClick={onClose}>Close</button>
      </div>
      {q?.origin === 'import' && <small className="muted">Changes you make here are kept when you import the sheet again.</small>}
      <div className="study-form-grid">
        <div>
          <label htmlFor="se-subject">Subject</label>
          <input id="se-subject" list="se-subjects" required value={f.technology} onChange={(e) => set({ technology: e.target.value })} placeholder="Core Java" />
          <datalist id="se-subjects">{unique(bank.map((x) => x.technology)).map((t) => <option key={t} value={t} />)}</datalist>
        </div>
        <div>
          <label htmlFor="se-topic">Topic</label>
          <input id="se-topic" list="se-topics" required value={f.topic} onChange={(e) => set({ topic: e.target.value })} placeholder="Collections" />
          <datalist id="se-topics">{unique(inSubject.map((x) => x.topic)).map((t) => <option key={t} value={t} />)}</datalist>
        </div>
        <div>
          <label htmlFor="se-sub">Subtopic <small className="muted">(optional)</small></label>
          <input id="se-sub" list="se-subs" value={f.subtopic} onChange={(e) => set({ subtopic: e.target.value })} />
          <datalist id="se-subs">{unique(inSubject.filter((x) => x.topic === f.topic).map((x) => x.subtopic)).map((t) => <option key={t} value={t} />)}</datalist>
        </div>
      </div>
      <div>
        <label htmlFor="se-q">Question</label>
        <textarea id="se-q" required rows={2} value={f.question} onChange={(e) => set({ question: e.target.value })} />
      </div>
      <label className="row" style={{ margin: 0 }}>
        <input type="checkbox" checked={choice} onChange={(e) => setChoice(e.target.checked)} /> Multiple choice
      </label>
      {choice && (
        <fieldset className="stack study-options-edit">
          <legend>Options <small className="muted">(choose the right one)</small></legend>
          {options.map((o, i) => (
            <div key={i} className="row">
              <input type="radio" name="se-correct" aria-label={`Option ${letter(i)} is right`} checked={correct === i} onChange={() => setCorrect(i)} />
              <strong>{letter(i)}</strong>
              <input aria-label={`Option ${letter(i)}`} value={o} onChange={(e) => setOptions(options.map((x, n) => (n === i ? e.target.value : x)))} />
              {options.length > 2 && <button type="button" className="small ghost" aria-label={`Remove option ${letter(i)}`} onClick={() => { setOptions(options.filter((_, n) => n !== i)); setCorrect(correct > i ? correct - 1 : correct === i ? 0 : correct); }}>Remove</button>}
            </div>
          ))}
          {options.length < 6 && <div><button type="button" className="small" onClick={() => setOptions([...options, ''])}>Add option</button></div>}
        </fieldset>
      )}
      <div>
        <label htmlFor="se-a">{choice ? 'Explanation' : 'Answer'}</label>
        <textarea id="se-a" required rows={5} value={f.answer} onChange={(e) => set({ answer: e.target.value })} placeholder={choice ? 'Why the right option is right.' : 'The answer you would give in an interview.'} />
      </div>
      <div>
        <label htmlFor="se-simple">Simple explanation <small className="muted">(optional)</small></label>
        <textarea id="se-simple" rows={3} value={f.simple} onChange={(e) => set({ simple: e.target.value })} />
      </div>
      <div>
        <label htmlFor="se-ex">Example <small className="muted">(optional)</small></label>
        <textarea id="se-ex" rows={3} value={f.example} onChange={(e) => set({ example: e.target.value })} />
      </div>
      <div>
        <label htmlFor="se-diagram">Diagram <small className="muted">(optional: Mermaid, a drawing made of characters, or an image link. Leave it empty and Mockio draws one with AI.)</small></label>
        <textarea id="se-diagram" className="mono" rows={4} spellCheck={false} placeholder={'flowchart LR\n  A["Client"] --> B["Server"]'} value={f.diagram} onChange={(e) => set({ diagram: e.target.value })} />
      </div>
      <div className="study-form-grid">
        <div>
          <label htmlFor="se-diff">Difficulty</label>
          <select id="se-diff" value={f.difficulty} onChange={(e) => set({ difficulty: Number(e.target.value) as 1 | 2 | 3 })}>
            {Object.entries(DIFFICULTY_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="se-pri">Priority <small className="muted">(optional)</small></label>
          <input id="se-pri" list="se-pris" value={f.priority} onChange={(e) => set({ priority: e.target.value })} placeholder="P0" />
          <datalist id="se-pris">{unique(bank.map((x) => x.priority || '')).map((t) => <option key={t} value={t} />)}</datalist>
        </div>
      </div>
      {err && <div className="notice bad" role="alert">{err}</div>}
      <div className="row">
        <button className="primary" disabled={busy}>{busy ? 'Saving…' : q ? 'Save changes' : 'Add question'}</button>
        <button type="button" className="ghost" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}
