import { useRef, useState } from 'react';
import type { DesignBox, DesignEdge } from '../../shared/types';

export const DESIGN_SECTIONS = [
  ['requirements', 'Requirements & scale', 'Functional, non-functional (numbers), out of scope'],
  ['api', 'APIs', 'Key endpoints or events'],
  ['data', 'Data model', 'Tables / keys / indexes and the hot queries'],
  ['components', 'Components & request flow', 'Services, queues, stores; how one request flows'],
  ['failures', 'Failure modes', 'What breaks, how it is detected, how it recovers'],
  ['scaling', 'Scaling & operations', 'First bottleneck at 10x, SLIs, alerts, rollout'],
  ['tradeoffs', 'Trade-offs', 'What you chose, what you rejected, why'],
] as const;

export function DesignSections({ value, onChange }: { value: Record<string, string>; onChange: (v: Record<string, string>) => void }) {
  return (
    <div className="stack" style={{ gap: '0.5rem' }}>
      {DESIGN_SECTIONS.map(([key, label, ph]) => (
        <div key={key}>
          <label>{label}</label>
          <textarea rows={3} placeholder={ph} value={value[key] || ''} onChange={(e) => onChange({ ...value, [key]: e.target.value })} />
        </div>
      ))}
    </div>
  );
}

type Sketch = { boxes: DesignBox[]; edges: DesignEdge[] };

/** Minimal box-and-arrow sketch: add boxes, drag them, connect two, rename, delete. */
export function SketchPad({ value, onChange }: { value: Sketch; onChange: (v: Sketch) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const [newLabel, setNewLabel] = useState('');

  const pt = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const add = () => {
    const label = newLabel.trim() || 'Service';
    const id = Math.random().toString(36).slice(2, 8);
    const n = value.boxes.length;
    onChange({ ...value, boxes: [...value.boxes, { id, label, x: 20 + (n % 4) * 140, y: 20 + Math.floor(n / 4) * 80 }] });
    setNewLabel('');
  };
  const clickBox = (id: string) => {
    if (connecting) {
      if (!connectFrom) setConnectFrom(id);
      else if (connectFrom !== id) {
        onChange({ ...value, edges: [...value.edges, { from: connectFrom, to: id }] });
        setConnectFrom(null);
        setConnecting(false);
      }
      return;
    }
    setSel(id);
  };
  const selected = value.boxes.find((b) => b.id === sel);
  const W = 120,
    H = 40;

  return (
    <div className="stack" style={{ gap: '0.5rem' }}>
      <div className="row">
        <input style={{ width: 160 }} placeholder="Box label" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <button className="small" onClick={add}>Add box</button>
        <button className={`small ${connecting ? 'primary' : ''}`} onClick={() => { setConnecting(!connecting); setConnectFrom(null); }}>
          {connecting ? (connectFrom ? 'Click target box…' : 'Click source box…') : 'Connect'}
        </button>
        {selected && (
          <>
            <input style={{ width: 150 }} value={selected.label} onChange={(e) => onChange({ ...value, boxes: value.boxes.map((b) => (b.id === sel ? { ...b, label: e.target.value } : b)) })} />
            <button className="small danger" onClick={() => { onChange({ boxes: value.boxes.filter((b) => b.id !== sel), edges: value.edges.filter((e) => e.from !== sel && e.to !== sel) }); setSel(null); }}>Delete</button>
          </>
        )}
      </div>
      <svg
        ref={svg}
        className="sketch"
        onPointerMove={(e) => {
          if (!drag.current) return;
          const p = pt(e);
          const d = drag.current;
          onChange({ ...value, boxes: value.boxes.map((b) => (b.id === d.id ? { ...b, x: Math.max(0, p.x - d.dx), y: Math.max(0, p.y - d.dy) } : b)) });
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerLeave={() => (drag.current = null)}
      >
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" />
          </marker>
        </defs>
        {value.edges.map((e, i) => {
          const a = value.boxes.find((b) => b.id === e.from);
          const b = value.boxes.find((x) => x.id === e.to);
          if (!a || !b) return null;
          return <line key={i} x1={a.x + W / 2} y1={a.y + H / 2} x2={b.x + W / 2} y2={b.y + H / 2} markerEnd="url(#arrow)" style={{ color: 'var(--muted)' }} />;
        })}
        {value.boxes.map((b) => (
          <g
            key={b.id}
            onPointerDown={(e) => {
              const p = pt(e);
              drag.current = { id: b.id, dx: p.x - b.x, dy: p.y - b.y };
              clickBox(b.id);
            }}
            style={{ cursor: 'move' }}
          >
            <rect x={b.x} y={b.y} width={W} height={H} rx={6} className={sel === b.id || connectFrom === b.id ? 'sel' : ''} />
            <text x={b.x + W / 2} y={b.y + H / 2 + 4} textAnchor="middle">{b.label.length > 18 ? b.label.slice(0, 17) + '…' : b.label}</text>
          </g>
        ))}
      </svg>
      <small className="muted">The sketch is saved with your session. Grading uses your written design sections and box labels.</small>
    </div>
  );
}
