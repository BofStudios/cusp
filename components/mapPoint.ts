import type { Signal, SignalKind } from '../lib/core/types.ts';

/**
 * The projection a scatter point needs — and nothing else.
 *
 * This lives in its own module rather than beside the chart because the chart is
 * a client component, and a function exported from a `'use client'` file cannot
 * be *called* on the server: it is only available to be rendered or passed as a
 * prop. The projection has to run on the server, so it belongs here.
 *
 * Why project at all: whatever a client component receives is serialised into
 * the document for every one of ~76 signals, and a full `Signal` drags along
 * every source observation across 27 markets plus a 60-point series — none of
 * which the scatter reads.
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
