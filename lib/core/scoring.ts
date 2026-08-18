/**
 * Cusp — the momentum engine.
 *
 * This file answers the only question the product exists to answer: *of
 * everything moving right now, what should I make today?*
 *
 * The naive version of that is "rank by growth", and it is wrong in a specific,
 * expensive way: the fastest-growing thing is often already everywhere, so by
 * the time it tops a growth chart the opportunity has closed. What a creator
 * actually wants is the intersection of three things —
 *
 *   moving fast   ·   not yet saturated   ·   real, not a single-platform blip
 *
 * — which is why the headline score blends velocity, acceleration, remaining
 * headroom, cross-source confirmation and an inverted-U on reach, rather than
 * ranking any one of them.
 *
 * Two rules govern everything below:
 *   1. Every number traces back to something measured. Nothing is invented to
 *      make a card look fuller.
 *   2. When the data cannot support a claim, the claim is not made — the field
 *      goes null and the UI says so. An honest gap beats a confident guess.
 */
import {
  clamp,
  cumsum,
  ewma,
  fitLogistic,
  mean,
  normalisedEntropy,
  round,
  soft,
  softSigned,
  theilSen,
  type LogisticFit,
} from './math.ts';
import { MARKET_ROLES, type MarketRole } from './markets.ts';
import type {
  GeoRead,
  LifecycleStage,
  MarketPresence,
  SignalScore,
  SourceContribution,
  TimePoint,
} from './types.ts';

/**
 * Convert a chart position into a 0-1 strength.
 *
 * Not linear, because attention is not: the gap between #1 and #5 dwarfs the gap
 * between #45 and #50. Audience share on ranked media follows a Zipf-like decay,
 * so strength is log-shaped, which also makes ranks comparable across charts of
 * different lengths (#10 of 25 and #10 of 200 are not the same achievement).
 */
export function chartWeight(rank: number, of: number): number {
  if (!Number.isFinite(rank) || rank < 1 || !Number.isFinite(of) || of < 1) return 0;
  const r = clamp(rank, 1, of);
  return Math.log(1 + of / r) / Math.log(1 + of);
}

export interface ScoreInput {
  /** Measured daily history, ascending by date. May be empty. */
  series: readonly TimePoint[];
  /** Presence across markets, from ranked sources. */
  markets: readonly MarketPresence[];
  /** Which sources contributed. Confirmation counts *distinct* sources. */
  sources: readonly SourceContribution[];
  /** Total markets scanned — the denominator for breadth. */
  marketsScanned: number;
  /** The user's own market, for the geographic read. */
  home: string;
  /** ISO release date, where any source knew one. */
  releaseDate?: string;
  /** Fitted curve, if the caller already computed one (avoids refitting). */
  fit?: LogisticFit | null;
}

/**
 * Daily fractional growth from a measured series, estimated robustly.
 *
 * Works on the log scale so the answer is a *rate* (%/day) rather than an
 * absolute slope — 100 to 200 pageviews and 100k to 200k are the same story and
 * must score the same. Theil–Sen rather than least squares because one viral day
 * should not define the trend.
 */
export function velocityOf(series: readonly TimePoint[]): number {
  if (series.length < 4) return 0;
  const values = series.map((p) => p.v);
  // Smooth first: daily chart data has heavy weekday seasonality.
  const smooth = ewma(values, 0.35);
  const logs = smooth.map((v) => Math.log1p(Math.max(0, v)));
  const { slope } = theilSen(logs);
  // exp(slope) - 1 converts a log-slope into a per-day fractional change.
  const v = Math.expm1(slope);
  // Clamp absurd values from near-zero baselines (1 view to 40 views is not 4000%/day).
  return clamp(v, -0.95, 5);
}

/**
 * Change in velocity across the window — the second derivative.
 *
 * This is the field that separates "still building" from "already turning over"
 * while both still look like growth, which is exactly the distinction that
 * decides whether a creator is early or late.
 */
