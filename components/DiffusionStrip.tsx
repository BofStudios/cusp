import { MARKETS, ROLE_NOTE, type MarketRole } from '../lib/core/markets.ts';
import { chartWeight } from '../lib/core/scoring.ts';
import type { MarketPresence } from '../lib/core/types.ts';

/**
 * The diffusion strip — where a signal is, and where it is not.
 *
 * This is the view that justifies polling twenty-seven storefronts. Markets are
 * grouped by how early they historically turn, so the *shape* of the fill is the
 * message: solid on the left and empty on the right is a signal on its way in;
 * the reverse is one on its way out; solid throughout is one that has already
 * happened.
 *
 * Encoding choices follow the sequential rule — one hue, light to dark, carrying
 * magnitude. Absence is drawn as an empty outline rather than as the palest
 * step, because "not charting here" is categorically different from "charting
 * weakly here", and a continuous ramp would blur exactly the distinction the
 * strip exists to show.
 */

const RAMP = ['#0d366b', '#184f95', '#256abf', '#3987e5', '#6da7ec', '#9ec5f4'] as const;

function stepFor(weight: number): string {
  // weight is 0-1, higher = stronger chart position.
  if (weight >= 0.8) return RAMP[5];
  if (weight >= 0.6) return RAMP[4];
  if (weight >= 0.42) return RAMP[3];
  if (weight >= 0.26) return RAMP[2];
  if (weight >= 0.12) return RAMP[1];
  return RAMP[0];
}

const ROLE_ORDER: MarketRole[] = ['bellwether', 'major', 'follower'];
const ROLE_LABEL: Record<MarketRole, string> = {
  bellwether: 'Turns early',
  major: 'Sets visibility',
  follower: 'Turns late',
};

export function DiffusionStrip({
  markets,
  home,
  compact = false,
}: {
  markets: readonly MarketPresence[];
  home: string;
  compact?: boolean;
}) {
  const strength = new Map<string, { w: number; rank: number }>();
  for (const m of markets) {
    if (m.market === 'ww') continue; // a global chart is not a place
    const w = chartWeight(m.rank, m.of);
    const prev = strength.get(m.market);
    if (!prev || w > prev.w) strength.set(m.market, { w, rank: m.rank });
  }

  const cell = compact ? 9 : 13;
  const gap = 2;

  return (
    <div className="flex flex-wrap items-start" style={{ gap: compact ? 10 : 18 }}>
      {ROLE_ORDER.map((role) => {
        const inRole = MARKETS.filter((m) => m.role === role);
        const present = inRole.filter((m) => strength.has(m.code)).length;
        return (
          <div key={role}>
            {!compact && (
              <div className="eyebrow mb-1.5" title={ROLE_NOTE[role]}>
                {ROLE_LABEL[role]}{' '}
                <span className="tnum" style={{ color: 'var(--ink-3)', fontWeight: 500 }}>
                  {present}/{inRole.length}
                </span>
              </div>
            )}
            <div className="flex flex-wrap" style={{ gap, maxWidth: compact ? 132 : 176 }}>
              {inRole.map((m) => {
                const s = strength.get(m.code);
                const isHome = m.code === home;
                return (
                  <span
                    key={m.code}
                    title={
                      s
                        ? `${m.name} — #${s.rank}${isHome ? ' (your market)' : ''}`
                        : `${m.name} — not charting${isHome ? ' (your market)' : ''}`
                    }
                    style={{
                      width: cell,
                      height: cell,
                      borderRadius: 2.5,
                      display: 'inline-block',
                      background: s ? stepFor(s.w) : 'transparent',
                      border: s
                        ? isHome
                          ? '1.5px solid var(--accent)'
                          : '1px solid transparent'
                        : isHome
                          ? '1.5px solid var(--accent)'
                          : '1px solid var(--line-strong)',
                      boxSizing: 'border-box',
                    }}
                  />
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Legend for the strip. Rendered once per page, not per card. */
export function DiffusionLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[10.5px]" style={{ color: 'var(--ink-3)' }}>
      <span className="flex items-center gap-1.5">
        <span style={{ display: 'inline-flex', gap: 2 }}>
          {RAMP.map((c) => (
            <span key={c} style={{ width: 9, height: 9, borderRadius: 2, background: c }} />
          ))}
        </span>
        weak → strong chart position
      </span>
      <span className="flex items-center gap-1.5">
        <span style={{ width: 9, height: 9, borderRadius: 2, border: '1px solid var(--line-strong)' }} />
        not charting
      </span>
      <span className="flex items-center gap-1.5">
        <span style={{ width: 9, height: 9, borderRadius: 2, border: '1.5px solid var(--accent)' }} />
        your market
      </span>
    </div>
  );
}
