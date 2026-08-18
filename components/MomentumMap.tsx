'use client';

import { useId, useMemo, useState } from 'react';
import type { Signal, SignalKind } from '../lib/core/types.ts';

/**
 * The minimum a point needs to be drawn and described.
 *
 * Deliberately not `Signal`. This is a client component, so whatever it receives
 * is serialised into the page for every one of ~76 signals — and a full Signal
 * drags along every source observation across 27 markets plus a 60-point series,
 * none of which the scatter reads. Projecting to these twelve fields cuts the
 * document by roughly a third for identical output.
 */
export interface MapPoint {
  id: string;
  title: string;
  subtitle?: string;
  kind: SignalKind;
  cusp: number;
  reach: number;
  velocity: number;
  velocityBasis: 'measured' | 'geographic' | 'none';
  gradient: number;
  presentMarkets: number;
  confidence: number;
  historyDays: number;
}

/** Project a scored signal down to what the map actually needs. */
export function toMapPoint(s: Signal): MapPoint {
  return {
    id: s.id,
    title: s.title,
    subtitle: s.subtitle,
    kind: s.kind,
    cusp: s.score.cusp,
    reach: s.score.reach,
    velocity: s.score.velocity,
    velocityBasis: s.score.velocityBasis,
    gradient: s.score.geo.gradient,
    presentMarkets: s.score.geo.presentMarkets,
    confidence: s.score.confidence,
    historyDays: s.series.length,
  };
}

/**
 * The momentum map — spread on x, movement on y.
 *
 * The single most useful picture in the product, because the decision a creator
 * makes is two-dimensional and every list view flattens it to one. Fast-moving
 * and everywhere is a different call from fast-moving and nowhere yet, and only
 * a scatter shows both at once.
 *
 * Design notes:
 *  - Marker AREA encodes confidence, not the score. Area is the honest channel
 *    for "how much do we know", and it means an uncertain signal is literally
 *    smaller and harder to fixate on, which is the correct visual bias.
 *  - Colour encodes kind (3 categories — the palette's first three slots are the
 *    ones validated for all-pairs comparison, which is what a scatter needs).
 *  - The quadrant labels sit in the plot rather than in a legend, because the
 *    quadrants ARE the reading and a reader should not have to assemble it.
 */

const KIND_COLOR: Record<SignalKind, string> = {
  sound: 'var(--s1)',
  topic: 'var(--s2)',
  community: 'var(--s3)',
};

const KIND_LABEL: Record<SignalKind, string> = {
  sound: 'Sounds',
  topic: 'Topics',
  community: 'Communities',
};

interface Placed {
  s: MapPoint;
  x: number;
  y: number;
  r: number;
}

