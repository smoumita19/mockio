import type { ReactNode } from 'react';
import { parseMarkdown, type Block, type Inline } from '../../shared/markdown';

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Marks the first place each term appears, so the eye finds the key words.
 * `seen` is shared by every run of one text, so a term is marked once.
 */
function mark(text: string, terms: string[], seen: Set<string>): ReactNode {
  const left = terms.filter((t) => !seen.has(t.toLowerCase()));
  if (!left.length) return text;
  // Longest first, so "default method" wins over "default".
  const re = new RegExp(`\\b(${[...left].sort((a, b) => b.length - a.length).map(escape).join('|')})\\b`, 'gi');
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of text.matchAll(re)) {
    const key = m[0].toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text.slice(at, m.index), <mark key={m.index}>{m[0]}</mark>);
    at = m.index! + m[0].length;
  }
  out.push(text.slice(at));
  return out;
}

function Runs({ runs, terms, seen }: { runs: Inline[]; terms?: string[]; seen?: Set<string> }) {
  return <>{runs.map((r, i) => {
    if (r.code) return <code key={i} style={r.bold ? { fontWeight: 700 } : undefined}>{r.text}</code>;
    const text = terms?.length && seen ? mark(r.text, terms, seen) : r.text;
    return r.bold ? <strong key={i}>{text}</strong> : <span key={i}>{text}</span>;
  })}</>;
}

/** Parsed blocks, for callers that lay the parts out themselves. */
export function Blocks({ blocks, terms, seen = new Set() }: { blocks: Block[]; terms?: string[]; seen?: Set<string> }) {
  return (
    <>
      {blocks.map((b, i) => {
        if (b.type === 'code') return <pre key={i}><code>{b.text}</code></pre>;
        if ('items' in b) {
          const items = b.items.map((it, n) => <li key={n}><Runs runs={it} terms={terms} seen={seen} /></li>);
          return b.type === 'ol' ? <ol key={i} start={b.start}>{items}</ol> : <ul key={i}>{items}</ul>;
        }
        const runs = <Runs runs={b.text} terms={terms} seen={seen} />;
        return <p key={i}>{b.type === 'h' ? <strong>{runs}</strong> : runs}</p>;
      })}
    </>
  );
}

/** Text in the Markdown subset of shared/markdown.ts. Give `terms` to mark the first place each appears. */
export default function Markdown({ text, terms }: { text: string; terms?: string[] }) {
  return <Blocks blocks={parseMarkdown(text)} terms={terms} />;
}
