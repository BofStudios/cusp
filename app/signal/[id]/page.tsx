import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getPulse } from '../../../lib/core/pipeline.ts';
import { DEFAULT_MARKET, isMarket, market as marketDef, MARKETS } from '../../../lib/core/markets.ts';
import { buildBrief, urgencyLabel } from '../../../lib/core/brief.ts';
import { fitLogistic, cumsum } from '../../../lib/core/math.ts';
import { TrendChart } from '../../../components/TrendChart.tsx';
import { DiffusionStrip, DiffusionLegend } from '../../../components/DiffusionStrip.tsx';
import { BasisTag, ScoreMark, StageBadge, Stat } from '../../../components/primitives.tsx';
import { PlayButton } from '../../../components/AudioPreview.tsx';
import { STAGE_NOTE } from '../../../lib/core/scoring.ts';

export const dynamic = 'force-dynamic';

export default async function SignalPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ m?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const code = sp.m && isMarket(sp.m) ? sp.m : DEFAULT_MARKET;
  const def = marketDef(code);
  const pulse = await getPulse(code);

  const signal = pulse.signals.find((s) => s.id === decodeURIComponent(id));
  if (!signal) notFound();

  const s = signal.score;
  const brief = buildBrief(signal, code);
  const fit =
    signal.series.length >= 8
      ? fitLogistic(cumsum(signal.series.map((p) => Math.max(0, p.v))))
      : null;

  const urgencyColor =
    brief.urgency === 'today'
      ? 'var(--accent)'
      : brief.urgency === 'skip'
        ? 'var(--ink-3)'
        : 'var(--ink)';

  return (
    <div className="pt-6">
      <Link href={`/?m=${code}`} className="text-[12px]" style={{ color: 'var(--ink-3)' }}>
        ← Radar
      </Link>

      {/* --- identity ------------------------------------------------------ */}
      <div className="mt-4 flex flex-wrap items-start gap-5">
        {signal.media.artworkUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={signal.media.artworkUrl}
            alt=""
            width={84}
            height={84}
            style={{ borderRadius: 8, objectFit: 'cover', border: '1px solid var(--line)' }}
          />
        ) : null}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[24px] font-semibold tracking-tight" style={{ color: 'var(--ink)' }}>
              {signal.title}
            </h1>
            <StageBadge stage={s.stage} />
            {signal.kind === 'sound' && (
              <PlayButton id={signal.id} url={signal.media.previewUrl} title={signal.title} size={28} />
            )}
          </div>
          {signal.subtitle && (
            <p className="mt-1 text-[14px]" style={{ color: 'var(--ink-2)' }}>
              {signal.subtitle}
            </p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
            <BasisTag signal={signal} />
            {signal.tags.slice(0, 5).map((t) => (
              <span key={t} className="text-[11px]" style={{ color: 'var(--ink-3)' }}>
                {t}
              </span>
            ))}
          </div>
        </div>
        <div className="flex items-start gap-6">
          <div>
            <div className="eyebrow mb-1">Cusp score</div>
            <ScoreMark value={s.cusp} size="lg" />
          </div>
        </div>
      </div>

      <p className="mt-3 max-w-[80ch] text-[12.5px]" style={{ color: 'var(--ink-3)' }}>
        {STAGE_NOTE[s.stage]}
      </p>

      {/* --- the brief ----------------------------------------------------- */}
      <section className="panel mt-7 p-5" style={{ borderColor: brief.urgency === 'today' ? 'var(--accent)' : 'var(--line)' }}>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>
            Brief
          </h2>
          <span className="text-[12px] font-semibold" style={{ color: urgencyColor }}>
            {urgencyLabel(brief.urgency)}
          </span>
        </div>
        <p className="mt-2 text-[14px] font-medium" style={{ color: 'var(--ink)' }}>
          {brief.verdict}
        </p>
        <p className="mt-3 max-w-[84ch] text-[13px] leading-relaxed" style={{ color: 'var(--ink-2)' }}>
          {brief.angle}
        </p>

        <div className="mt-5 grid gap-5 md:grid-cols-2">
          <div>
            <div className="eyebrow mb-2">Formats that fit</div>
            <ul className="flex flex-col gap-1.5">
              {brief.formats.map((f) => (
                <li key={f} className="flex gap-2 text-[12.5px]" style={{ color: 'var(--ink-2)' }}>
                  <span aria-hidden style={{ color: 'var(--ink-3)' }}>
                    ·
                  </span>
                  {f}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <div className="eyebrow mb-2">
              Hashtags{' '}
              <span style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 400 }}>
                — derived from the title, not measured
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {brief.hashtags.map((h) => (
                <span
                  key={h}
                  className="mono rounded px-1.5 py-0.5 text-[11.5px]"
                  style={{ background: 'var(--surface-2)', color: 'var(--ink-2)' }}
                >
                  {h}
                </span>
              ))}
            </div>
            <p className="mt-2 max-w-[46ch] text-[11px]" style={{ color: 'var(--ink-3)' }}>
              No public API exposes real TikTok or Instagram hashtag volume. Rather than invent
              plausible-looking numbers, Cusp derives candidates from the signal and says so.
            </p>
          </div>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <div className="rounded-md p-3" style={{ background: 'var(--surface-2)' }}>
            <div className="eyebrow mb-1">Timing</div>
            <p className="text-[12.5px]" style={{ color: 'var(--ink-2)' }}>
              {brief.timing}
            </p>
          </div>
          <div className="rounded-md p-3" style={{ background: 'var(--surface-2)' }}>
            <div className="eyebrow mb-1">What could make this wrong</div>
            <p className="text-[12.5px]" style={{ color: 'var(--ink-2)' }}>
              {brief.caution}
            </p>
          </div>
        </div>
      </section>

      {/* --- measurements -------------------------------------------------- */}
      <section className="panel mt-6 p-5">
        <h2 className="text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>
          Measured history
        </h2>
        <p className="mt-1 mb-4 text-[12px]" style={{ color: 'var(--ink-3)' }}>
          {signal.seriesSource === 'wikipedia'
            ? 'Daily pageviews from Wikimedia — a direct measure of public attention, returned with 60 days of history.'
            : signal.seriesSource === 'snapshot-store'
              ? 'Chart strength recorded by Cusp on each collection run. This series grows one point per day from first install.'
              : 'No measured history for this signal yet.'}
        </p>
        <TrendChart
          series={signal.series}
          fit={fit ? { L: fit.L, k: fit.k, t0: fit.t0, identifiable: fit.ceilingIdentifiable } : null}
          valueLabel={signal.seriesSource === 'wikipedia' ? 'pageviews' : 'chart strength'}
        />

        <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6">
          <Stat
            label="Velocity"
            value={s.velocityBasis === 'measured' ? `${(s.velocity * 100).toFixed(1)}%/d` : 'inferred'}
            tone={s.velocity > 0 ? 'good' : s.velocity < 0 ? 'warn' : 'muted'}
            hint="Robust daily growth rate (Theil-Sen on the log scale)."
          />
          <Stat
            label="Acceleration"
            value={s.velocityBasis === 'measured' ? `${(s.acceleration * 100).toFixed(1)}` : '—'}
            hint="Change in velocity between the earlier and later halves of the window."
          />
          <Stat label="Spread" value={`${(s.reach * 100).toFixed(0)}%`} hint="Markets weighted by chart strength." />
          <Stat
            label="Saturation"
            value={s.saturation === null ? 'not claimable' : `${(s.saturation * 100).toFixed(0)}%`}
            tone={s.saturation === null ? 'muted' : s.saturation > 0.8 ? 'warn' : 'default'}
            hint="Share of the fitted ceiling used. Reported only when the ceiling is statistically identifiable."
          />
          <Stat label="Sources" value={`${s.confirmation}`} hint="Independent sources that see this signal." />
          <Stat
            label="Confidence"
            value={`${(s.confidence * 100).toFixed(0)}%`}
            tone={s.confidence > 0.6 ? 'good' : s.confidence < 0.3 ? 'muted' : 'default'}
            hint="History depth, source count, fit quality and market breadth combined."
          />
        </div>
      </section>

      {/* --- geography ----------------------------------------------------- */}
      <section className="panel mt-6 p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>
            Diffusion across markets
          </h2>
          <DiffusionLegend />
        </div>
        <p className="mt-1 mb-4 max-w-[84ch] text-[12px]" style={{ color: 'var(--ink-3)' }}>
          Markets grouped by how early they historically turn. Solid on the left and empty on the
          right is a signal on its way in; the reverse is one on its way out.
        </p>
        <DiffusionStrip markets={signal.markets} home={code} />

        <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label="Markets present" value={`${s.geo.presentMarkets} / ${MARKETS.length}`} />
          <Stat
            label={`Rank in ${def.name}`}
            value={s.geo.homeRank === null ? 'not charting' : `#${s.geo.homeRank}`}
            tone={s.geo.homeRank === null ? 'muted' : 'default'}
          />
          <Stat
            label="Diffusion gradient"
            value={s.geo.gradient > 0.15 ? 'early-leaning' : s.geo.gradient < -0.15 ? 'late-leaning' : 'even'}
            hint="Strength in early-turning markets minus strength in late-turning ones."
          />
          <Stat
            label="Release age"
            value={
              s.freshness.ageDays === null
                ? 'unknown'
                : s.freshness.ageDays < 400
                  ? `${s.freshness.ageDays}d`
                  : `${(s.freshness.ageDays / 365).toFixed(1)}y`
            }
            tone={s.freshness.revival ? 'good' : 'default'}
            hint={s.freshness.revival ? 'Old release climbing again — flagged as a revival.' : undefined}
          />
        </div>
      </section>

      {/* --- reasoning ----------------------------------------------------- */}
      <section className="panel mt-6 p-5">
        <h2 className="text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>
          Why this score
        </h2>
        <p className="mt-1 mb-3 text-[12px]" style={{ color: 'var(--ink-3)' }}>
          Generated from the computed values by fixed rules — not written by a language model, so it
          cannot drift from the number it explains.
        </p>
        <ul className="flex flex-col gap-2">
          {s.rationale.map((r, i) => (
            <li key={i} className="flex gap-2.5 text-[12.5px]" style={{ color: 'var(--ink-2)' }}>
              <span className="tnum shrink-0" style={{ color: 'var(--ink-3)' }}>
                {String(i + 1).padStart(2, '0')}
              </span>
              {r}
            </li>
          ))}
        </ul>
      </section>

      {/* --- provenance ---------------------------------------------------- */}
      <section className="panel mt-6 p-5">
        <h2 className="text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>
          Where this came from
        </h2>
        <p className="mt-1 mb-4 text-[12px]" style={{ color: 'var(--ink-3)' }}>
          Every observation backing this signal, with the raw values and a link to check them.
          {signal.sources.length} observation{signal.sources.length === 1 ? '' : 's'} in total.
        </p>
        <div className="flex flex-col gap-2">
          {signal.sources.slice(0, 40).map((src, i) => (
            <div
              key={`${src.source}-${src.nativeId}-${i}`}
              className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-md px-3 py-2 text-[12px]"
              style={{ background: 'var(--surface-2)' }}
            >
              <span className="mono shrink-0 font-semibold" style={{ color: 'var(--ink)', minWidth: 100 }}>
                {src.source}
              </span>
              <span style={{ color: 'var(--ink-2)' }}>{src.detail}</span>
              {src.url && (
                <a
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ml-auto shrink-0"
                  style={{ color: 'var(--ink-3)' }}
                >
                  check →
                </a>
              )}
            </div>
          ))}
          {signal.sources.length > 40 && (
            <p className="text-[11.5px]" style={{ color: 'var(--ink-3)' }}>
              + {signal.sources.length - 40} more observations across other markets.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
