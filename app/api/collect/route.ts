import { NextResponse } from 'next/server';
import { buildPulse } from '../../../lib/core/pipeline.ts';
import { MARKETS } from '../../../lib/core/markets.ts';
import { storeStats } from '../../../lib/core/store.ts';

export const dynamic = 'force-dynamic';
// Collection walks every market serially; give it room.
export const maxDuration = 300;

/**
 * POST /api/collect
 *
 * The daily job. Walks every market, records what each source sees, and writes
 * it to the snapshot store. This is what turns Cusp from a snapshot viewer into
 * a momentum engine — without it, most signals stay on inferred direction
 * forever.
 *
 * Markets are collected serially rather than in parallel: the point is to be a
 * good citizen on five free endpoints, and twenty-seven concurrent storefront
 * sweeps is how a free endpoint stops being free.
 */
export async function POST(): Promise<NextResponse> {
  const started = Date.now();
  const results: { market: string; signals: number; ok: number; error?: string }[] = [];

  for (const m of MARKETS) {
    try {
      const pulse = await buildPulse({ market: m.code, enrich: false, persist: true, limit: 60 });
      results.push({
        market: m.code,
        signals: pulse.signals.length,
        ok: pulse.health.filter((h) => h.ok).length,
      });
    } catch (err) {
      results.push({
        market: m.code,
        signals: 0,
        ok: 0,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const stats = await storeStats();
  return NextResponse.json({
    collectedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    markets: results,
    store: stats,
  });
}

/** GET returns store state without collecting, for a cheap health check. */
export async function GET(): Promise<NextResponse> {
  return NextResponse.json(await storeStats());
}
