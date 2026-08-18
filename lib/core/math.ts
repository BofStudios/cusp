/**
 * Cusp — statistics used by the momentum engine.
 *
 * Deliberately dependency-free and deliberately *robust*: trend data from public
 * charts is spiky, short, and full of outliers (a single TV appearance, a bot
 * wave, a chart reshuffle). Ordinary least squares chases those spikes, so the
 * trend estimator here is Theil-Sen, which tolerates roughly 29% contaminated
 * points before it breaks down.
 *
 * Every function is pure and total: given rubbish input it returns a defined,
 * neutral value rather than NaN, because these feed a UI that must always render.
 */

export const clamp = (x: number, lo: number, hi: number): number =>
  x < lo ? lo : x > hi ? hi : x;

export function mean(xs: readonly number[]): number {
  if (xs.length === 0) return 0;
  let s = 0;
  for (const x of xs) s += x;
  return s / xs.length;
}

export function median(xs: readonly number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function stdev(xs: readonly number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  let acc = 0;
  for (const x of xs) acc += (x - m) ** 2;
  return Math.sqrt(acc / (xs.length - 1));
}

/** Linear-interpolated percentile. `p` in 0-1. */
export function percentile(xs: readonly number[], p: number): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const idx = clamp(p, 0, 1) * (s.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return s[lo];
  return s[lo] + (s[hi] - s[lo]) * (idx - lo);
}

/** Median absolute deviation, scaled to be a consistent estimator of sigma. */
export function mad(xs: readonly number[]): number {
  if (xs.length === 0) return 0;
  const m = median(xs);
  return 1.4826 * median(xs.map((x) => Math.abs(x - m)));
}

/**
 * Exponentially weighted moving average.
 * alpha in (0,1]; higher = more responsive, lower = smoother.
 */
export function ewma(xs: readonly number[], alpha = 0.4): number[] {
  if (xs.length === 0) return [];
  const out = new Array<number>(xs.length);
  out[0] = xs[0];
  for (let i = 1; i < xs.length; i++) out[i] = alpha * xs[i] + (1 - alpha) * out[i - 1];
  return out;
}

/**
 * Theil-Sen slope: the median of pairwise slopes.
 *
 * O(n^2) in the number of points, which is fine — our series are at most ~90
 * daily points. Longer inputs are sub-sampled deterministically so a
 * pathological series cannot stall a request.
 */
export function theilSen(
  ys: readonly number[],
  xs?: readonly number[],
): { slope: number; intercept: number } {
  const n = ys.length;
  if (n < 2) return { slope: 0, intercept: n === 1 ? ys[0] : 0 };
  const X = xs ?? ys.map((_, i) => i);

  const slopes: number[] = [];
  const stride = n > 120 ? Math.ceil(n / 120) : 1;
  for (let i = 0; i < n; i += stride) {
    for (let j = i + 1; j < n; j += stride) {
      const dx = X[j] - X[i];
      if (dx === 0) continue;
      slopes.push((ys[j] - ys[i]) / dx);
    }
  }
  if (slopes.length === 0) return { slope: 0, intercept: median(ys) };
  const slope = median(slopes);
  const intercept = median(ys.map((y, i) => y - slope * X[i]));
  return { slope, intercept };
}

/** Pearson correlation. Returns 0 for degenerate input. */
export function pearson(a: readonly number[], b: readonly number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 3) return 0;
  const ma = mean(a.slice(0, n));
  const mb = mean(b.slice(0, n));
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i] - ma;
    const y = b[i] - mb;
    num += x * y;
    da += x * x;
    db += y * y;
  }
  const den = Math.sqrt(da * db);
  return den === 0 ? 0 : clamp(num / den, -1, 1);
}

/** Robust z-score of the last point against the rest of the series, using MAD. */
export function robustZ(xs: readonly number[]): number {
  if (xs.length < 4) return 0;
  const body = xs.slice(0, -1);
  const scale = mad(body) || stdev(body);
  if (scale === 0) return 0;
  return (xs[xs.length - 1] - median(body)) / scale;
}

