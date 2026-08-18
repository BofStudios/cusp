import { NextResponse } from 'next/server';
import { getPulse } from '../../../lib/core/pipeline.ts';
import { DEFAULT_MARKET, isMarket } from '../../../lib/core/markets.ts';

export const dynamic = 'force-dynamic';

/**
 * GET /api/pulse?m=tr[&force=1]
 *
 * The whole scored dataset as JSON. Exposed because the numbers on the screen
 * should be exportable — a ranking you cannot pull into a spreadsheet is a
 * ranking you have to take on trust.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);
  const raw = url.searchParams.get('m');
  const market = raw && isMarket(raw) ? raw : DEFAULT_MARKET;
  const force = url.searchParams.get('force') === '1';

  try {
    const pulse = await getPulse(market, force);
    return NextResponse.json(pulse, {
      headers: { 'cache-control': 'public, max-age=60, stale-while-revalidate=300' },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'pulse failed' },
      { status: 503 },
    );
  }
}
