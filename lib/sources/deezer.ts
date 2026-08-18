/**
 * Source: Deezer public chart API.
 * https://api.deezer.com/chart/0/tracks
 *
 * Deezer earns its place by being *independent* of Apple: a different catalogue,
 * a different audience skew, a different ranking algorithm. When both charts
 * move the same track the same way, that agreement is evidence; when only one
 * does, it is probably a platform artefact. Confirmation is only meaningful
 * between sources that could plausibly disagree.
 *
 * It also exposes a raw popularity integer per track, which gives the pipeline
 * one absolute measure to sit alongside all the ordinal ranks.
 */
import { fetchJson } from '../core/http.ts';
import type { Market } from '../core/types.ts';
import { failed, type RawRecord, type SourceResult } from './types.ts';

const TTL_MS = 90 * 60 * 1000; // 90m

interface DeezerTrack {
  id?: number;
  title?: string;
  title_short?: string;
  link?: string;
  duration?: number;
  rank?: number;
  preview?: string;
  explicit_lyrics?: boolean;
  position?: number;
  artist?: { name?: string; picture_medium?: string };
  album?: { title?: string; cover_medium?: string; cover_big?: string };
}

interface DeezerChart {
  data?: DeezerTrack[];
  error?: { message?: string; type?: string };
}

/**
 * The public Deezer chart is global, not per-storefront, so every record is
 * tagged with the reserved market code `ww` rather than the caller's market.
 *
 * This matters more than it looks. Tagging a worldwide chart as a local one
 * would inflate reach, invent a home-market presence that does not exist, and
 * corrupt the diffusion gradient — the geographic read would quietly count the
 * same global chart as evidence about Türkiye specifically. Downstream code
 * excludes `ww` from all per-market geography for exactly that reason.
 */
export const DEEZER_MARKET = 'ww';

export async function fetchDeezer(_tagMarket: Market, limit = 100): Promise<SourceResult> {
  const started = Date.now();
  try {
    const { value, cached, ageMs } = await fetchJson<DeezerChart>({
      key: `deezer-chart-${limit}`,
      url: `https://api.deezer.com/chart/0/tracks?limit=${limit}`,
      ttlMs: TTL_MS,
      timeoutMs: 10_000,
    });

    if (value.error) {
      return failed('deezer', new Error(value.error.message ?? 'deezer error'), Date.now() - started);
    }
    const tracks = value.data ?? [];
    const records: RawRecord[] = tracks.map((t, i) => ({
      kind: 'sound' as const,
      title: t.title_short ?? t.title ?? 'Unknown',
      subtitle: t.artist?.name,
      tags: t.explicit_lyrics ? ['explicit'] : [],
      media: {
        artworkUrl: t.album?.cover_big ?? t.album?.cover_medium,
        previewUrl: t.preview,
        actionUrl: t.link,
      },
      market: DEEZER_MARKET,
      rank: t.position ?? i + 1,
      of: tracks.length,
      // Deezer's popularity integer: an absolute measure, unlike a bare rank.
      value: t.rank,
      nativeId: String(t.id ?? i),
      detail: `#${t.position ?? i + 1} of ${tracks.length} on the Deezer global chart`,
      url: t.link,
      raw: {
        scope: 'global',
        deezerRank: t.rank ?? null,
        durationSec: t.duration ?? null,
        album: t.album?.title ?? null,
      },
    }));

    return {
      source: 'deezer',
      records,
      ok: records.length > 0,
      error: records.length === 0 ? 'chart returned no tracks' : undefined,
      latencyMs: Date.now() - started,
      cached,
      cacheAgeMs: ageMs,
      fetchedAt: new Date().toISOString(),
    };
  } catch (err) {
    return failed('deezer', err, Date.now() - started);
  }
}