export function accelerationOf(series: readonly TimePoint[]): number {
  if (series.length < 8) return 0;
  const mid = Math.floor(series.length / 2);
  const first = velocityOf(series.slice(0, mid + 1));
  const second = velocityOf(series.slice(mid));
  return clamp(second - first, -2, 2);
}

/**
 * How far a signal has spread, 0-1: markets weighted by chart strength.
 *
 * Deliberately combines breadth and depth. A track at #1 in one country and one
 * at #30 across twenty are different animals, and a plain market count or a
 * plain best-rank would each collapse that difference.
 */
export function reachOf(markets: readonly MarketPresence[], marketsScanned: number): number {
  if (markets.length === 0) return 0;
  const byMarket = new Map<string, number>();
  for (const m of markets) {
    // 'ww' is a global chart, not a market. Counting it as one would let a
    // single worldwide source manufacture geographic spread on its own.
    if (m.market === 'ww') continue;
    const w = chartWeight(m.rank, m.of);
    byMarket.set(m.market, Math.max(byMarket.get(m.market) ?? 0, w));
  }
  if (byMarket.size === 0) return 0;
  const weights = [...byMarket.values()];
  const total = weights.reduce((a, b) => a + b, 0);
  const breadth = byMarket.size / Math.max(1, marketsScanned);
  const depth = soft(total, Math.max(2, marketsScanned * 0.12));
  // Evenness distinguishes "big in one place" from "everywhere at once".
  const evenness = normalisedEntropy(weights);
  return clamp(0.45 * breadth + 0.4 * depth + 0.15 * evenness, 0, 1);
}

/** Distinct sources backing a signal. The core anti-hype check. */
export function confirmationOf(sources: readonly SourceContribution[]): number {
  return new Set(sources.map((s) => s.source)).size;
}

/**
 * Read a signal's geography as a substitute for the history we do not have yet.
 *
 * This is the answer to the cold-start problem, and it is not a hack. Diffusion
 * research since Rogers has held that an innovation spreads through space and
 * through time as the same process, so a snapshot across many markets carries
 * information about *when* — a track sitting high in early-adopting markets and
 * absent from the slow ones is at a different point on its curve than one that
 * is everywhere, and you can see that on day one without any history at all.
 *
 * The market roles in markets.ts supply the ordering. The gradient is the
 * difference between early-market and late-market strength: strongly positive
 * means "climbing, not yet arrived"; negative means the early markets have
 * already moved on, which is the first thing to happen on the way down and the
 * last thing a plain chart position will tell you.
 */
export function geoOf(markets: readonly MarketPresence[], home: string): GeoRead {
  const strengthByMarket = new Map<string, number>();
  for (const m of markets) {
    // 'ww' is a global chart, not a place — it must never be counted as one.
    if (m.market === 'ww') continue;
    const w = chartWeight(m.rank, m.of);
    strengthByMarket.set(m.market, Math.max(strengthByMarket.get(m.market) ?? 0, w));
  }

  const roleMean = (role: MarketRole): number => {
    const codes = MARKET_ROLES.get(role) ?? [];
    if (codes.length === 0) return 0;
    let sum = 0;
    for (const c of codes) sum += strengthByMarket.get(c) ?? 0;
    return sum / codes.length;
  };

  const bellwether = roleMean('bellwether');
  const major = roleMean('major');
  const follower = roleMean('follower');

  const homeEntry = markets
    .filter((m) => m.market === home)
    .sort((a, b) => a.rank - b.rank)[0];
  const homeRank = homeEntry ? homeEntry.rank : null;

  // Scale the difference so a small absolute gap between two weak readings does
  // not read as a strong gradient.
  const spread = bellwether - follower;
  const scale = Math.max(bellwether, follower, 0.05);
  const gradient = clamp(spread / scale, -1, 1);

  const elsewhere = Math.max(bellwether, major, follower);
  // "Incoming" needs presence in several markets, not just one.
  //
  // A track charting in exactly one foreign market is far more likely to be a
  // local phenomenon than a wave heading somewhere else — a K-pop release that
  // only ever charts in Korea is not on its way to Türkiye. Requiring spread
  // across at least three markets is what separates diffusion from locality,
  // and this flag carries a scoring bonus, so a loose test here would put a
  // wall of purely local hits at the top of the board.
  const incoming = homeRank === null && strengthByMarket.size >= 3 && elsewhere > 0.15;

  return {
    homeRank,
    presentMarkets: strengthByMarket.size,
    bellwether: round(bellwether, 3),
    major: round(major, 3),
    follower: round(follower, 3),
    gradient: round(gradient, 3),
    incoming,
  };
}

