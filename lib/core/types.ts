/**
 * Cusp — core domain types.
 *
 * The whole product is built on one idea: a *signal* is an observable thing
 * (a song, a search topic, a community conversation) that several independent
 * public data sources can see at once. We normalise every source into the same
 * shape so that scoring, ranking and cross-confirmation happen on one model.
 */

/** Every data source we speak to. Adding one means adding it here first. */
export type SourceId =
  | 'apple-music'
  | 'deezer'
  | 'google-trends'
  | 'wikipedia'
  | 'reddit'
  | 'itunes';

export type SignalKind = 'sound' | 'topic' | 'community';

/** ISO-3166-1 alpha-2, lowercased, or 'ww' for worldwide. */
export type Market = string;

export interface TimePoint {
  /** ISO date, day granularity: YYYY-MM-DD */
  t: string;
  v: number;
}

/**
 * Presence of a signal in one market, as seen by one source.
 * `rank` is 1-based; lower is better. `of` is the size of the chart it came from,
 * which lets us turn "12th of 100" and "12th of 25" into comparable strengths.
 */
export interface MarketPresence {
  market: Market;
  rank: number;
  of: number;
  source: SourceId;
}

/** What a single source contributed to a signal. Kept for provenance//sources UI. */
export interface SourceContribution {
  source: SourceId;
  /** Raw identifier inside that source (chart position, article title, post id…). */
  nativeId: string;
  /** Human-readable one-liner for the provenance panel. */
  detail: string;
  /** When this observation was fetched. */
  observedAt: string;
  /** Direct link back to the source, so a claim is always checkable. */
  url?: string;
  /** Source-specific numeric payload, kept raw for transparency. */
  raw?: Record<string, number | string | null>;
}

export interface SignalMedia {
  artworkUrl?: string;
  /** 30s preview mp3 (iTunes). Powers the in-app player on /sounds. */
  previewUrl?: string;
  /** Where a creator would actually go to use this. */
  actionUrl?: string;
}

/**
 * The scored output of the momentum engine. Every field is derived, never
 * invented — see lib/core/scoring.ts for the definition of each one.
 */
export interface SignalScore {
  /** 0-100 headline. Weighted blend of the components below. */
  cusp: number;
  /** Robust % change per day of the underlying measure (Theil–Sen on log scale). */
  velocity: number;
  /** Change in velocity across the window halves. Positive = still accelerating. */
  acceleration: number;
  /** 0-1. How widely it has already spread (markets × chart strength). */
  reach: number;
  /**
   * 0-1 fraction of the fitted S-curve ceiling already consumed, or null when
   * the ceiling is not statistically identifiable yet.
   *
   * null is a real answer here, not a missing value: before a curve rolls over,
   * "still climbing" and "about to stop" are indistinguishable in the data, and
   * reporting 0 would dress that ignorance up as a measurement.
   */
  saturation: number | null;
  /** Number of *independent* sources that see this signal. */
  confirmation: number;
  /** How much of the score rests on measured history vs a single snapshot. */
  confidence: number;
  stage: LifecycleStage;
  /**
   * Estimated days until the signal reaches 90% of its fitted ceiling.
   * null when there is not enough history to fit a curve honestly.
   */
  windowDays: number | null;
  /** The geographic read — diffusion across markets, and the home-market position. */
  geo: GeoRead;
  /** Release-age adjustment: separates a revival from evergreen catalogue. */
  freshness: { ageDays: number | null; factor: number; revival: boolean };
  /**
   * What the direction estimate actually rests on. Shown in the UI, because
   * "measured over 60 days" and "inferred from where it is charting" are very
   * different claims and must never look the same on screen.
   */
  velocityBasis: 'measured' | 'geographic' | 'none';
  /** Human-readable, deterministic explanation of the score. No LLM involved. */
  rationale: string[];
}

export interface GeoRead {
  /** Rank in the user's own market, or null when absent there. */
  homeRank: number | null;
  presentMarkets: number;
  /** Mean chart strength across markets of each diffusion role, 0-1. */
  bellwether: number;
  major: number;
  follower: number;
  /** -1..1. Positive = strong in early markets, weak in late ones (climbing). */
  gradient: number;
  /** Strong elsewhere, absent at home. */
  incoming: boolean;
}

export type LifecycleStage =
  | 'emerging'   // pre-inflection, small base, climbing
  | 'breakout'   // steepest part of the curve — the cusp
  | 'peaking'    // past inflection, still growing but decelerating
  | 'saturated'  // flat near the ceiling
  | 'cooling';   // measurably declining

export interface Signal {
  /** Stable across runs: derived from kind + normalised title. */
  id: string;
  kind: SignalKind;
  title: string;
  /** Artist, subreddit, category — whatever qualifies the title. */
  subtitle?: string;
  /** Free-form tags used for clustering and hashtag derivation. */
  tags: string[];
  media: SignalMedia;
  sources: SourceContribution[];
  markets: MarketPresence[];
  /** Measured history, when the source can provide it (Wikipedia, snapshots). */
  series: TimePoint[];
  /** Where `series` came from — matters for how much we trust the fit. */
  seriesSource: SourceId | 'snapshot-store' | null;
  score: SignalScore;
}

export interface SourceHealth {
  source: SourceId;
  ok: boolean;
  /** Milliseconds for the last fetch. */
  latencyMs: number;
  /** Number of records returned. */
  records: number;
  fetchedAt: string;
  /** Populated when ok === false. */
  error?: string;
  /** True when served from the on-disk cache rather than the network. */
  cached: boolean;
  cacheAgeMs?: number;
}

export interface Pulse {
  generatedAt: string;
  market: Market;
  signals: Signal[];
  health: SourceHealth[];
  /** Snapshot count backing the momentum engine for this market. */
  snapshotDepth: number;
}