export interface LogisticFit {
  /** Ceiling (carrying capacity) in the units of the cumulative series. */
  L: number;
  /** Growth rate per day. */
  k: number;
  /** Day index of the inflection point (steepest growth). */
  t0: number;
  /** Coefficient of determination on the cumulative series, 0-1. */
  r2: number;
  /**
   * Whether the ceiling can honestly be claimed from this data.
   *
   * This is the single most important flag in the file. A logistic curve is only
   * *identifiable* once the observation window contains the inflection point and
   * the growth has visibly slowed — before that, a still-accelerating series and
   * a series about to flatten look identical, and any ceiling the optimiser
   * reports is an artefact of where the grid happened to stop.
   *
   * Getting this wrong is the worst failure this product can have: telling a
   * creator a trend is finished while it is still climbing. When this is false,
   * saturation and the opportunity window must not be reported as fact.
   */
  ceilingIdentifiable: boolean;
  /**
   * Observed deceleration, 0-1: how far recent daily growth has fallen from the
   * series peak daily growth. 0 = still growing at peak rate, 1 = fully stalled.
   */
  deceleration: number;
  /** Fraction of peak daily growth given up across the back half, 0-1. */
  rollover: number;
  /** Signal-to-noise of that back-half decline. Below ~1 it is indistinguishable from drift. */
  rolloverSnr: number;
}

/**
 * Fit a 3-parameter logistic curve  y(t) = L / (1 + e^(-k (t - t0)))  to a
 * *cumulative* series.
 *
 * Diffusion of an idea through a population is the textbook case for an S-curve:
 * slow start, steep middle, flat top. Where a signal sits on that curve is
 * exactly what a creator needs to know — the steep middle is the cusp, the flat
 * top means they are late.
 *
 * Method: coarse grid over (L, k, t0) followed by two rounds of local
 * refinement, minimising squared error. Gradient methods are overkill for three
 * parameters and this is numerically bulletproof, which matters more here.
 * Returns null when the data cannot support an honest fit.
 */