interface Lifecycle {
  stage: LifecycleStage;
  saturation: number | null;
  windowDays: number | null;
}

/**
 * Place a signal on the adoption curve.
 *
 * The saturation and window figures are only produced when the fitted ceiling is
 * statistically identifiable (see math.ts). Everywhere else this returns null and
 * the stage is inferred from velocity and reach alone — a weaker claim, honestly
 * labelled, instead of a strong one that happens to be unfounded.
 */
export function lifecycleOf(
  series: readonly TimePoint[],
  velocity: number,
  acceleration: number,
  reach: number,
  fit: LogisticFit | null,
  geo: GeoRead,
): Lifecycle {
  // A measurable decline outranks every other reading.
  if (series.length >= 6 && velocity <= -0.03) {
    return { stage: 'cooling', saturation: fit?.ceilingIdentifiable ? 1 : null, windowDays: 0 };
  }

  if (fit && fit.ceilingIdentifiable && series.length >= 8) {
    const total = cumsum(series.map((p) => Math.max(0, p.v)));
    const used = clamp(total[total.length - 1] / fit.L, 0, 1);
    // Days from now until 90% of the ceiling is consumed.
    // Inverting the logistic: t(0.9L) = t0 + ln(9)/k.
    const t90 = fit.t0 + Math.log(9) / fit.k;
    const windowDays = Math.max(0, Math.round(t90 - (series.length - 1)));
    const stage: LifecycleStage = used >= 0.9 ? 'saturated' : used >= 0.55 ? 'peaking' : 'breakout';
    return { stage, saturation: round(used, 3), windowDays };
  }

  if (series.length >= 4) {
    // Measured movement, unidentifiable ceiling: classify on the movement and
    // claim nothing about the top.
    let stage: LifecycleStage;
    if (velocity > 0.1 && acceleration >= 0) stage = 'breakout';
    else if (velocity > 0.02) stage = reach > 0.55 ? 'peaking' : 'emerging';
    else stage = reach > 0.5 ? 'saturated' : 'emerging';
    return { stage, saturation: null, windowDays: null };
  }

  // No history at all: read the stage off the geography instead. A signal that
  // leads in bellwether markets is early; one that survives only in the late
  // ones has already turned over there, which is what cooling looks like from a
  // single snapshot.
  let stage: LifecycleStage;
  if (geo.presentMarkets === 0) stage = 'emerging';
  else if (geo.gradient > 0.35) stage = reach > 0.5 ? 'breakout' : 'emerging';
  else if (geo.gradient < -0.35) stage = reach > 0.45 ? 'cooling' : 'peaking';
  else stage = reach > 0.6 ? 'saturated' : reach > 0.25 ? 'peaking' : 'emerging';
  return { stage, saturation: null, windowDays: null };
}

/**
 * How much the score can be trusted, 0-1.
 *
 * Surfaced rather than hidden, and it damps the headline score directly — a
 * signal seen once by one source should not outrank one measured for six weeks
 * across four, no matter how steep its single data point looks.
 */
export function confidenceOf(
  series: readonly TimePoint[],
  sources: readonly SourceContribution[],
  fit: LogisticFit | null,
  geo: GeoRead,
): number {
  const history = soft(series.length, 14); // ~14 days gets you to 0.5
  const breadth = clamp(confirmationOf(sources) / 3, 0, 1);
  const shape = fit ? fit.r2 : 0;
  // Independent observations across markets are evidence too. Without this the
  // score treats a track charting in twenty countries as no better established
  // than one seen in a single feed, purely because we lack our own history for
  // it — which would bias the whole ranking toward the one source that happens
  // to hand back a time series.
  const geographic = soft(geo.presentMarkets, 6);
  return clamp(0.34 * history + 0.28 * breadth + 0.15 * shape + 0.23 * geographic, 0, 1);
}

