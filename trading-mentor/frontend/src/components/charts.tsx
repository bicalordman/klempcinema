'use client';

export interface Point {
  label: string;
  value: number;
}

const W = 640;
const H = 220;
const PAD = { top: 16, right: 16, bottom: 28, left: 52 };

function extent(values: number[], includeZero: boolean): [number, number] {
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (includeZero) {
    min = Math.min(min, 0);
    max = Math.max(max, 0);
  }
  if (min === max) {
    min -= 1;
    max += 1;
  }
  return [min, max];
}

function niceTicks(min: number, max: number, count = 4): number[] {
  const step = (max - min) / count;
  return Array.from({ length: count + 1 }, (_, i) => min + step * i);
}

function fmt(v: number): string {
  return Math.abs(v) >= 1000 ? `${Math.round(v / 100) / 10}k` : String(Math.round(v * 100) / 100);
}

export function LineChart({ points, title, color = '#2563eb' }: { points: Point[]; title: string; color?: string }) {
  if (points.length === 0) return <p className="empty">Žádná data v tomto období.</p>;
  const [min, max] = extent(points.map((p) => p.value), true);
  const x = (i: number) => PAD.left + (points.length === 1 ? (W - PAD.left - PAD.right) / 2 : (i / (points.length - 1)) * (W - PAD.left - PAD.right));
  const y = (v: number) => PAD.top + (1 - (v - min) / (max - min)) * (H - PAD.top - PAD.bottom);
  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const labelEvery = Math.max(1, Math.ceil(points.length / 6));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label={title}>
      {niceTicks(min, max).map((t) => (
        <g key={t}>
          <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className="grid" />
          <text x={PAD.left - 6} y={y(t) + 4} textAnchor="end" className="axis">{fmt(t)}</text>
        </g>
      ))}
      <line x1={PAD.left} x2={W - PAD.right} y1={y(0)} y2={y(0)} className="zero" />
      <path d={path} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
      {points.map((p, i) => (
        <g key={`${p.label}-${i}`}>
          <circle cx={x(i)} cy={y(p.value)} r={points.length > 60 ? 1.5 : 3} fill={color}>
            <title>{`${p.label}: ${fmt(p.value)}`}</title>
          </circle>
          {i % labelEvery === 0 ? <text x={x(i)} y={H - 8} textAnchor="middle" className="axis">{p.label}</text> : null}
        </g>
      ))}
    </svg>
  );
}

export function BarChart({ points, title }: { points: Point[]; title: string }) {
  if (points.length === 0) return <p className="empty">Žádná data v tomto období.</p>;
  const [min, max] = extent(points.map((p) => p.value), true);
  const plotW = W - PAD.left - PAD.right;
  const slot = plotW / points.length;
  const barW = Math.max(2, Math.min(36, slot * 0.7));
  const y = (v: number) => PAD.top + (1 - (v - min) / (max - min)) * (H - PAD.top - PAD.bottom);
  const labelEvery = Math.max(1, Math.ceil(points.length / 8));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label={title}>
      {niceTicks(min, max).map((t) => (
        <g key={t}>
          <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className="grid" />
          <text x={PAD.left - 6} y={y(t) + 4} textAnchor="end" className="axis">{fmt(t)}</text>
        </g>
      ))}
      {points.map((p, i) => {
        const cx = PAD.left + slot * i + slot / 2;
        const top = Math.min(y(p.value), y(0));
        const height = Math.max(1, Math.abs(y(p.value) - y(0)));
        return (
          <g key={`${p.label}-${i}`}>
            <rect x={cx - barW / 2} y={top} width={barW} height={height} rx={2} className={p.value >= 0 ? 'bar-pos' : 'bar-neg'}>
              <title>{`${p.label}: ${fmt(p.value)}`}</title>
            </rect>
            {i % labelEvery === 0 ? <text x={cx} y={H - 8} textAnchor="middle" className="axis">{p.label}</text> : null}
          </g>
        );
      })}
      <line x1={PAD.left} x2={W - PAD.right} y1={y(0)} y2={y(0)} className="zero" />
    </svg>
  );
}

export function MultiLineChart({ series, labels, title }: { series: { name: string; color: string; values: number[] }[]; labels: string[]; title: string }) {
  if (labels.length === 0) return <p className="empty">Žádná data v tomto období.</p>;
  const all = series.flatMap((s) => s.values);
  const min = 0;
  const max = Math.max(100, ...all);
  const x = (i: number) => PAD.left + (labels.length === 1 ? (W - PAD.left - PAD.right) / 2 : (i / (labels.length - 1)) * (W - PAD.left - PAD.right));
  const y = (v: number) => PAD.top + (1 - (v - min) / (max - min)) * (H - PAD.top - PAD.bottom);
  const labelEvery = Math.max(1, Math.ceil(labels.length / 6));
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label={title}>
        {niceTicks(min, max).map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className="grid" />
            <text x={PAD.left - 6} y={y(t) + 4} textAnchor="end" className="axis">{fmt(t)}</text>
          </g>
        ))}
        {series.map((s) => (
          <g key={s.name}>
            <path d={s.values.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')} fill="none" stroke={s.color} strokeWidth={2} />
            {s.values.map((v, i) => (
              <circle key={i} cx={x(i)} cy={y(v)} r={3} fill={s.color}>
                <title>{`${s.name} ${labels[i]}: ${fmt(v)}`}</title>
              </circle>
            ))}
          </g>
        ))}
        {labels.map((l, i) => (i % labelEvery === 0 ? <text key={l} x={x(i)} y={H - 8} textAnchor="middle" className="axis">{l}</text> : null))}
      </svg>
      <ul className="legend">
        {series.map((s) => (
          <li key={s.name}>
            <span className="swatch" style={{ background: s.color }} />
            {s.name}
          </li>
        ))}
      </ul>
    </div>
  );
}