export function MomentumMap({ points, height = 420 }: { points: MapPoint[]; height?: number }) {
  const [hover, setHover] = useState<Placed | null>(null);
  const [kinds, setKinds] = useState<Set<SignalKind>>(new Set(['sound', 'topic', 'community']));
  const clipId = useId();

  const W = 760;
  const H = height;
  const PAD = { t: 22, r: 20, b: 42, l: 52 };
  const plotW = W - PAD.l - PAD.r;
  const plotH = H - PAD.t - PAD.b;

  const placed = useMemo<Placed[]>(() => {
    return points
      .filter((s) => kinds.has(s.kind))
      .map((s) => {
        // y: measured velocity where we have it, geographic gradient where we do
        // not — mapped onto a shared -1..1 "movement" axis. The basis is shown
        // in the tooltip so the two are never silently conflated.
        const movement =
          s.velocityBasis === 'measured'
            ? Math.max(-1, Math.min(1, s.velocity / 0.25))
            : s.gradient * 0.8;
        return {
          s,
          x: Math.max(0, Math.min(1, s.reach)),
          y: Math.max(-1, Math.min(1, movement)),
          // Area proportional to confidence, so radius goes as its square root.
          r: 3.5 + Math.sqrt(Math.max(0.02, s.confidence)) * 7,
        };
      });
  }, [points, kinds]);

  const px = (x: number): number => PAD.l + x * plotW;
  const py = (y: number): number => PAD.t + ((1 - y) / 2) * plotH;

  const toggle = (k: SignalKind): void => {
    const next = new Set(kinds);
    if (next.has(k)) {
      if (next.size > 1) next.delete(k);
    } else next.add(k);
    setKinds(next);
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4">
          {(Object.keys(KIND_LABEL) as SignalKind[]).map((k) => {
            const on = kinds.has(k);
            return (
              <button
                key={k}
                type="button"
                onClick={() => toggle(k)}
                className="flex items-center gap-1.5 text-[11px] font-medium"
                style={{ color: on ? 'var(--ink-2)' : 'var(--ink-3)', opacity: on ? 1 : 0.5 }}
                aria-pressed={on}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 99,
                    background: on ? KIND_COLOR[k] : 'transparent',
                    border: `1.5px solid ${KIND_COLOR[k]}`,
                    display: 'inline-block',
                  }}
                />
                {KIND_LABEL[k]}
              </button>
            );
          })}
        </div>
        <div className="text-[10.5px]" style={{ color: 'var(--ink-3)' }}>
          marker size = confidence
        </div>
      </div>

      <div className="scroll-x">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          style={{ width: '100%', minWidth: 620, height: 'auto', display: 'block' }}
          role="img"
          aria-label="Scatter plot of signals: horizontal axis is market spread, vertical axis is movement"
        >
          <defs>
            <clipPath id={clipId}>
              <rect x={PAD.l} y={PAD.t} width={plotW} height={plotH} />
            </clipPath>
          </defs>

          {/* quadrant wash — the top-left is the one worth acting on */}
          <rect
            x={PAD.l}
            y={PAD.t}
            width={plotW * 0.42}
            height={plotH / 2}
            fill="var(--accent)"
            opacity="0.045"
          />

          {/* gridlines: recessive, hairline */}
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <line
              key={`v${t}`}
              x1={px(t)}
              x2={px(t)}
              y1={PAD.t}
              y2={PAD.t + plotH}
              stroke="var(--grid)"
              strokeWidth="1"
            />
          ))}
          {[-1, -0.5, 0, 0.5, 1].map((t) => (
            <line
              key={`h${t}`}
              x1={PAD.l}
              x2={PAD.l + plotW}
              y1={py(t)}
              y2={py(t)}
              stroke={t === 0 ? 'var(--line-strong)' : 'var(--grid)'}
              strokeWidth="1"
            />
          ))}

          {/* quadrant labels, in-plot */}
          <text x={px(0.02)} y={py(0.93)} fontSize="10.5" fill="var(--accent)" fontWeight="600" letterSpacing="0.06em">
            EARLY · ACT NOW
          </text>
          <text x={px(0.99)} y={py(0.93)} fontSize="10.5" fill="var(--ink-3)" textAnchor="end" letterSpacing="0.06em">
            PEAKING EVERYWHERE
          </text>
          <text x={px(0.02)} y={py(-0.9)} fontSize="10.5" fill="var(--ink-3)" letterSpacing="0.06em">
            QUIET / NICHE
          </text>
          <text x={px(0.99)} y={py(-0.9)} fontSize="10.5" fill="var(--ink-3)" textAnchor="end" letterSpacing="0.06em">
            SATURATED
          </text>

          {/* axis labels */}
          <text x={PAD.l + plotW / 2} y={H - 8} fontSize="11" fill="var(--ink-3)" textAnchor="middle">
            market spread
          </text>
          <text
            x={-(PAD.t + plotH / 2)}
            y={13}
            fontSize="11"
            fill="var(--ink-3)"
            textAnchor="middle"
            transform="rotate(-90)"
          >
            movement
          </text>
          {[
            { v: 1, l: 'fast' },
            { v: 0, l: 'flat' },
            { v: -1, l: 'falling' },
          ].map((t) => (
            <text key={t.l} x={PAD.l - 8} y={py(t.v) + 3.5} fontSize="10" fill="var(--ink-3)" textAnchor="end">
              {t.l}
            </text>
          ))}

          <g clipPath={`url(#${clipId})`}>
            {placed.map((p) => {
              const isHover = hover?.s.id === p.s.id;
              return (
                <g key={p.s.id}>
                  <circle
                    cx={px(p.x)}
                    cy={py(p.y)}
                    r={p.r}
                    fill={KIND_COLOR[p.s.kind]}
                    fillOpacity={isHover ? 0.95 : 0.62}
                    stroke="var(--surface)"
                    strokeWidth="2"
                  />
                  {/* hit target larger than the mark */}
                  <circle
                    cx={px(p.x)}
                    cy={py(p.y)}
                    r={Math.max(14, p.r + 8)}
                    fill="transparent"
                    style={{ cursor: 'pointer' }}
                    onMouseEnter={() => setHover(p)}
                    onMouseLeave={() => setHover(null)}
                  />
                </g>
              );
            })}
          </g>
        </svg>
      </div>

      <div
        className="mt-2 flex min-h-[42px] items-start gap-3 rounded-md px-3 py-2 text-[11.5px]"
        style={{
          background: hover ? 'var(--surface-2)' : 'transparent',
          border: `1px solid ${hover ? 'var(--line)' : 'transparent'}`,
        }}
        aria-live="polite"
      >
        {hover ? (
          <>
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: 99,
                background: KIND_COLOR[hover.s.kind],
                marginTop: 5,
                flexShrink: 0,
              }}
            />
            <div>
              <div style={{ color: 'var(--ink)', fontWeight: 600 }}>
                {hover.s.title}
                {hover.s.subtitle ? (
                  <span style={{ color: 'var(--ink-3)', fontWeight: 400 }}> · {hover.s.subtitle}</span>
                ) : null}
              </div>
              <div className="mono mt-0.5" style={{ color: 'var(--ink-2)' }}>
                cusp {hover.s.cusp.toFixed(1)} · spread {(hover.s.reach * 100).toFixed(0)}%
                {' · '}
                {hover.s.velocityBasis === 'measured'
                  ? `measured ${(hover.s.velocity * 100).toFixed(1)}%/day over ${hover.s.historyDays}d`
                  : `inferred from ${hover.s.presentMarkets} market${hover.s.presentMarkets === 1 ? '' : 's'} (no history yet)`}
                {' · confidence '}
                {(hover.s.confidence * 100).toFixed(0)}%
              </div>
            </div>
          </>
        ) : (
          <span style={{ color: 'var(--ink-3)' }}>
            Hover a point for detail. Top-left is the target zone: moving, but not yet everywhere.
          </span>
        )}
      </div>
    </div>
  );
}