/**
 * Weights for the headline score.
 *
 * Exported so the /method page can render them: a ranking that will not show its
 * own weights is asking to be taken on faith, and this one does not need to be.
 */
export const WEIGHTS = {
  velocity: 0.3,
  acceleration: 0.2,
  headroom: 0.2,
  confirmation: 0.15,
  timing: 0.15,
} as const;

export interface Freshness {
  /** Days since release, or null when unknown. */
  ageDays: number | null;
  /** 0-1 multiplier applied to the headline score. */
  factor: number;
  /** An old track climbing again — a genuine event, not furniture. */
  revival: boolean;
}

/**
 * Age-adjust a signal, and tell a revival apart from an evergreen.
 *
 * Without this the sounds board fills with Wonderwall, Billie Jean and every
 * other catalogue track that charts respectably every single week. They are not
 * trends; they are the baseline. Telling a creator to make something to
 * Wonderwall today is the kind of output that makes a tool untrustworthy.
 *
 * But age alone is the wrong rule, because a genuinely old track that starts
 * *moving* is one of the most valuable things this product can find — that is a
 * sync placement, a film scene, or a meme picking it up, and the competition
 * for it is far thinner than for a new release. So the penalty applies only
 * where age comes with flat measured growth. An old track with real velocity is
 * promoted as a revival instead of demoted as catalogue.
 */
export function freshnessOf(
  releaseDate: string | undefined,
  velocity: number,
  measured: boolean,
): Freshness {
  if (!releaseDate) return { ageDays: null, factor: 1, revival: false };
  const t = Date.parse(releaseDate);
  if (!Number.isFinite(t)) return { ageDays: null, factor: 1, revival: false };

  const ageDays = Math.max(0, Math.round((Date.now() - t) / 86_400_000));
  const climbing = measured && velocity > 0.04;

  if (ageDays > 730 && climbing) return { ageDays, factor: 1.05, revival: true };
  if (ageDays > 730) return { ageDays, factor: 0.45, revival: false };
  if (ageDays > 365) return { ageDays, factor: climbing ? 1 : 0.7, revival: false };
  if (ageDays > 120) return { ageDays, factor: 0.9, revival: false };
  return { ageDays, factor: 1, revival: false };
}

/**
 * The inverted-U on reach — the least obvious and most important idea here.
 *
 * Something visible nowhere is unproven; something visible everywhere is over.
 * The sweet spot is a signal that has escaped its first market but has not yet
 * arrived in most of them, so the curve peaks around a quarter of scanned
 * markets and falls away on both sides. Ranking on reach alone (in either
 * direction) is how trend tools end up recommending either noise or old news.
 */
export function timingOf(reach: number): number {
  const ideal = 0.28;
  const width = 0.26;
  return clamp(Math.exp(-((reach - ideal) ** 2) / (2 * width ** 2)), 0, 1);
}

