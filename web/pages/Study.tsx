import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, go } from '../api';
import StudyImport from '../components/StudyImport';
import StudyInterview from '../components/StudyInterview';
import StudyReader, { type SaveProgress, type StudyView } from '../components/StudyReader';
import type { StudyConfidence, StudyProgress, StudyQuestion } from '../../shared/types';
import { CONFIDENCE_LABELS, DIFFICULTY_LABELS, STUDY_LEVEL_LABELS, STUDY_TYPE_LABELS } from '../../shared/types';
import { filterStudy, isDue, NO_FILTER, type StudyFilter } from '../../shared/studySearch';

const unique = (xs: string[]) => [...new Set(xs)];
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

function remembered<T>(key: string, fallback: T): T {
  try {
    const v = JSON.parse(sessionStorage.getItem(key) || 'null');
    return v && typeof v === 'object' ? { ...fallback, ...v } : v ?? fallback;
  } catch {
    return fallback;
  }
}

export default function Study({ id }: { id?: string }) {
  const [bank, setBank] = useState<StudyQuestion[] | null>(null);
  const [progress, setProgress] = useState<Record<string, StudyProgress>>({});
  const [filter, setFilter] = useState<StudyFilter>(() => remembered('study-filter', NO_FILTER));
  const [view, setView] = useState<StudyView>(() => remembered<StudyView>('study-view', 'quick'));
  const [panel, setPanel] = useState<'' | 'import' | 'interview'>('');
  const [showFilters, setShowFilters] = useState(false);
  const [err, setErr] = useState('');
  const search = useRef<HTMLInputElement>(null);

  const load = useCallback(() => api.study().then((d) => {
    setBank(d.questions);
    setProgress(d.progress);
  }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => sessionStorage.setItem('study-filter', JSON.stringify(filter)), [filter]);
  useEffect(() => sessionStorage.setItem('study-view', JSON.stringify(view)), [view]);

  const set = (f: Partial<StudyFilter>) => setFilter((old) => ({ ...old, ...f }));
  const matches = useMemo(() => filterStudy(bank || [], progress, filter), [bank, progress, filter]);
  // The list you are moving through stays put while ratings change what the filter matches.
  const [list, setList] = useState<StudyQuestion[]>([]);
  useEffect(() => setList(matches), [bank, filter]); // eslint-disable-line react-hooks/exhaustive-deps

  const current = bank?.find((q) => q.id === id);
  const at = current ? list.findIndex((q) => q.id === current.id) : -1;
  const open = (q?: StudyQuestion) => q && go(`/study/${q.id}`);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape' && el === search.current) return search.current!.blur();
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      if (e.key === '/') {
        e.preventDefault();
        search.current?.focus();
      } else if (e.key === 'j' || e.key === 'ArrowRight') open(list[at + 1]);
      else if ((e.key === 'k' || e.key === 'ArrowLeft') && at > 0) open(list[at - 1]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [list, at]);

  if (!bank) return <div className="page">{err ? <div className="notice bad" role="alert">{err}</div> : <p className="muted">Loading…</p>}</div>;

  const save: SaveProgress = async (change) => {
    try {
      const p = await change;
      setProgress((old) => ({ ...old, [p.id]: p }));
      setErr('');
      return true;
    } catch (e: any) {
      setErr(e.message);
      return false;
    }
  };
  const reviewDue = () => {
    setFilter({ ...NO_FILTER, status: 'due' });
    setView('test');
    open(bank.find((q) => isDue(progress[q.id])));
  };
  const remove = (q: StudyQuestion) => api.deleteStudyQuestion(q.id).then(() => {
    go('/study');
    return load();
  }).catch((e) => setErr(e.message));

  const states = bank.map((q) => progress[q.id]);
  const due = states.filter(isDue).length;
  const studied = states.filter((p) => p && p.confidence !== 'not_started').length;
  const mastered = states.filter((p) => p?.confidence === 'mastered').length;
  const inTech = bank.filter((q) => !filter.technology || q.technology === filter.technology);
  const inTopic = inTech.filter((q) => !filter.topic || q.topic === filter.topic);
  const extra = (['subtopic', 'difficulty', 'level', 'type', 'confidence', 'status'] as const).filter((k) => filter[k]).length;
  const any = extra || filter.text || filter.technology || filter.topic;
  const label = filter.topic || filter.technology || 'Study Hub';
  const pick = (k: keyof StudyFilter, name: string, options: [string, string][]) => (
    <select aria-label={name} value={filter[k]} onChange={(e) => set({ [k]: e.target.value })}>
      <option value="">{name}: any</option>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );

  return (
    <div className="page stack">
      <div className="row">
        <h1>Study Hub</h1>
        <small className="muted">{studied} of {plural(bank.length, 'question')} studied · {mastered} mastered</small>
        <span className="spacer" />
        {due > 0 && <button className="small" onClick={reviewDue}>Review {due} due</button>}
        <button className="small" aria-expanded={panel === 'interview'} disabled={!list.length} onClick={() => setPanel(panel === 'interview' ? '' : 'interview')}>Mock interview</button>
        <button className="small ghost" aria-expanded={panel === 'import'} onClick={() => setPanel(panel === 'import' ? '' : 'import')}>Import</button>
      </div>
      {err && <div className="notice bad" role="alert">{err}</div>}
      {panel === 'import' && <StudyImport onDone={load} onClose={() => setPanel('')} />}
      {panel === 'interview' && <StudyInterview ids={list.map((q) => q.id)} label={filter.text || extra ? `${label} (filtered)` : label} />}

      <div className={`study ${current ? 'reading' : ''}`}>
        <aside className="card study-side">
          <input ref={search} type="search" aria-label="Search questions" placeholder="Search questions ( / )" value={filter.text} onChange={(e) => set({ text: e.target.value })}
            onKeyDown={(e) => { if (e.key === 'Enter' && matches.length) { open(matches[0]); e.currentTarget.blur(); } }} />
          <div className="study-filters">
            <select aria-label="Technology" value={filter.technology} onChange={(e) => set({ technology: e.target.value, topic: '', subtopic: '' })}>
              <option value="">All technologies</option>
              {unique(bank.map((q) => q.technology)).map((t) => <option key={t}>{t}</option>)}
            </select>
            <select aria-label="Topic" value={filter.topic} onChange={(e) => set({ topic: e.target.value, subtopic: '' })}>
              <option value="">All topics</option>
              {unique(inTech.map((q) => q.topic)).map((t) => <option key={t}>{t}</option>)}
            </select>
            {(showFilters || extra > 0) && (
              <>
                {pick('subtopic', 'Subtopic', unique(inTopic.map((q) => q.subtopic)).sort().map((s) => [s, s]))}
                {pick('difficulty', 'Difficulty', Object.entries(DIFFICULTY_LABELS))}
                {pick('level', 'Level', Object.entries(STUDY_LEVEL_LABELS))}
                {pick('type', 'Type', Object.entries(STUDY_TYPE_LABELS))}
                {pick('confidence', 'Confidence', Object.entries(CONFIDENCE_LABELS))}
                {pick('status', 'Show', [['due', 'Due for review'], ['bookmarked', 'Bookmarked'], ['missed', 'Missed last time'], ['imported', 'Imported']])}
              </>
            )}
          </div>
          <div className="row study-count">
            <small className="muted" role="status">{plural(list.length, 'question')}</small>
            <span className="spacer" />
            {any ? <button className="small ghost" onClick={() => { setFilter(NO_FILTER); setShowFilters(false); }}>Clear</button> : null}
            {!extra && <button className="small ghost" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>{showFilters ? 'Fewer filters' : 'More filters'}</button>}
          </div>
          <List list={list} progress={progress} currentId={current?.id} grouped={!filter.text} />
        </aside>

        <main className="study-main">
          {id && !current && <div className="notice warn">This question is no longer in the Study Hub.</div>}
          {current ? (
            <StudyReader
              key={`${current.id}-${view}`}
              q={current}
              p={progress[current.id]}
              view={view}
              setView={setView}
              at={at}
              total={list.length}
              onPrev={at > 0 ? () => open(list[at - 1]) : undefined}
              onNext={list[at + 1] ? () => open(list[at + 1]) : undefined}
              save={save}
              onDelete={() => remove(current)}
            />
          ) : (
            <Overview bank={bank} progress={progress} onTopic={(technology, topic) => { setFilter({ ...NO_FILTER, technology, topic }); open(bank.find((q) => q.technology === technology && q.topic === topic)); }} />
          )}
        </main>
      </div>
    </div>
  );
}

function List({ list, progress, currentId, grouped }: { list: StudyQuestion[]; progress: Record<string, StudyProgress>; currentId?: string; grouped: boolean }) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>('.on');
    if (el && box.current) {
      const top = el.offsetTop - box.current.offsetTop;
      if (top < box.current.scrollTop || top + el.offsetHeight > box.current.scrollTop + box.current.clientHeight) box.current.scrollTop = top - box.current.clientHeight / 3;
    }
  }, [currentId, list]);
  if (!list.length) return <p className="muted">No questions match. Try fewer words or clear the filters.</p>;
  return (
    <nav className="study-list" aria-label="Questions" ref={box}>
      {list.map((q, i) => {
        const p = progress[q.id];
        const c = p?.confidence || 'not_started';
        const newTopic = grouped && (i === 0 || list[i - 1].topic !== q.topic || list[i - 1].technology !== q.technology);
        return (
          <div key={q.id}>
            {newTopic && <div className="section-title">{q.topic}</div>}
            <a href={`#/study/${q.id}`} className={q.id === currentId ? 'on' : ''} aria-current={q.id === currentId || undefined}>
              <i className={`study-dot ${c}`} title={CONFIDENCE_LABELS[c]} role="img" aria-label={CONFIDENCE_LABELS[c]} />
              <span>{q.question}</span>
              {p?.bookmarked && <span className="study-star" aria-label="Bookmarked">★</span>}
            </a>
          </div>
        );
      })}
    </nav>
  );
}

