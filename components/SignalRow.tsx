import Link from 'next/link';
import type { Signal } from '../lib/core/types.ts';
import { Sparkline } from './Sparkline.tsx';
import { DiffusionStrip } from './DiffusionStrip.tsx';
import { BasisTag, Delta, ScoreMark, StageBadge } from './primitives.tsx';
import { PlayButton } from './AudioPreview.tsx';

/**
 * One signal, as a dense row.
 *
 * The information order is the decision order a creator actually follows:
 * how strong · what stage · what is it · is it moving · where is it · what do I
 * do. Everything on the row is either a measurement or a label for one; nothing
 * is here to fill space.
 */
export function SignalRow({ signal, home, rank }: { signal: Signal; home: string; rank?: number }) {
  const s = signal.score;
  const art = signal.media.artworkUrl;

  return (
    <div
      className="grid items-center gap-x-4 gap-y-3 px-3 py-3"
      style={{
        gridTemplateColumns: 'minmax(0,1fr)',
        borderTop: '1px solid var(--line)',
      }}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 lg:flex-nowrap">
        {/* rank + score */}
        <div className="flex items-center gap-3" style={{ minWidth: 96 }}>
          {rank !== undefined && (
            <span className="tnum text-[11px]" style={{ color: 'var(--ink-3)', width: 20 }}>
              {rank}
            </span>
          )}
          <ScoreMark value={s.cusp} />
        </div>

        {/* identity */}
        <div className="flex min-w-0 flex-1 items-center gap-3" style={{ minWidth: 260 }}>
          {signal.kind === 'sound' ? (
            <PlayButton id={signal.id} url={signal.media.previewUrl} title={signal.title} />
          ) : art ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={art}
              alt=""
              width={30}
              height={30}
              style={{ borderRadius: 5, objectFit: 'cover', flexShrink: 0 }}
            />
          ) : (
            <span
              aria-hidden
              style={{
                width: 30,
                height: 30,
                borderRadius: 5,
                background: 'var(--surface-2)',
                flexShrink: 0,
              }}
            />
          )}
          <div className="min-w-0">
            <Link
              href={`/signal/${encodeURIComponent(signal.id)}`}
              className="block truncate text-[13.5px] font-semibold hover:underline"
              style={{ color: 'var(--ink)' }}
            >
              {signal.title}
            </Link>
            <div className="flex items-center gap-2 truncate text-[11.5px]" style={{ color: 'var(--ink-3)' }}>
              {signal.subtitle ? <span className="truncate">{signal.subtitle}</span> : null}
              {s.freshness.revival && (
                <span
                  className="shrink-0 rounded px-1 text-[9.5px] font-semibold"
                  style={{ background: 'var(--accent)', color: '#141405' }}
                  title="Old release climbing again — thinner competition than a new one"
                >
                  REVIVAL
                </span>
              )}
              {s.geo.incoming && (
                <span
                  className="shrink-0 rounded px-1 text-[9.5px] font-semibold"
                  style={{ border: '1px solid var(--accent)', color: 'var(--accent)' }}
                  title="Charting elsewhere but not in your market yet"
                >
                  INCOMING
                </span>
              )}
            </div>
          </div>
        </div>

        {/* stage */}
        <div style={{ width: 104, flexShrink: 0 }}>
          <StageBadge stage={s.stage} />
        </div>

        {/* movement */}
        <div style={{ width: 148, flexShrink: 0 }}>
          <div className="flex items-center gap-2">
            <Sparkline
              series={signal.series}
              width={84}
              height={26}
              color={s.velocity >= 0 ? 'var(--s1)' : 'var(--s2)'}
            />
            {s.velocityBasis === 'measured' ? (
              <Delta value={s.velocity} />
            ) : (
              <span className="tnum text-[11px]" style={{ color: 'var(--ink-3)' }}>
                {s.geo.gradient > 0.15 ? 'early' : s.geo.gradient < -0.15 ? 'late' : 'even'}
              </span>
            )}
          </div>
          <div className="mt-1">
            <BasisTag signal={signal} />
          </div>
        </div>

        {/* geography */}
        <div style={{ width: 156, flexShrink: 0 }}>
          <DiffusionStrip markets={signal.markets} home={home} compact />
        </div>

        {/* window */}
        <div style={{ width: 92, flexShrink: 0 }} className="text-right">
          {s.windowDays !== null ? (
            <>
              <div className="tnum text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>
                {s.windowDays}d
              </div>
              <div className="text-[10px]" style={{ color: 'var(--ink-3)' }}>
                est. window
              </div>
            </>
          ) : (
            <>
              <div className="tnum text-[15px]" style={{ color: 'var(--ink-3)' }}>
                —
              </div>
              <div className="text-[10px]" style={{ color: 'var(--ink-3)' }} title="The curve has not rolled over, so no end date can be estimated honestly.">
                not estimable
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Column headings matching SignalRow's layout. */
export function SignalRowHeader() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 px-3 pb-2 lg:flex-nowrap">
      <div className="eyebrow" style={{ minWidth: 96 }}>
        Cusp
      </div>
      <div className="eyebrow flex-1" style={{ minWidth: 260 }}>
        Signal
      </div>
      <div className="eyebrow" style={{ width: 104 }}>
        Stage
      </div>
      <div className="eyebrow" style={{ width: 148 }}>
        Movement
      </div>
      <div className="eyebrow" style={{ width: 156 }}>
        Diffusion
      </div>
      <div className="eyebrow text-right" style={{ width: 92 }}>
        Window
      </div>
    </div>
  );
}
