import type { LifecycleStage, Signal } from '../lib/core/types.ts';
import { STAGE_LABEL, STAGE_NOTE } from '../lib/core/scoring.ts';

const STAGE_COLOR: Record<LifecycleStage, string> = {
  emerging: 'var(--stage-emerging)',
  breakout: 'var(--stage-breakout)',
  peaking: 'var(--stage-peaking)',
  saturated: 'var(--stage-saturated)',
  cooling: 'var(--stage-cooling)',
};

/**
 * Stage badge — colour plus a written label, always both.
 * Stage is the most consequential thing on a card ("is this worth my day?"), so
 * it never rides on hue alone: colourblind readers, greyscale print and
 * forced-colors mode all still get the word.
 */
export function StageBadge({ stage, size = 'md' }: { stage: LifecycleStage; size?: 'sm' | 'md' }) {
  const c = STAGE_COLOR[stage];
  return (
    <span
      title={STAGE_NOTE[stage]}
      className={`inline-flex items-center gap-1.5 rounded-full border font-semibold ${
        size === 'sm' ? 'px-1.5 py-[1px] text-[9.5px]' : 'px-2 py-0.5 text-[10.5px]'
      }`}
      style={{ borderColor: c, color: c, letterSpacing: '0.04em' }}
    >
      <span
        aria-hidden
        style={{ width: 5, height: 5, borderRadius: 99, background: c, display: 'inline-block' }}
      />
      {STAGE_LABEL[stage].toUpperCase()}
    </span>
  );
}

/**
 * The headline 0-100 score, rendered as a figure with a strength bar.
 *
 * A bare number invites false precision — 47.3 reads like a measurement to three
 * significant figures. The bar puts it back on a scale, and the caption names
 * what it is, so the number is read as a ranking position rather than a physical
 * quantity.
 */
export function ScoreMark({ value, size = 'md' }: { value: number; size?: 'sm' | 'md' | 'lg' }) {
  const pctW = Math.max(2, Math.min(100, value));
  const dims = {
    sm: { f: 15, w: 34 },
    md: { f: 20, w: 44 },
    lg: { f: 34, w: 78 },
  }[size];
  return (
    <div style={{ width: dims.w }}>
      <div
        className="tnum font-semibold leading-none"
        style={{ fontSize: dims.f, color: 'var(--ink)' }}
      >
        {value.toFixed(value >= 100 ? 0 : 1)}
      </div>
      <div
        className="mt-1 overflow-hidden rounded-full"
        style={{ height: 3, background: 'var(--line)' }}
        role="img"
        aria-label={`Cusp score ${value.toFixed(1)} out of 100`}
      >
        <div
          style={{
            width: `${pctW}%`,
            height: '100%',
            background: value >= 55 ? 'var(--accent)' : 'var(--s1)',
          }}
        />
      </div>
    </div>
  );
}

/** Small labelled statistic. Used everywhere a number needs a name. */
export function Stat({
  label,
  value,
  hint,
  tone = 'default',
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: 'default' | 'good' | 'warn' | 'muted';
}) {
  const color =
    tone === 'good'
      ? 'var(--good)'
      : tone === 'warn'
        ? 'var(--warn)'
        : tone === 'muted'
          ? 'var(--ink-3)'
          : 'var(--ink)';
  return (
    <div title={hint}>
      <div className="eyebrow">{label}</div>
      <div className="tnum mt-0.5 text-[13px] font-semibold" style={{ color }}>
        {value}
      </div>
    </div>
  );
}

/**
 * The evidence basis marker.
 *
 * "Measured over 60 days" and "inferred from where it charts" are very different
 * claims, and the whole product falls apart if they look the same on screen.
 * This is the tell, and it appears on every card that shows a direction.
 */
export function BasisTag({ signal }: { signal: Signal }) {
  const basis = signal.score.velocityBasis;
  const map = {
    measured: {
      text: `measured · ${signal.series.length}d`,
      color: 'var(--good)',
      title: `Direction computed from ${signal.series.length} days of daily observations${signal.seriesSource ? ` (${signal.seriesSource})` : ''}.`,
    },
    geographic: {
      text: `inferred · ${signal.score.geo.presentMarkets} market${signal.score.geo.presentMarkets === 1 ? '' : 's'}`,
      color: 'var(--ink-3)',
      title:
        'No day-by-day history yet. Direction inferred from how the signal is distributed across early- and late-turning markets — a weaker claim, weighted lower.',
    },
    none: {
      text: 'single observation',
      color: 'var(--ink-3)',
      title: 'Seen once, with no history and no chart spread. Ranked accordingly.',
    },
  }[basis];

  return (
    <span
      title={map.title}
      className="mono inline-flex items-center gap-1 text-[10px]"
      style={{ color: map.color }}
    >
      <span aria-hidden>{basis === 'measured' ? '◆' : '◇'}</span>
      {map.text}
    </span>
  );
}

/** Percentage-style delta with an explicit sign and direction glyph. */
export function Delta({ value, suffix = '/d' }: { value: number; suffix?: string }) {
  if (!Number.isFinite(value) || value === 0) {
    return (
      <span className="tnum text-[12px]" style={{ color: 'var(--ink-3)' }}>
        —
      </span>
    );
  }
  const up = value > 0;
  return (
    <span
      className="tnum text-[12px] font-semibold"
      style={{ color: up ? 'var(--good)' : 'var(--bad)' }}
    >
      <span aria-hidden>{up ? '▲' : '▼'}</span> {up ? '+' : ''}
      {(value * 100).toFixed(1)}%{suffix}
    </span>
  );
}

export { STAGE_COLOR };
