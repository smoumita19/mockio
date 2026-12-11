import { useEffect, useRef, useState } from 'react';
import type { TrendSession, TrendSkill } from '../../shared/types';
import { ROUND_LABELS } from '../../shared/types';

// Small hand-rolled SVG charts. One y-axis per chart; separate measures get
// their own chart (small multiples) instead of a second axis.

interface Series {
  key: string;
  label: string;
  color: string; // CSS var
  values: (number | undefined)[];
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.floor(e.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

const shortDate = (ts: number) => new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' });

function LineChart({
  series, xLabels, xDetail, yMin, yMax, yTicks, height = 200, band, fmt = (v) => String(v), title, unit,
}: {
  series: Series[];
  xLabels: string[];
  xDetail: string[];
  yMin: number;
  yMax: number;
  yTicks: number[];
  height?: number;
  band?: { from: number; to: number; label: string };
  fmt?: (v: number) => string;
  title: string;
  unit?: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const labelled = series.length > 1;
  const m = { t: 10, r: labelled ? 92 : 16, b: 26, l: 36 };
  const iw = width - m.l - m.r;
  const ih = height - m.t - m.b;
  const n = xLabels.length;
  const x = (i: number) => m.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v: number) => m.t + ih - ((Math.min(yMax, Math.max(yMin, v)) - yMin) / (yMax - yMin || 1)) * ih;

  // Break lines at missing values instead of bridging them.
  const paths = (vals: (number | undefined)[]) => {
    const segs: string[] = [];
    let cur = '';
    vals.forEach((v, i) => {
      if (v === undefined) {
        if (cur) segs.push(cur);
        cur = '';
      } else cur += `${cur ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    });
    if (cur) segs.push(cur);
    return segs;
  };

  // Direct end labels, nudged apart so they never overlap.
  const ends = series
    .map((s) => {
      const i = [...s.values.keys()].reverse().find((k) => s.values[k] !== undefined);
      return i === undefined ? null : { s, i, y: y(s.values[i]!) };
    })
    .filter(Boolean) as { s: Series; i: number; y: number }[];
  ends.sort((a, b) => a.y - b.y);
  for (let k = 1; k < ends.length; k++) if (ends[k].y - ends[k - 1].y < 13) ends[k].y = ends[k - 1].y + 13;

  const tickEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 70))));
  const onMove = (e: React.MouseEvent<SVGRectElement>) => {
    const box = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    const px = e.clientX - box.left;
    setHover(n <= 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round((px / box.width) * (n - 1)))));
  };

  return (
    <figure className="viz" ref={ref}>
      <figcaption className="viz-title">{title}{unit && <small className="muted"> · {unit}</small>}</figcaption>
      {labelled && (
        <div className="viz-legend" aria-hidden="true">
          {series.map((s) => (
            <span key={s.key}><i style={{ background: `var(${s.color})` }} />{s.label}</span>
          ))}
        </div>
      )}
      <svg width={width} height={height} role="img" aria-label={`${title} over ${n} sessions`}>
        {band && (
          <g>
            <rect x={m.l} width={iw} y={y(band.to)} height={Math.max(0, y(band.from) - y(band.to))} className="viz-band" />
            <text x={m.l + 4} y={y(band.to) + 11} className="viz-band-label">{band.label}</text>
          </g>
        )}
        {yTicks.map((t) => (
          <g key={t}>
            <line x1={m.l} x2={m.l + iw} y1={y(t)} y2={y(t)} className="viz-grid" />
            <text x={m.l - 6} y={y(t) + 4} textAnchor="end" className="viz-axis">{fmt(t)}</text>
          </g>
        ))}
        {xLabels.map((l, i) =>
          i % tickEvery === 0 || i === n - 1 ? (
            <text key={i} x={x(i)} y={height - 8} textAnchor="middle" className="viz-axis">{l}</text>
          ) : null,
        )}
        {series.map((s) => (
          <g key={s.key}>
            {paths(s.values).map((d, k) => <path key={k} d={d} fill="none" stroke={`var(${s.color})`} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />)}
            {n <= 24 &&
              s.values.map((v, i) => (v === undefined ? null : <circle key={i} cx={x(i)} cy={y(v)} r={4} fill={`var(${s.color})`} className="viz-dot" />))}
          </g>
        ))}
        {labelled &&
          ends.map((e) => (
            <text key={e.s.key} x={m.l + iw + 8} y={e.y + 4} className="viz-label">{e.s.label} {fmt(e.s.values[e.i]!)}</text>
          ))}
        {hover !== null && (
          <g pointerEvents="none">
            <line x1={x(hover)} x2={x(hover)} y1={m.t} y2={m.t + ih} className="viz-cross" />
            {series.map((s) => (s.values[hover] === undefined ? null : <circle key={s.key} cx={x(hover)} cy={y(s.values[hover]!)} r={5} fill={`var(${s.color})`} className="viz-dot" />))}
          </g>
        )}
        <rect x={m.l - 8} y={m.t} width={iw + 16} height={ih} fill="transparent" onMouseMove={onMove} onMouseLeave={() => setHover(null)} />
      </svg>
      {hover !== null && (
        <div className="viz-tip" style={{ left: Math.min(width - 190, Math.max(0, x(hover) + 12)), top: m.t + 28 }}>
          <div className="viz-tip-head">{xDetail[hover]}</div>
          {series.map((s) => (
            <div key={s.key} className="viz-tip-row">
              <i style={{ background: `var(${s.color})` }} />
              <span>{s.label}</span>
              <strong>{s.values[hover] === undefined ? '—' : fmt(s.values[hover]!)}</strong>
            </div>
          ))}
        </div>
      )}
    </figure>
  );
}

export default function TrendsPanel({ sessions, skills }: { sessions: TrendSession[]; skills: TrendSkill[] }) {
  const [table, setTable] = useState(false);
  if (sessions.length < 2)
    return (
      <div className="card muted">
        Trends appear after two completed sessions{sessions.length ? ' — one more to go.' : '.'}
      </div>
    );

  const xLabels = sessions.map((s) => shortDate(s.ts));
  const xDetail = sessions.map((s) => `${new Date(s.ts).toLocaleDateString()} · ${ROUND_LABELS[s.round]}`);
  const scoreSeries: Series[] = [
    { key: 'technical', label: 'Technical', color: '--series-1', values: sessions.map((s) => s.technical) },
    { key: 'reasoning', label: 'Reasoning', color: '--series-2', values: sessions.map((s) => s.reasoning) },
    { key: 'clarity', label: 'Clarity', color: '--series-3', values: sessions.map((s) => s.clarity) },
  ];
  if (sessions.some((s) => s.delivery !== undefined)) scoreSeries.push({ key: 'delivery', label: 'Delivery', color: '--series-4', values: sessions.map((s) => s.delivery) });
  const spoken = sessions.filter((s) => s.wpm !== undefined || s.thinkingSec !== undefined);
  const sx = spoken.map((s) => shortDate(s.ts));
  const sd = spoken.map((s) => `${new Date(s.ts).toLocaleDateString()} · ${ROUND_LABELS[s.round]}`);
  const maxOf = (vals: (number | undefined)[], floor: number) => Math.max(floor, ...vals.filter((v): v is number => v !== undefined)) * 1.1;
  const ticks = (max: number, step: number) => Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step);

  const wpm = spoken.map((s) => s.wpm);
  const fil = spoken.map((s) => s.fillersPerMin);
  const think = spoken.map((s) => s.thinkingSec);
  const wMax = maxOf(wpm, 180);
  const fMax = maxOf(fil, 8);
  const tMax = maxOf(think, 10);

  return (
    <div className="stack">
      <div className="card">
        <div className="row" style={{ marginBottom: 6 }}>
          <h3 style={{ margin: 0 }}>Scores per session</h3>
          <small className="muted">1 = no hire · 4 = strong hire</small>
          <span className="spacer" />
          <button className="small ghost" onClick={() => setTable(!table)}>{table ? 'Show chart' : 'Show as table'}</button>
        </div>
        {table ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Date</th><th>Round</th><th>Technical</th><th>Reasoning</th><th>Clarity</th><th>Delivery</th><th>WPM</th><th>Fillers/min</th><th>Thinking (s)</th></tr></thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td><a href={`#/review/${s.id}`}>{new Date(s.ts).toLocaleDateString()}</a></td>
                    <td>{ROUND_LABELS[s.round]}</td>
                    <td>{s.technical}</td><td>{s.reasoning}</td><td>{s.clarity}</td><td>{s.delivery ?? '—'}</td>
                    <td>{s.wpm ?? '—'}</td><td>{s.fillersPerMin ?? '—'}</td><td>{s.thinkingSec ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <LineChart title="Interview scores" series={scoreSeries} xLabels={xLabels} xDetail={xDetail} yMin={1} yMax={4} yTicks={[1, 2, 3, 4]} />
        )}
      </div>

      {spoken.length >= 2 && !table && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>How you sounded</h3>
          <div className="viz-multiples">
            <LineChart title="Pace" unit="words per minute" series={[{ key: 'wpm', label: 'WPM', color: '--series-1', values: wpm }]} xLabels={sx} xDetail={sd} yMin={0} yMax={wMax} yTicks={ticks(wMax, 50)} height={170} band={{ from: 130, to: 160, label: 'typical 130–160' }} fmt={(v) => String(Math.round(v))} />
            <LineChart title="Filler words" unit="per minute" series={[{ key: 'fil', label: 'Fillers/min', color: '--series-1', values: fil }]} xLabels={sx} xDetail={sd} yMin={0} yMax={fMax} yTicks={ticks(fMax, fMax > 12 ? 4 : 2)} height={170} band={{ from: 0, to: 5, label: 'under 5 is fine' }} fmt={(v) => String(Math.round(v * 10) / 10)} />
            <LineChart title="Thinking time" unit="seconds before speaking" series={[{ key: 'think', label: 'Thinking', color: '--series-1', values: think }]} xLabels={sx} xDetail={sd} yMin={0} yMax={tMax} yTicks={ticks(tMax, tMax > 20 ? 10 : 2)} height={170} fmt={(v) => String(Math.round(v * 10) / 10)} />
          </div>
        </div>
      )}

      {skills.length > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Rubric skills over time</h3>
          <p className="muted" style={{ marginTop: 0 }}>How often each rubric point was met. “Recent” is your last three sessions that tested the skill.</p>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Skill</th><th>Sessions</th><th>Earlier</th><th>Recent</th><th>Change</th></tr></thead>
              <tbody>
                {skills.slice(0, 20).map((k) => {
                  const rate = (xs: TrendSkill['attempts']) => {
                    const t = xs.reduce((a, b) => a + b.total, 0);
                    return t ? xs.reduce((a, b) => a + b.met, 0) / t : undefined;
                  };
                  const recent = rate(k.attempts.slice(-3));
                  const earlier = k.attempts.length > 3 ? rate(k.attempts.slice(0, -3)) : undefined;
                  const delta = recent !== undefined && earlier !== undefined ? Math.round((recent - earlier) * 100) : undefined;
                  return (
                    <tr key={k.skill}>
                      <td>{k.label}</td>
                      <td>{k.attempts.length}</td>
                      <td>{earlier === undefined ? <span className="muted">—</span> : <Meter v={earlier} />}</td>
                      <td>{recent === undefined ? '—' : <Meter v={recent} />}</td>
                      <td>
                        {delta === undefined ? <span className="muted">needs 4+ sessions</span> : delta > 0 ? <span className="badge good">▲ {delta} pts</span> : delta < 0 ? <span className="badge bad">▼ {-delta} pts</span> : <span className="badge">no change</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function Meter({ v }: { v: number }) {
  return (
    <span className="meter" title={`${Math.round(v * 100)}% met`}>
      <span className="meter-bar"><span style={{ width: `${Math.round(v * 100)}%` }} /></span>
      <small>{Math.round(v * 100)}%</small>
    </span>
  );
}
