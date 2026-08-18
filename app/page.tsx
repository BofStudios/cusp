import Link from 'next/link';
import { getPulse } from '../lib/core/pipeline.ts';
import { DEFAULT_MARKET, isMarket, market as marketDef } from '../lib/core/markets.ts';
import { MomentumMap } from '../components/MomentumMap.tsx';
import { toMapPoint } from '../components/mapPoint.ts';
import { SignalRow, SignalRowHeader } from '../components/SignalRow.tsx';
import { DiffusionLegend } from '../components/DiffusionStrip.tsx';
import { StageBadge } from '../components/primitives.tsx';
import type { Signal } from '../lib/core/types.ts';

// The pulse is rebuilt on demand, with its own caching layer underneath.
export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function RadarPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string }>;
}) {
  const sp = await searchParams;
  const code = sp.m && isMarket(sp.m) ? sp.m : DEFAULT_MARKET;
  const def = marketDef(code);
  const pulse = await getPulse(code);

  const signals = pulse.signals;
  const incoming = signals.filter((s) => s.score.geo.incoming).slice(0, 4);
  const breaking = signals.filter((s) => s.score.stage === 'breakout').slice(0, 4);
  const revivals = signals.filter((s) => s.score.freshness.revival).slice(0, 3);
  const okSources = pulse.health.filter((h) => h.ok).length;

  return (
    <div>
      <Header market={def.name} generatedAt={pulse.generatedAt} depth={pulse.snapshotDepth} okSources={okSources} total={pulse.health.length} />

      {/* --- the three answers, before any table --------------------------- */}
      <section className="grid gap-4 pt-6 md:grid-cols-3">
        <Briefing
          title="Coming for you"
          note={`Charting elsewhere, not yet in ${def.name}. The only window where being early is still possible.`}
          signals={incoming}
          empty="Nothing is charting abroad that has not already reached your market."
          accent
        />
        <Briefing
          title="Breaking now"
          note="Past the slow start, not yet past the peak. The steep part of the curve."
          signals={breaking}
          empty="No signal is in confirmed breakout right now. That is a real answer, not an empty state."
        />
        <Briefing
          title="Revivals"
          note="Old releases climbing again. Far less competition than a new release."
          signals={revivals}
          empty="No catalogue track is measurably climbing today."
        />
      </section>

      {/* --- the map ------------------------------------------------------- */}
      <section className="panel mt-8 p-5">
        <div className="mb-1 flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>
            Momentum map
          </h2>
          <p className="text-[11.5px]" style={{ color: 'var(--ink-3)' }}>
            {signals.length} signals · {def.name} as home market
          </p>
        </div>
        <p className="mb-4 max-w-[76ch] text-[12px]" style={{ color: 'var(--ink-2)' }}>
          Every signal placed by how far it has spread and how fast it is moving. The two questions
          are independent, and collapsing them into one ranked list is how trend tools end up
          recommending things that already peaked.
        </p>
        <MomentumMap points={signals.map(toMapPoint)} />
      </section>

      {/* --- the table ----------------------------------------------------- */}
      <section className="panel mt-8">
        <div className="flex flex-wrap items-baseline justify-between gap-3 p-5 pb-3">
          <h2 className="text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>
            Top signals
          </h2>
          <DiffusionLegend />
        </div>
        <div className="scroll-x">
          <div style={{ minWidth: 980 }}>
            <SignalRowHeader />
            {signals.slice(0, 24).map((s, i) => (
              <SignalRow key={s.id} signal={s} home={code} rank={i + 1} />
            ))}
          </div>
        </div>
        <div
          className="flex flex-wrap gap-x-5 gap-y-2 px-5 py-3 text-[12px]"
          style={{ borderTop: '1px solid var(--line)', color: 'var(--ink-3)' }}
        >
          <span>
            Showing 24 of {signals.length}. Full lists, ranked within each kind:
          </span>
          <Link href={`/sounds?m=${code}`} style={{ color: 'var(--ink-2)' }}>
            Sounds →
          </Link>
          <Link href={`/topics?m=${code}`} style={{ color: 'var(--ink-2)' }}>
            Topics →
          </Link>
          <Link href={`/communities?m=${code}`} style={{ color: 'var(--ink-2)' }}>
            Formats →
          </Link>
        </div>
      </section>
    </div>
  );
}

function Header({
  market,
  generatedAt,
  depth,
  okSources,
  total,
}: {
  market: string;
  generatedAt: string;
  depth: number;
  okSources: number;
  total: number;
}) {
  const when = new Date(generatedAt);
  return (
    <div className="pt-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight" style={{ color: 'var(--ink)' }}>
            What is about to break
          </h1>
          <p className="mt-1 max-w-[70ch] text-[13px]" style={{ color: 'var(--ink-2)' }}>
            Cross-referenced from five independent public sources across 27 markets, scored for
            whether the window is still open. Home market: <strong style={{ color: 'var(--ink)' }}>{market}</strong>.
          </p>
        </div>
        <div className="text-right text-[11px]" style={{ color: 'var(--ink-3)' }}>
          <div className="mono">
            {okSources}/{total} sources live
          </div>
          <div className="mono">
            {depth === 1 ? 'first day of own history' : `${depth} days of own history`}
          </div>
          <div className="mono">
            built {when.toISOString().slice(11, 16)} UTC
          </div>
        </div>
      </div>
      {depth < 8 && (
        <div
          className="mt-4 rounded-md px-3 py-2 text-[12px]"
          style={{ background: 'var(--surface-2)', border: '1px solid var(--line)', color: 'var(--ink-2)' }}
        >
          <strong style={{ color: 'var(--ink)' }}>Early install.</strong> Only Wikipedia hands back
          history, so most chart signals currently have their direction inferred from geography
          rather than measured over time. Every collection run adds a day; measured trends take over
          automatically as the store fills. Rows marked{' '}
          <span className="mono" style={{ color: 'var(--good)' }}>◆ measured</span> already have it.
        </div>
      )}
    </div>
  );
}

function Briefing({
  title,
  note,
  signals,
  empty,
  accent = false,
}: {
  title: string;
  note: string;
  signals: Signal[];
  empty: string;
  accent?: boolean;
}) {
  return (
    <div
      className="panel p-4"
      style={accent ? { borderColor: 'var(--accent-dim, var(--line-strong))' } : undefined}
    >
      <h3
        className="text-[12.5px] font-semibold"
        style={{ color: accent ? 'var(--accent)' : 'var(--ink)' }}
      >
        {title}
      </h3>
      <p className="mt-1 text-[11.5px] leading-snug" style={{ color: 'var(--ink-3)' }}>
        {note}
      </p>
      <div className="mt-3 flex flex-col gap-2.5">
        {signals.length === 0 ? (
          <p className="text-[12px]" style={{ color: 'var(--ink-3)' }}>
            {empty}
          </p>
        ) : (
          signals.map((s) => (
            <Link
              key={s.id}
              href={`/signal/${encodeURIComponent(s.id)}`}
              className="flex items-center gap-2.5"
            >
              <span
                className="tnum shrink-0 text-[13px] font-semibold"
                style={{ color: 'var(--ink)', width: 32 }}
              >
                {s.score.cusp.toFixed(0)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-medium" style={{ color: 'var(--ink)' }}>
                  {s.title}
                </span>
                {s.subtitle && (
                  <span className="block truncate text-[11px]" style={{ color: 'var(--ink-3)' }}>
                    {s.subtitle}
                  </span>
                )}
              </span>
              <StageBadge stage={s.score.stage} size="sm" />
            </Link>
          ))
        )}
      </div>
    </div>
  );
}