function Overview({ bank, progress, onTopic }: { bank: StudyQuestion[]; progress: Record<string, StudyProgress>; onTopic: (technology: string, topic: string) => void }) {
  return (
    <div className="study-overview">
      <p className="muted">Choose a topic to start, or search on the left. Reading a question does not count as progress: rate yourself or use “Test myself”.</p>
      {unique(bank.map((q) => q.technology)).map((tech) => {
        const qs = bank.filter((q) => q.technology === tech);
        return (
          <section key={tech}>
            <h2>{tech}</h2>
            <div className="study-topics">
              {unique(qs.map((q) => q.topic)).map((topic) => {
                const inTopic = qs.filter((q) => q.topic === topic);
                const of = (...c: StudyConfidence[]) => inTopic.filter((q) => c.includes(progress[q.id]?.confidence || 'not_started')).length;
                const solid = of('confident', 'mastered');
                const started = of('learning', 'needs_revision');
                return (
                  <button key={topic} className="ghost" onClick={() => onTopic(tech, topic)}>
                    <span>{topic}</span>
                    <span className="study-bar" aria-hidden="true"><i className="solid" style={{ width: `${(solid / inTopic.length) * 100}%` }} /><i className="started" style={{ width: `${(started / inTopic.length) * 100}%` }} /></span>
                    <small className="muted">{solid ? `${solid} of ${inTopic.length} confident` : started ? `${started} of ${inTopic.length} started` : plural(inTopic.length, 'question')}</small>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