export function scoreSignal(input: ScoreInput): SignalScore {
  const { series, markets, sources, marketsScanned, home } = input;

  const velocity = velocityOf(series);
  const acceleration = accelerationOf(series);
  const reach = reachOf(markets, marketsScanned);
  const confirmation = confirmationOf(sources);
  const geo = geoOf(markets, home);

  const fit =
    input.fit !== undefined
      ? input.fit
      : series.length >= 8
        ? fitLogistic(cumsum(series.map((p) => Math.max(0, p.v))))
        : null;

  const { stage, saturation, windowDays } = lifecycleOf(
    series,
    velocity,
    acceleration,
    reach,
    fit,
    geo,
  );
  const confidence = confidenceOf(series, sources, fit, geo);

  // Component normalisation, each onto 0-1.
  //
  // Velocity has two possible bases. Where history exists, it is measured. Where
  // it does not — the cold-start case, and the normal case for a chart source on
  // a fresh install — the geographic gradient stands in for it, because a signal
  // strong in early markets and thin in late ones is, by construction, one that
  // has been moving. Without this substitution every song scores identically on
  // day one and the ranking is noise.
  const measured = series.length >= 4;
  const nVelocity = measured
    ? soft(Math.max(0, velocity), 0.15)
    : clamp(0.5 + 0.5 * geo.gradient, 0, 1) * 0.8; // capped: inferred, not measured
  const nAcceleration = measured
    ? clamp(0.5 + 0.5 * softSigned(acceleration, 0.12), 0, 1)
    : 0.5;
  // Unknown headroom is treated as neutral (0.5), never as "plenty" — optimism
  // about the unknown is how a tool talks someone into a dead trend.
  const nHeadroom = saturation === null ? 0.5 : clamp(1 - saturation, 0, 1);
  const nConfirmation = clamp(confirmation / 3, 0, 1);
  const nTiming = timingOf(reach);

  const raw =
    WEIGHTS.velocity * nVelocity +
    WEIGHTS.acceleration * nAcceleration +
    WEIGHTS.headroom * nHeadroom +
    WEIGHTS.confirmation * nConfirmation +
    WEIGHTS.timing * nTiming;

  const freshness = freshnessOf(input.releaseDate, velocity, measured);

  // Damp by confidence, but never to zero: a strong single-source signal should
  // still be visible, just below a corroborated one.
  let cusp = clamp(100 * raw * (0.55 + 0.45 * confidence), 0, 100);
  // A signal climbing everywhere except here is the most actionable thing this
  // product can surface, so it gets an explicit lift rather than having to win
  // on the generic components alone.
  if (geo.incoming) cusp = clamp(cusp * 1.12, 0, 100);
  cusp = clamp(cusp * freshness.factor, 0, 100);

  return {
    cusp: round(cusp, 1),
    freshness,
    velocity: round(velocity, 4),
    acceleration: round(acceleration, 4),
    reach: round(reach, 3),
    saturation,
    confirmation,
    confidence: round(confidence, 3),
    stage,
    windowDays,
    geo,
    velocityBasis: measured ? 'measured' : markets.length > 0 ? 'geographic' : 'none',
    rationale: explain({
      velocity,
      acceleration,
      reach,
      confirmation,
      saturation,
      windowDays,
      stage,
      confidence,
      series,
      markets,
      sources,
      fit,
      geo,
      measured,
      freshness,
    }),
  };
}

interface ExplainInput {
  velocity: number;
  acceleration: number;
  reach: number;
  confirmation: number;
  saturation: number | null;
  windowDays: number | null;
  stage: LifecycleStage;
  confidence: number;
  series: readonly TimePoint[];
  markets: readonly MarketPresence[];
  sources: readonly SourceContribution[];
  fit: LogisticFit | null;
  geo: GeoRead;
  measured: boolean;
  freshness: Freshness;
}

const pct = (x: number): string => `${(x * 100).toFixed(x >= 0.1 || x <= -0.1 ? 0 : 1)}%`;

/**
 * Deterministic, rule-based explanation of a score.
 *
 * No language model anywhere near this. Every sentence is generated from a
 * number the engine actually computed, so the explanation cannot drift from the
 * ranking it is explaining — which is the failure mode of AI-written rationales,
 * and the reason they quietly erode trust in the number beside them.
 */
