/**
 * Cusp — the pipeline: sources in, scored signals out.
 *
 * Three jobs, in order:
 *
 *   1. FETCH   every source concurrently, tolerating any of them failing.
 *   2. RESOLVE the records into entities — the hard part, because five sources
 *      describe the same song five different ways and the whole cross-source
 *      claim rests on getting this right.
 *   3. SCORE   each entity against measured history and rank the result.
 *
 * Step 2 is a record-linkage problem. Compared pairwise it is O(n²) over ~1700
 * records, which is millions of string similarities per request. So candidates
 * are narrowed first with a token inverted index (standard "blocking"): two
 * records can only be the same entity if they share at least one meaningful
 * token, which drops the comparison count by two orders of magnitude while
 * missing nothing a title-similarity test would have caught anyway.
 */
import { fetchAppleMusic } from '../sources/apple-music.ts';
import { fetchDeezer } from '../sources/deezer.ts';
import { fetchGoogleTrends } from '../sources/google-trends.ts';
import { fetchWikipedia } from '../sources/wikipedia.ts';
import { fetchReddit } from '../sources/reddit.ts';
import { enrichBatch } from '../sources/itunes.ts';
import { failed as failedSource, type RawRecord, type SourceResult } from '../sources/types.ts';
import { withBudget } from './http.ts';
import { normalizeTitle, sameEntity, sameTrack, slugId } from './identity.ts';
import { DIFFUSION_MARKETS, MARKETS } from './markets.ts';
import { chartWeight, scoreSignal } from './scoring.ts';
import {
  appendObservations,
  hasObservations,
  indexHistory,
  invalidate,
  loadRecent,
  snapshotDepth,
  today,
  type Observation,
} from './store.ts';
import type {
  Market,
  Pulse,
  Signal,
  SignalKind,
  SourceContribution,
  SourceHealth,
  TimePoint,
} from './types.ts';

/** Words too common to block on — they would put half the corpus in one bucket. */
const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'in', 'on', 'to', 'for', 'you', 'me', 'my',
  've', 'bir', 'bu', 'ile', 'da', 'de', 'ki', 'ne', 'la', 'le', 'el', 'der', 'die', 'das',
  'feat', 'remix', 'version', 'official', 'video', 'new', 'song',
]);

interface Cluster {
  kind: SignalKind;
  key: string;
  title: string;
  subtitle?: string;
  tags: Set<string>;
  records: RawRecord[];
}

function blockingTokens(norm: string): string[] {
  const toks = norm.split(' ').filter((t) => t.length >= 3 && !STOPWORDS.has(t));
  // Fall back to the whole string for very short titles ("ay", "kpop") so they
  // are still comparable rather than silently unlinkable.
  return toks.length > 0 ? toks.slice(0, 6) : [norm].filter(Boolean);
}

/**
 * Group raw records into entities.
 *
 * Music gets the artist-aware comparison (titles collide constantly — "Alone",
 * "Happy"); other kinds compare on title alone. Records are processed
 * highest-signal-first so a cluster takes its canonical name from the strongest
 * observation rather than from whichever source happened to be parsed first.
 */
export function resolveEntities(records: readonly RawRecord[]): Cluster[] {
  const clusters: Cluster[] = [];
  const index = new Map<string, number[]>(); // token -> cluster indices

  const ordered = [...records].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1;
    return (a.rank ?? 999) - (b.rank ?? 999);
  });

  for (const rec of ordered) {
    const norm = normalizeTitle(rec.title);
    if (!norm) continue;
    const tokens = blockingTokens(norm);

    // Gather candidate clusters sharing any token.
    const seen = new Set<number>();
    for (const t of tokens) {
      for (const ci of index.get(`${rec.kind}|${t}`) ?? []) seen.add(ci);
    }

    let target = -1;
    for (const ci of seen) {
      const c = clusters[ci];
      if (c.kind !== rec.kind) continue;
      const match =
        rec.kind === 'sound'
          ? sameTrack(c.key, c.subtitle, norm, rec.subtitle)
          : sameEntity(c.key, norm);
      if (match) {
        target = ci;
        break;
      }
    }

    if (target === -1) {
      const c: Cluster = {
        kind: rec.kind,
        key: norm,
        title: rec.title,
        subtitle: rec.subtitle,
        tags: new Set(rec.tags),
        records: [rec],
      };
      clusters.push(c);
      const ci = clusters.length - 1;
      for (const t of tokens) {
        const k = `${rec.kind}|${t}`;
        const arr = index.get(k);
        if (arr) arr.push(ci);
        else index.set(k, [ci]);
      }
    } else {
      const c = clusters[target];
      c.records.push(rec);
      for (const t of rec.tags) c.tags.add(t);
      if (!c.subtitle && rec.subtitle) c.subtitle = rec.subtitle;
      // Index the new spelling too, so a third variant can reach this cluster.
      for (const t of tokens) {
        const k = `${rec.kind}|${t}`;
        const arr = index.get(k);
        if (arr) {
          if (!arr.includes(target)) arr.push(target);
        } else index.set(k, [target]);
      }
    }
  }
  return clusters;
}

