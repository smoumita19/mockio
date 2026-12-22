// Diagrams in the Study Hub: the one in the user's own material (Mermaid, a
// drawing made of characters, or an image link), or else the one the AI drew
// and Mockio kept. Mermaid is loaded only when a diagram is first shown.
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { StudyExtras, StudyQuestion } from '../../shared/types';

type Mermaid = typeof import('mermaid').default;
let loading: Promise<Mermaid> | null = null;
const dark = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches;
function mermaid(): Promise<Mermaid> {
  return (loading ||= import('mermaid').then(({ default: m }) => {
    // 'strict' removes scripts, links and HTML from labels.
    // A named font, not 'inherit': Mermaid measures labels in the font it is given, and a different one cuts them off.
    m.initialize({
      startOnLoad: false, securityLevel: 'strict', theme: dark() ? 'dark' : 'neutral', suppressErrorRendering: true,
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif', fontSize: 15,
      flowchart: { htmlLabels: false, useMaxWidth: false, wrappingWidth: 180 }, sequence: { useMaxWidth: false }, state: { useMaxWidth: false }, class: { useMaxWidth: false },
    });
    return m;
  }));
}
let drawn = 0;

const IMAGE = /^https?:\/\/\S+\.(png|jpe?g|gif|svg|webp)(\?\S*)?$/i;
export const MERMAID = /^\s*(flowchart|graph|sequenceDiagram|stateDiagram(-v2)?|classDiagram|erDiagram|mindmap|timeline|block-beta|gantt|pie|journey)\b/;

/** Draws Mermaid source. Says why when it cannot. */
export function MermaidView({ source, onFail }: { source: string; onFail?: (problem: string) => void }) {
  const [svg, setSvg] = useState('');
  const [failed, setFailed] = useState('');
  const [big, setBig] = useState(false);
  const fail = useRef(onFail);
  fail.current = onFail;
  useEffect(() => {
    let live = true;
    setSvg('');
    setFailed('');
    const id = `mmd-${++drawn}`;
    mermaid()
      .then(async (m) => {
        await m.parse(source);
        const out = await m.render(id, source);
        if (live) setSvg(out.svg);
      })
      .catch((e: any) => {
        document.getElementById(`d${id}`)?.remove();
        const problem = String(e?.message || e).split('\n').slice(0, 3).join(' ').slice(0, 300);
        if (!live) return;
        setFailed(problem);
        fail.current?.(problem);
      });
    return () => {
      live = false;
    };
  }, [source]);
  useEffect(() => {
    if (!big) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setBig(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [big]);
  if (failed) return <pre className="diagram-text">{source}</pre>;
  if (!svg) return <div className="diagram-wait" aria-busy="true">Drawing…</div>;
  return (
    <>
      <button type="button" className="diagram-svg" title="Click to enlarge" aria-label="Diagram. Click to enlarge." onClick={() => setBig(true)} dangerouslySetInnerHTML={{ __html: svg }} />
      {big && (
        <div className="diagram-big" role="dialog" aria-modal="true" aria-label="Diagram" onClick={() => setBig(false)}>
          <div dangerouslySetInnerHTML={{ __html: svg }} />
          <small>Click anywhere or press Escape to close</small>
        </div>
      )}
    </>
  );
}

/** A picture the AI drew, shown as an image: an image runs no script and loads nothing. Click to see it full screen. */
export function SvgView({ svg, onFail }: { svg: string; onFail?: () => void }) {
  const [big, setBig] = useState(false);
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  useEffect(() => {
    if (!big) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setBig(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [big]);
  return (
    <>
      <button type="button" className="diagram-pic" title="Click to enlarge" onClick={() => setBig(true)}>
        <img src={src} alt="Picture of this answer. Click to enlarge." onError={onFail} />
      </button>
      {big && (
        <div className="diagram-big" role="dialog" aria-modal="true" aria-label="Picture" onClick={() => setBig(false)}>
          <img src={src} alt="Picture of this answer" />
          <small>Click anywhere or press Escape to close</small>
        </div>
      )}
    </>
  );
}

/** The AI's picture of a question, if it has one in the current form. */
export const aiPicture = (x?: StudyExtras) => (x?.diagram?.format === 'svg' ? x.diagram : undefined);

/** A diagram from the user's own material. */
export function OwnDiagram({ text }: { text: string }) {
  const t = text.trim();
  if (IMAGE.test(t)) return <a href={t} target="_blank" rel="noreferrer noopener"><img className="diagram-img" src={t} alt="Diagram from your material" referrerPolicy="no-referrer" /></a>;
  if (MERMAID.test(t)) return <MermaidView source={t} />;
  return <pre className="diagram-text">{t}</pre>;
}

/**
 * The picture section of an answer: the question's own diagram, or the AI's picture once the user asks
 * for one with "Draw a picture". A picture that cannot be shown is drawn again once, with the reason.
 */
export function AnswerDiagram({ q, extras, ai, onExtras }: { q: StudyQuestion; extras?: StudyExtras; ai: boolean; onExtras: (x: StudyExtras) => void }) {
  const [state, setState] = useState<'' | 'drawing' | 'failed'>('');
  const [err, setErr] = useState('');
  const retried = useRef(false);
  // An early flowchart counts as none, so it is drawn again as a picture.
  const d = aiPicture(extras);
  const draw = (b: { redo?: boolean; problem?: string } = {}) => {
    setState('drawing');
    setErr('');
    api.drawDiagram(q.id, b).then((x) => {
      onExtras(x);
      setState('');
    }).catch((e) => {
      setErr(e.message);
      setState('failed');
    });
  };

  if (q.diagram) return <section className="study-diagram"><h3>Diagram</h3><OwnDiagram text={q.diagram} /><small className="muted">From your material.</small></section>;
  if (!ai && !d) return null;
  return (
    <section className="study-diagram">
      <div className="row">
        <h3>Picture</h3>
        <span className="spacer" />
        {d && state !== 'drawing' && <button className="small ghost" onClick={() => draw({ redo: true })}>Draw another</button>}
      </div>
      {state === 'drawing' ? <div className="diagram-wait" aria-busy="true">Drawing a picture of this answer… this takes about half a minute.</div>
        : d ? (
          <>
            <SvgView svg={d.source} onFail={() => {
              if (retried.current || !ai) return;
              retried.current = true;
              draw({ redo: true, problem: 'the browser could not display the SVG; it is not valid XML' });
            }} />
            {d.caption && <p className="diagram-caption">{d.caption}</p>}
            {d.notes.length > 0 && <ol className="diagram-notes">{d.notes.map((n) => <li key={n}>{n}</li>)}</ol>}
            <small className="muted">Drawn by AI from this answer. Check it against the answer.</small>
          </>
        ) : state === 'failed' ? (
          <div className="row"><small className="muted">{err}</small><button className="small" onClick={() => draw({ redo: !!extras?.diagram })}>Try again</button></div>
        ) : (
          <div className="row">
            <button className="small" onClick={() => draw({ redo: !!extras?.diagram })}>Draw a picture</button>
            <small className="muted">The AI draws this answer as a picture, in about half a minute. It is kept for next time.</small>
          </div>
        )}
    </section>
  );
}
