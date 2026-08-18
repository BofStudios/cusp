'use client';

import { useMemo, useState } from 'react';
import type { TimePoint } from '../lib/core/types.ts';

/**
 * The full trend chart for a signal detail page.
 *
 * Shows the measured series and, where one is identifiable, the fitted logistic
 * curve on top of it. Drawing the model over the data is the point: it lets a
 * reader see whether the S-curve claim is supported by the shape in front of
 * them or is the optimiser being generous, which is a judgement no summary
 * statistic can substitute for.
 *
 * The fit is drawn dashed and labelled as a model. A solid line would read as
 * more data.
 */
export function TrendChart({
  series,
  fit,
  height = 240,
  color = 'var(--s1)',
  valueLabel = 'daily value',
}: {
  series: readonly TimePoint[];
  fit?: { L: number; k: number; t0: number; identifiable: boolean } | null;
  height?: number;
  color?: string;
  valueLabel?: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const W = 720;
  const H = height;
  const PAD = { t: 16, r: 16, b: 30, l: 52 };
  const plotW = W - PAD.l - PAD.r;
  const plotH = H - PAD.t - PAD.b;

  const stats = useMemo(() => {
    const values = series.map((p) => p.v);
    const max = Math.max(...values, 1);
    return { max };
  }, [series]);

  if (series.length < 3) {
    return (
      <div
        className="flex items-center justify-center rounded-md text-[12px]"
        style={{ height, border: '1px dashed var(--line-strong)', color: 'var(--ink-3)' }}
      >
        Not enough measured history to plot. This fills in as snapshots accumulate.
      </div>
    );
  }

  const x = (i: number): number => PAD.l + (i / (series.length - 1)) * plotW;
  // Zero-baselined: these are counts, and a truncated axis would exaggerate.
  const y = (v: number): number => PAD.t + plotH - (v / stats.max) * plotH;

  const linePath = series.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${x(series.length - 1).toFixed(1)},${PAD.t + plotH} L${PAD.l},${PAD.t + plotH} Z`;

  // The model, as a daily rate: the derivative of the fitted cumulative curve.
  let fitPath: string | null = null;
  if (fit && fit.k > 0) {
    const pts: string[] = [];
    for (let i = 0; i < series.length; i++) {
      const e = Math.exp(-fit.k * (i - fit.t0));
      const daily = (fit.L * fit.k * e) / (1 + e) ** 2;
      pts.push(`${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(Math.min(daily, stats.max * 1.4)).toFixed(1)}`);
    }
    fitPath = pts.join(' ');
  }

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * stats.max);
  const fmt = (v: number): string =>
    v >= 1_000_000 ? `${(v / 1e6).toFixed(1)}M` : v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v.toFixed(0);

  const hovered = hoverIdx !== null ? series[hoverIdx] : null;

  return (
    <div>
      <div className="scroll-x">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          style={{ width: '100%', minWidth: 520, height: 'auto', display: 'block' }}
          role="img"
          aria-label={`Daily ${valueLabel} over ${series.length} days, from ${series[0].t} to ${series[series.length - 1].t}`}
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const rel = ((e.clientX - rect.left) / rect.width) * W;
            const i = Math.round(((rel - PAD.l) / plotW) * (series.length - 1));
            setHoverIdx(i >= 0 && i < series.length ? i : null);
          }}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.l} x2={PAD.l + plotW} y1={y(t)} y2={y(t)} stroke="var(--grid)" strokeWidth="1" />
              <text x={PAD.l - 8} y={y(t) + 3.5} fontSize="10" fill="var(--ink-3)" textAnchor="end" className="tnum">
                {fmt(t)}
              </text>
            </g>
          ))}

          <defs>
            <linearGradient id="trend-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.22" />
              <stop offset="100%" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={areaPath} fill="url(#trend-fill)" />
          <path d={linePath} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" />

          {fitPath && (
            <path
              d={fitPath}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="1.6"
              strokeDasharray="5 4"
              opacity="0.9"
            />
          )}

          {/* date axis: first, middle, last only — a tick per day is unreadable */}
          {[0, Math.floor(series.length / 2), series.length - 1].map((i) => (
            <text key={i} x={x(i)} y={H - 10} fontSize="10" fill="var(--ink-3)" textAnchor={i === 0 ? 'start' : i === series.length - 1 ? 'end' : 'middle'}>
              {series[i].t.slice(5)}
            </text>
          ))}

          {hoverIdx !== null && (
            <g>
              <line
                x1={x(hoverIdx)}
                x2={x(hoverIdx)}
                y1={PAD.t}
                y2={PAD.t + plotH}
                stroke="var(--line-strong)"
                strokeWidth="1"
              />
              <circle cx={x(hoverIdx)} cy={y(series[hoverIdx].v)} r="4" fill={color} stroke="var(--surface)" strokeWidth="2" />
            </g>
          )}
        </svg>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-3 text-[11px]">
        <div className="flex flex-wrap items-center gap-4" style={{ color: 'var(--ink-3)' }}>
          <span className="flex items-center gap-1.5">
            <span style={{ width: 14, height: 2, background: color, display: 'inline-block' }} />
            measured {valueLabel}
          </span>
          {fitPath && (
            <span className="flex items-center gap-1.5">
              <span
                style={{
                  width: 14,
                  height: 0,
                  borderTop: '1.6px dashed var(--accent)',
                  display: 'inline-block',
                }}
              />
              fitted S-curve {fit?.identifiable ? '(ceiling identifiable)' : '(shape only — ceiling not claimable)'}
            </span>
          )}
        </div>
        <div className="mono" style={{ color: 'var(--ink-2)', minHeight: 16 }} aria-live="polite">
          {hovered ? `${hovered.t} · ${Math.round(hovered.v).toLocaleString('en-US')}` : ''}
        </div>
      </div>
    </div>
  );
}
