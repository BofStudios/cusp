/**
 * Cusp — the contract every data source implements.
 *
 * Sources differ wildly (ranked chart, search volume proxy, pageview counter,
 * forum firehose) but the pipeline downstream must not care. Each adapter is
 * responsible for one thing: turning its source into `RawRecord`s and reporting
 * honestly on its own health. No adapter is allowed to throw into the pipeline —
 * a broken source returns `ok: false` and zero records, and the UI shows that.
 */
import type { Market, SignalKind, SignalMedia, SourceId, TimePoint } from '../core/types.ts';

export interface RawRecord {
  kind: SignalKind;
  title: string;
  subtitle?: string;
  tags: string[];
  media: SignalMedia;
  market: Market;
  /** 1-based position when the source is a ranked chart. */
  rank?: number;
  /** Size of the chart the rank came from — makes ranks comparable across sources. */
  of?: number;
  /** Absolute measure where one exists (pageviews, approximate search volume). */
  value?: number;
  /** Identifier inside the source. */
  nativeId: string;
  /** One-line human explanation, shown in the provenance panel. */
  detail: string;
  url?: string;
  /** Measured history, when the source can supply it directly. */
  series?: TimePoint[];
  /**
   * ISO release date where the source knows one.
   *
   * Carries real weight in scoring: a catalogue track charting steadily is not
   * a trend, it is furniture, and without this the evergreens crowd out
   * everything a creator could actually act on.
   */
  releaseDate?: string;
  /** Untouched source numbers, surfaced in the UI so any claim is checkable. */
  raw?: Record<string, number | string | null>;
}

export interface SourceResult {
  source: SourceId;
  records: RawRecord[];
  ok: boolean;
  error?: string;
  latencyMs: number;
  cached: boolean;
  cacheAgeMs?: number;
  fetchedAt: string;
}

/** Build the failure result for a source that could not be reached at all. */
export function failed(source: SourceId, err: unknown, latencyMs: number): SourceResult {
  return {
    source,
    records: [],
    ok: false,
    error: err instanceof Error ? err.message : String(err),
    latencyMs,
    cached: false,
    fetchedAt: new Date().toISOString(),
  };
}
