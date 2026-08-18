import { getPulse } from '../lib/core/pipeline.ts';
import { DEFAULT_MARKET, isMarket, market as marketDef } from '../lib/core/markets.ts';
import { SignalRow, SignalRowHeader } from './SignalRow.tsx';
import { DiffusionLegend } from './DiffusionStrip.tsx';
import type { SignalKind } from '../lib/core/types.ts';

/**
 * Shared body for the three kind pages.
 *
 * Ranking happens *within* a kind here. That is the honest comparison: sounds
 * and topics are measured by different sources with different history depth, so
 * a mixed ranking would mostly reflect which source exposes a time series rather
 * than what is actually moving.
 */
export async function KindPage({
  kind,
  searchParams,
  title,
  lede,
  note,
}: {
  kind: SignalKind;
  searchParams: Promise<{ m?: string }>;
  title: string;
  lede: string;
  note: string;
}) {
  const sp = await searchParams;
  const code = sp.m && isMarket(sp.m) ? sp.m : DEFAULT_MARKET;
  const def = marketDef(code);
  const pulse = await getPulse(code);
  const signals = pulse.signals.filter((s) => s.kind === kind);

  const measured = signals.filter((s) => s.score.velocityBasis === 'measured').length;
  const confirmed = signals.filter((s) => s.score.confirmation >= 2).length;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4 pt-8">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight" style={{ color: 'var(--ink)' }}>
            {title}
          </h1>
          <p className="mt-1 max-w-[74ch] text-[13px]" style={{ color: 'var(--ink-2)' }}>
            {lede}
          </p>
        </div>
        <div className="mono text-right text-[11px]" style={{ color: 'var(--ink-3)' }}>
          <div>{signals.length} signals</div>
          <div>{measured} with measured history</div>
          <div>{confirmed} multi-source</div>
        </div>
      </div>

      <p
        className="mt-5 max-w-[86ch] rounded-md px-3 py-2 text-[12px]"
        style={{ background: 'var(--surface)', border: '1px solid var(--line)', color: 'var(--ink-2)' }}
      >
        {note}
      </p>

      <section className="panel mt-6">
        <div className="flex flex-wrap items-baseline justify-between gap-3 p-5 pb-3">
          <h2 className="text-[14px] font-semibold" style={{ color: 'var(--ink)' }}>
            Ranked for {def.name}
          </h2>
          <DiffusionLegend />
        </div>
        {signals.length === 0 ? (
          <p className="px-5 pb-5 text-[12.5px]" style={{ color: 'var(--ink-3)' }}>
            No signals of this kind right now. This usually means the source behind them is
            unavailable — check the Sources page rather than assuming nothing is happening.
          </p>
        ) : (
          <div className="scroll-x">
            <div style={{ minWidth: 980 }}>
              <SignalRowHeader />
              {signals.map((s, i) => (
                <SignalRow key={s.id} signal={s} home={code} rank={i + 1} />
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