/** Merge same-day points, keeping the strongest observation of each day. */
function mergeSeries(parts: readonly TimePoint[][]): TimePoint[] {
  const byDay = new Map<string, number>();
  for (const part of parts) {
    for (const p of part) {
      const prev = byDay.get(p.t);
      byDay.set(p.t, prev === undefined ? p.v : Math.max(prev, p.v));
    }
  }
  return [...byDay.entries()]
    .map(([t, v]) => ({ t, v }))
    .sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
}

export interface PulseOptions {
  market: Market;
  /** Max signals returned. */
  limit?: number;
  /** Enrich the top music signals with previews. Off for the collector. */
  enrich?: boolean;
  /** Write today's observations to the snapshot store. */
  persist?: boolean;
}

function healthOf(r: SourceResult): SourceHealth {
  return {
    source: r.source,
    ok: r.ok,
    latencyMs: r.latencyMs,
    records: r.records.length,
    fetchedAt: r.fetchedAt,
    error: r.error,
    cached: r.cached,
    cacheAgeMs: r.cacheAgeMs,
  };
}

/**
 * Build the full picture for one market.
 *
 * Every source is optional. If Apple is down you get a thinner but still honest
 * page, with the gap declared in the health panel rather than papered over.
 */
export async function buildPulse(opts: PulseOptions): Promise<Pulse> {
  const { market, limit = 60, enrich = true, persist = true } = opts;

  /*
   * Per-source time budgets.
   *
   * A dashboard that takes twenty seconds does not get opened twice, and the
   * slowest source is not the most valuable one — Reddit is throttled to a
   * serial trickle by its own rate limiting, while Apple carries the geography
   * the entire product is built on. So each source gets a budget proportional to
   * what it contributes, and anything that overruns yields an empty, clearly
   * labelled result instead of stalling the page. Work that overruns still
   * finishes in the background and warms the cache for the next build.
   */
  const budget = <T,>(p: Promise<T>, ms: number, fb: () => T): Promise<T> => withBudget(p, ms, fb);
  const timedOut = (source: Parameters<typeof failedSource>[0], ms: number): SourceResult =>
    failedSource(source, `exceeded ${ms}ms budget — served without it`, ms);

  const [apple, deezer, trends, wiki, reddit] = await Promise.all([
    budget(fetchAppleMusic(DIFFUSION_MARKETS, 50), 14_000, () => timedOut('apple-music', 14_000)),
    budget(fetchDeezer(market, 100), 8_000, () => timedOut('deezer', 8_000)),
    budget(fetchGoogleTrends(market), 8_000, () => timedOut('google-trends', 8_000)),
    budget(fetchWikipedia(market, 24), 12_000, () => timedOut('wikipedia', 12_000)),
    budget(fetchReddit(market, 25), 6_000, () => timedOut('reddit', 6_000)),
  ]);

  const results: SourceResult[] = [apple, deezer, trends, wiki, reddit];
  const allRecords = results.flatMap((r) => r.records);

  // Record -> owning source, built once. Resolving this by scanning each
  // source's array per record would be quadratic over ~1700 records.
  const sourceOf = new Map<RawRecord, SourceResult>();
  for (const r of results) for (const rec of r.records) sourceOf.set(rec, r);

  // --- persist today's observations so tomorrow has history ------------------
  // Once per market per day. A left-open dashboard rebuilds every five minutes,
  // and appending the same 1,500 rows each time would bloat the store for no
  // added information — the daily grain is what the momentum engine reads.
  const day = today();
  if (persist && allRecords.length > 0 && !(await hasObservations(day, market))) {
    const obs: Observation[] = allRecords.map((r) => ({
      t: day,
      source: sourceOf.get(r)?.source ?? 'apple-music',
      market: r.market,
      entityId: slugId(r.kind, r.title, r.kind === 'sound' ? (r.subtitle ?? '') : ''),
      title: r.title,
      rank: r.rank,
      of: r.of,
      value: r.value,
    }));
    await appendObservations(obs);
    invalidate();
  }

  // --- resolve entities ------------------------------------------------------
  const clusters = resolveEntities(allRecords);

  // --- attach measured history ----------------------------------------------
  const rows = await loadRecent(90);
  // Ranked sources contribute chart weight; absolute sources contribute values.
  // Chart strength is scaled by 100 so it lands in a range where the logistic
  // fit's cumulative arithmetic behaves like it does for pageview counts; the
  // scale is arbitrary but must be consistent, since velocity is a log-slope and
  // therefore invariant to it.
  const rankHistory = indexHistory(rows, (o) =>
    o.rank && o.of ? chartWeight(o.rank, o.of) * 100 : null,
  );
  const valueHistory = indexHistory(rows, (o) => (typeof o.value === 'number' ? o.value : null));

  const marketsScanned = DIFFUSION_MARKETS.length;

  const signals: Signal[] = clusters.map((c) => {
    const id = slugId(c.kind, c.title, c.kind === 'sound' ? (c.subtitle ?? '') : '');

    const sources: SourceContribution[] = c.records.map((r) => {
      const sr = sourceOf.get(r);
      return {
        source: sr?.source ?? 'apple-music',
        nativeId: r.nativeId,
        detail: r.detail,
        observedAt: sr?.fetchedAt ?? new Date().toISOString(),
        url: r.url,
        raw: r.raw,
      };
    });

    const markets = c.records
      .filter((r) => typeof r.rank === 'number' && typeof r.of === 'number')
      .map((r) => ({
        market: r.market,
        rank: r.rank as number,
        of: r.of as number,
        source: sourceOf.get(r)?.source ?? ('apple-music' as const),
      }));

    // History priority: a source that supplies real history (Wikipedia) beats
    // our own snapshots, which start empty on a fresh install.
    const direct = c.records.map((r) => r.series ?? []).filter((s) => s.length > 0);
    const stored = [rankHistory.series.get(id) ?? [], valueHistory.series.get(id) ?? []].filter(
      (s) => s.length > 0,
    );
    const series = direct.length > 0 ? mergeSeries(direct) : mergeSeries(stored);
    const historyBearer = c.records.find((r) => r.series && r.series.length > 0);
    const seriesSource: Signal['seriesSource'] =
      historyBearer !== undefined
        ? (sourceOf.get(historyBearer)?.source ?? null)
        : series.length > 0
          ? 'snapshot-store'
          : null;

    const media = {
      artworkUrl: c.records.find((r) => r.media.artworkUrl)?.media.artworkUrl,
      previewUrl: c.records.find((r) => r.media.previewUrl)?.media.previewUrl,
      actionUrl: c.records.find((r) => r.media.actionUrl)?.media.actionUrl,
    };

    return {
      id,
      kind: c.kind,
      title: c.title,
      subtitle: c.subtitle,
      tags: [...c.tags].slice(0, 8),
      media,
      sources,
      markets,
      series,
      seriesSource,
      score: scoreSignal({
        series,
        markets,
        sources,
        marketsScanned,
        home: market,
        // Sources disagree on release dates for re-releases and remasters; the
        // earliest is the one that reflects when the track actually entered the
        // world, which is what the catalogue test is asking about.
        releaseDate: c.records
          .map((r) => r.releaseDate)
          .filter((d): d is string => typeof d === 'string')
          .sort()[0],
      }),
    };
  });

  signals.sort((a, b) => b.score.cusp - a.score.cusp);

  /*
   * Select per kind rather than taking the global top N.
   *
   * A flat cut is badly biased here, and not for a reason the score can fix:
   * only Wikipedia hands back history, so topics arrive with sixty days of
   * measured trend and a high confidence multiplier while every song starts
   * from a single snapshot. Ranked together, topics sweep the board and a
   * product about sounds shows none — an artefact of which source happens to
   * expose a time series, not of what is actually moving.
   *
   * Kinds are therefore ranked within themselves and merged afterwards. Scores
   * stay globally comparable; only the selection is stratified.
   */
  const QUOTA: Record<SignalKind, number> = { sound: 34, topic: 26, community: 16 };
  const picked: Signal[] = [];
  for (const kind of Object.keys(QUOTA) as SignalKind[]) {
    picked.push(...signals.filter((s) => s.kind === kind).slice(0, Math.min(QUOTA[kind], limit)));
  }
  // Sort the merged set for display, but do NOT truncate it globally: a final
  // slice would undo the stratification, since the highest-scoring kind would
  // simply fill the cut. Each kind keeps its own quota and the UI filters.
  picked.sort((a, b) => b.score.cusp - a.score.cusp);
  const top = picked;

  // --- optional enrichment for the strongest tracks --------------------------
  if (enrich) {
    const needsPreview = top.filter((s) => s.kind === 'sound' && !s.media.previewUrl).slice(0, 20);
    if (needsPreview.length > 0) {
      // Enrichment is a bonus layer, so it gets a short budget and no more.
      // A missing preview costs a play button; a slow page costs the user.
      const found = await withBudget(
        enrichBatch(
          needsPreview.map((s) => ({ title: s.title, artist: s.subtitle })),
          market,
        ),
        5_000,
        () => new Map<string, Awaited<ReturnType<typeof enrichBatch>> extends Map<string, infer V> ? V : never>(),
      );
      for (const s of needsPreview) {
        const e = found.get(`${normalizeTitle(s.title)}|${normalizeTitle(s.subtitle ?? '')}`);
        if (!e) continue;
        s.media.previewUrl = e.previewUrl ?? s.media.previewUrl;
        s.media.artworkUrl = s.media.artworkUrl ?? e.artworkUrl;
        s.media.actionUrl = s.media.actionUrl ?? e.actionUrl;
        if (e.releaseDate) s.tags = [...new Set([...s.tags, `released ${e.releaseDate.slice(0, 4)}`])];
        if (e.genre) s.tags = [...new Set([...s.tags, e.genre])];
      }
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    market,
    signals: top,
    health: results.map(healthOf),
    snapshotDepth: await snapshotDepth(),
  };
}

/** Markets available to the UI. */
export const AVAILABLE_MARKETS = MARKETS;

/*
 * Process-level memo, keyed by market.
 *
 * The HTTP layer already caches source *responses* to disk, so a repeat build is
 * network-free — but it still re-runs entity resolution and scoring over ~1700
 * records, which is the expensive half. Several pages render from the same
 * pulse, so without this a single navigation pays for it repeatedly.
 *
 * In-flight requests are shared rather than duplicated: two pages rendering at
 * once should trigger one build, not two, which also stops a cold start from
 * hitting every upstream source twice.
 */
const PULSE_TTL_MS = 5 * 60 * 1000;
const pulseCache = new Map<string, { at: number; pulse: Pulse }>();
const inFlight = new Map<string, Promise<Pulse>>();

export async function getPulse(market: Market, force = false): Promise<Pulse> {
  const hit = pulseCache.get(market);
  if (!force && hit && Date.now() - hit.at < PULSE_TTL_MS) return hit.pulse;

  const pending = inFlight.get(market);
  if (pending && !force) return pending;

  const task = buildPulse({ market })
    .then((pulse) => {
      pulseCache.set(market, { at: Date.now(), pulse });
      return pulse;
    })
    .finally(() => {
      inFlight.delete(market);
    });

  inFlight.set(market, task);
  return task;
}

/** Age of the cached pulse for a market, in ms, or null if not cached. */
export function pulseAge(market: Market): number | null {
  const hit = pulseCache.get(market);
  return hit ? Date.now() - hit.at : null;
}
