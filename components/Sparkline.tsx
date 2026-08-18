import type { TimePoint } from '../lib/core/types.ts';

/**
 * A sparkline that refuses to lie.
 *
 * Two decisions worth naming:
 *
 * 1. It draws the *measured* range, never a smoothed or padded one, and where
 *    there is not enough data it draws nothing and says so. A sparkline with two
 *    points looks exactly as confident as one with sixty, which is precisely the
 *    misreading this product cannot afford.
 *
 * 2. The baseline is the series minimum, not zero, and the caption says so.
 *    Truncated axes exaggerate — but for daily pageviews a zero baseline flattens
 *    every real movement into a straight line. The honest fix is to truncate and
 *    label it, not to pretend.
 */
export function Sparkline({
  series,
  width = 132,
  height = 32,
  color = 'var(--s1)',
  showArea = true,
  label,
}: {
  series: readonly TimePoint[];
  width?: number;
  height?: number;
  color?: string;
  showArea?: boolean;
  label?: string;
}) {
  if (series.length < 3) {
    return (
      <div
        style={{ width, height }}
        className="flex items-center text-[10px]"
        aria-label="No measured history yet"
      >
        <span style={{ color: 'var(--ink-3)' }}>no history yet</span>
      </div>
    );
  }

  const values = series.map((p) => p.v);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pad = 2;
  const w = width - pad * 2;
  const h = height - pad * 2;

  const x = (i: number): number => pad + (i / (series.length - 1)) * w;
  const y = (v: number): number => pad + h - ((v - min) / span) * h;

  const line = series.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const area = `${line} L${x(series.length - 1).toFixed(1)},${(pad + h).toFixed(1)} L${x(0).toFixed(1)},${(pad + h).toFixed(1)} Z`;

  const last = series[series.length - 1];
  const first = series[0];
  const dir = last.v >= first.v ? 'rising' : 'falling';
  const gid = `spark-${Math.abs(hash(`${series.length}-${first.t}-${last.v}`))}`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={
        label ??
        `${dir} from ${Math.round(first.v).toLocaleString()} to ${Math.round(last.v).toLocaleString()} over ${series.length} days`
      }
      style={{ display: 'block', overflow: 'visible' }}
    >
      {showArea && (
        <>
          <defs>
            <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.26" />
              <stop offset="100%" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={area} fill={`url(#${gid})`} />
        </>
      )}
      <path d={line} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      {/* The most recent point is the one being judged, so it is marked. */}
      <circle cx={x(series.length - 1)} cy={y(last.v)} r="2.5" fill={color} />
      <circle cx={x(series.length - 1)} cy={y(last.v)} r="4.5" fill={color} opacity="0.22" />
    </svg>
  );
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return h;
}
