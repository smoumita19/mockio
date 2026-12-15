import { parseMarkdown, type Inline } from '../../shared/markdown';

const Runs = ({ runs }: { runs: Inline[] }) => <>{runs.map((r, i) => (r.code ? <code key={i} style={r.bold ? { fontWeight: 700 } : undefined}>{r.text}</code> : r.bold ? <strong key={i}>{r.text}</strong> : r.text))}</>;

/** Text in the Markdown subset of shared/markdown.ts. */
export default function Markdown({ text }: { text: string }) {
  return (
    <>
      {parseMarkdown(text).map((b, i) => {
        if (b.type === 'code') return <pre key={i}><code>{b.text}</code></pre>;
        if ('items' in b) {
          const items = b.items.map((it, n) => <li key={n}><Runs runs={it} /></li>);
          return b.type === 'ol' ? <ol key={i} start={b.start}>{items}</ol> : <ul key={i}>{items}</ul>;
        }
        return <p key={i}>{b.type === 'h' ? <strong><Runs runs={b.text} /></strong> : <Runs runs={b.text} />}</p>;
      })}
    </>
  );
}