export function fitLogistic(cumulative: readonly number[]): LogisticFit | null {
  const n = cumulative.length;
  if (n < 8) return null;
  const last = cumulative[n - 1];
  if (last <= 0) return null;
  // A cumulative series must be non-decreasing to be meaningful here.
  for (let i = 1; i < n; i++) if (cumulative[i] < cumulative[i - 1] - 1e-9) return null;

  const sse = (L: number, k: number, t0: number): number => {
    let acc = 0;
    for (let t = 0; t < n; t++) {
      const yhat = L / (1 + Math.exp(-k * (t - t0)));
      const d = cumulative[t] - yhat;
      acc += d * d;
    }
    return acc;
  };

  let best = { L: last * 1.2, k: 0.2, t0: n / 2, err: Infinity };

  // Coarse grid. The ceiling cannot sit below what we have already observed.
  const Ls = [1.02, 1.1, 1.25, 1.5, 2, 3, 5, 8].map((m) => last * m);
  const Ks = [0.03, 0.06, 0.1, 0.15, 0.22, 0.3, 0.45, 0.7];
  const T0s = Array.from({ length: 13 }, (_, i) => (i / 12) * (n * 1.6) - n * 0.15);

  for (const L of Ls)
    for (const k of Ks)
      for (const t0 of T0s) {
        const err = sse(L, k, t0);
        if (err < best.err) best = { L, k, t0, err };
      }

  // Local refinement: shrink the neighbourhood twice around the incumbent.
  for (const span of [0.35, 0.12]) {
    const cand = { ...best };
    for (let i = -3; i <= 3; i++)
      for (let j = -3; j <= 3; j++)
        for (let m = -3; m <= 3; m++) {
          const L = best.L * (1 + (i / 3) * span);
          const k = best.k * (1 + (j / 3) * span);
          const t0 = best.t0 + (m / 3) * span * n;
          if (L < last || k <= 0.005) continue;
          const err = sse(L, k, t0);
          if (err < cand.err) {
            cand.L = L;
            cand.k = k;
            cand.t0 = t0;
            cand.err = err;
          }
        }
    best = cand;
  }

  const ybar = mean(cumulative);
  let sst = 0;
  for (const y of cumulative) sst += (y - ybar) ** 2;
  const r2 = sst === 0 ? 0 : clamp(1 - best.err / sst, 0, 1);
  // Refuse to report a shape the data does not actually show.
  if (r2 < 0.5) return null;

  // --- Identifiability gate -------------------------------------------------
  // Measure deceleration from the DATA, not from the model, so the model cannot
  // vouch for itself. Compare smoothed recent daily growth against the peak
  // smoothed daily growth over the window.
  const daily: number[] = [];
  for (let i = 1; i < n; i++) daily.push(Math.max(0, cumulative[i] - cumulative[i - 1]));
  const smoothed = ewma(daily, 0.35);

  // Reference the 90th percentile, not the single maximum. On a noisy series the
  // maximum is whichever day got the luckiest draw, so measuring the decline
  // from it manufactures deceleration out of pure regression to the mean — the
  // exact way a random walk fakes a finished trend.
  const peakDaily = percentile(smoothed, 0.9);
  const tailLen = Math.max(2, Math.round(smoothed.length * 0.25));
  const recentDaily = mean(smoothed.slice(-tailLen));
  const deceleration = peakDaily <= 0 ? 0 : clamp(1 - recentDaily / peakDaily, 0, 1);

  // Second, independent test: daily growth must be trending DOWN across the back
  // half of the window. A random walk drifts without direction, so its robust
  // slope sits near zero; a saturating curve has a decisively negative one.
  const back = smoothed.slice(Math.floor(smoothed.length / 2));
  const backFit = theilSen(back);
  const rollover = peakDaily <= 0 ? 0 : clamp((-backFit.slope * back.length) / peakDaily, 0, 1);

  // Third test: is that downward slope real, or is it noise wearing a trend?
  // Detrend the back half and compare the slope against the residual scatter.
  // A saturating curve declines smoothly (small residuals, high ratio); a random
  // walk wanders, so any slope it shows is buried in its own variance.
  const resid = back.map((y, i) => y - (backFit.intercept + backFit.slope * i));
  const noise = mad(resid) || stdev(resid);
  const rolloverSnr =
    backFit.slope >= 0
      ? 0
      : noise <= 1e-12
        ? Infinity
        : (Math.abs(backFit.slope) * Math.sqrt(back.length)) / noise;

  // Thresholds are measured, not guessed: scripts/calibrate.ts grid-searches all
  // three against 200 genuinely saturating curves and 200 that only look like it
  // (random walks, pre-inflection growth), and reports the frontier. A false
  // positive here means telling a creator a still-climbing trend is finished, so
  // the gate is tuned for zero false positives rather than best accuracy.
  //
  // Result: deceleration >= 0.55 alone separates the populations completely
  // (100% recall, 0 false positives). The SNR floor is cheap insurance for real
  // data, which is dirtier than anything synthesised here; it costs no recall on
  // the calibration set. An explicit `rollover` threshold earned nothing and was
  // dropped rather than kept as decoration — the value is still reported so the
  // UI can show the shape of the decline.
  const inflectionObserved = best.t0 <= n - 2;
  const ceilingIdentifiable = inflectionObserved && deceleration >= 0.55 && rolloverSnr >= 0.2;

  return {
    L: best.L,
    k: best.k,
    t0: best.t0,
    r2,
    ceilingIdentifiable,
    deceleration,
    rollover,
    rolloverSnr,
  };
}

/** Running total of a series. */
export function cumsum(xs: readonly number[]): number[] {
  const out: number[] = [];
  let acc = 0;
  for (const x of xs) {
    acc += x;
    out.push(acc);
  }
  return out;
}

/**
 * Map an unbounded quantity onto 0-1 with a soft knee.
 * `half` is the value that maps to 0.5 — it sets the scale of "a lot".
 */
export function soft(x: number, half: number): number {
  if (half <= 0) return 0;
  const v = Math.max(0, x);
  return v / (v + half);
}

/** Signed version of `soft`, onto -1..1. */
export function softSigned(x: number, half: number): number {
  return Math.sign(x) * soft(Math.abs(x), half);
}

/**
 * Shannon entropy of a distribution, normalised to 0-1.
 *
 * Used to measure how evenly a signal is spread across markets: a song that is
 * #1 in one country only is a different animal from one that is #12 in thirty,
 * and rank alone cannot tell them apart.
 */
export function normalisedEntropy(weights: readonly number[]): number {
  const total = weights.reduce((a, b) => a + Math.max(0, b), 0);
  if (total <= 0 || weights.length < 2) return 0;
  let h = 0;
  for (const w of weights) {
    const p = Math.max(0, w) / total;
    if (p > 0) h -= p * Math.log(p);
  }
  return clamp(h / Math.log(weights.length), 0, 1);
}

/** Round to `d` decimals — keeps JSON payloads small and stable across runs. */
export function round(x: number, d = 2): number {
  const f = 10 ** d;
  return Math.round(x * f) / f;
}