function explain(i: ExplainInput): string[] {
  const out: string[] = [];

  if (i.measured) {
    const dir = i.velocity > 0 ? 'growing' : i.velocity < 0 ? 'declining' : 'flat';
    out.push(
      `Measured ${dir} ${pct(Math.abs(i.velocity))}/day across ${i.series.length} days of history (robust trend, outlier-resistant).`,
    );
  } else if (i.geo.presentMarkets > 0) {
    const lean =
      i.geo.gradient > 0.2
        ? 'stronger in early-turning markets than in late ones, which is what a signal on the way up looks like'
        : i.geo.gradient < -0.2
          ? 'weaker in early-turning markets than in late ones, which is what a signal on the way down looks like'
          : 'evenly spread across early and late markets';
    out.push(
      `No day-by-day history for this one yet, so direction is inferred from geography: ${lean}. Weighted below a measured trend on purpose.`,
    );
  } else {
    out.push(
      `No measured history and no chart presence — this is a single observation, ranked accordingly.`,
    );
  }

  if (i.geo.incoming) {
    out.push(
      `Not charting in your market yet, but already present in ${i.geo.presentMarkets} others — the case where being early is still possible.`,
    );
  } else if (i.geo.homeRank !== null) {
    out.push(`Already at #${i.geo.homeRank} in your own market.`);
  }

  if (i.series.length >= 8) {
    if (i.acceleration > 0.02) out.push(`Still accelerating: growth is ${pct(i.acceleration)}/day faster in the recent half than the earlier half.`);
    else if (i.acceleration < -0.02) out.push(`Decelerating: growth has slowed by ${pct(Math.abs(i.acceleration))}/day versus the earlier half.`);
    else out.push(`Growth rate is steady across the window — no inflection either way.`);
  }

  const marketCount = new Set(i.markets.map((m) => m.market)).size;
  if (marketCount > 0) {
    const best = i.markets.reduce((a, b) => (a.rank <= b.rank ? a : b));
    out.push(
      `Present in ${marketCount} market${marketCount === 1 ? '' : 's'}, peaking at #${best.rank} in ${best.market.toUpperCase()} (reach ${pct(i.reach)}).`,
    );
  }

  if (i.confirmation >= 2) {
    const names = [...new Set(i.sources.map((s) => s.source))].join(', ');
    out.push(`Confirmed independently by ${i.confirmation} sources (${names}) — unlikely to be a single-platform artefact.`);
  } else {
    out.push(`Seen by one source only — treat as unconfirmed until a second picks it up.`);
  }

  if (i.saturation !== null && i.windowDays !== null) {
    out.push(
      `S-curve fit is identifiable (r²=${i.fit ? i.fit.r2.toFixed(2) : '?'}): roughly ${pct(i.saturation)} of the fitted ceiling is used, leaving about ${i.windowDays} day${i.windowDays === 1 ? '' : 's'} before it flattens.`,
    );
  } else if (i.series.length >= 8) {
    out.push(
      `Ceiling not yet identifiable — the curve has not rolled over, so no saturation or end-date is claimed. This is the honest reading, not a missing value.`,
    );
  }

  if (i.freshness.ageDays !== null) {
    const years = (i.freshness.ageDays / 365).toFixed(1);
    if (i.freshness.revival) {
      out.push(`Released ${years} years ago and climbing again — a revival, where competition is far thinner than for a new release.`);
    } else if (i.freshness.factor < 1) {
      out.push(`Released ${years} years ago with no measured climb: scored as catalogue, not as a trend (score scaled to ${Math.round(i.freshness.factor * 100)}%).`);
    } else if (i.freshness.ageDays <= 120) {
      out.push(`Released ${i.freshness.ageDays} days ago — genuinely new.`);
    }
  }

  out.push(`Confidence ${pct(i.confidence)}, from ${i.series.length} days of history and ${i.confirmation} source${i.confirmation === 1 ? '' : 's'}.`);
  return out;
}

/** Human labels for the lifecycle stages, used across the UI. */
export const STAGE_LABEL: Record<LifecycleStage, string> = {
  emerging: 'Emerging',
  breakout: 'Breakout',
  peaking: 'Peaking',
  saturated: 'Saturated',
  cooling: 'Cooling',
};

export const STAGE_NOTE: Record<LifecycleStage, string> = {
  emerging: 'Small and early. Cheap to try, unproven.',
  breakout: 'Steepest part of the curve. This is the window.',
  peaking: 'Still growing, but slowing. Move now or skip.',
  saturated: 'Near the ceiling. Only a strong angle is worth it.',
  cooling: 'Measurably declining. Let it go.',
};
