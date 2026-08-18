/**
 * Source: Apple Music "Most Played" RSS feeds.
 * https://rss.marketingtools.apple.com/api/v2/{storefront}/music/most-played/{n}/songs.json
 *
 * Free, keyless, and — the reason it anchors this product — available per
 * storefront. Polling many countries at once turns a flat chart into a
 * *diffusion map*: the same track sitting at #3 in Korea, #40 in Sweden and
 * absent in Türkiye is a track with somewhere left to go, and no single-market
 * chart can tell you that.
 *
 * Cost of that: one request per market. Hence the shared cache and a TTL that
 * respects a free endpoint — these charts refresh daily, so polling harder
 * would buy nothing but load on someone else's servers.
 */
import { fetchJson } from '../core/http.ts';
import { MARKETS, market as marketDef } from '../core/markets.ts';
import type { Market } from '../core/types.ts';
import { failed, type RawRecord, type SourceResult } from './types.ts';

const TTL_MS = 3 * 60 * 60 * 1000; // 3h — the underlying chart is daily

interface AppleFeed {
  feed?: {
    title?: string;
    country?: string;
    updated?: string;
    results?: {
      id?: string;
      name?: string;
      artistName?: string;
      artworkUrl100?: string;
      url?: string;
      releaseDate?: string;
      genres?: { name?: string }[];
    }[];
  };
}

/** Artwork comes back at 100px; ask the CDN for something usable. */
function upscaleArtwork(url: string | undefined, px = 300): string | undefined {
  return url?.replace(/\/\d+x\d+bb\.(jpg|png)$/, `/${px}x${px}bb.$1`);
}

/**
 * Every storefront tags every track with its own word for "Music", so scanning
 * 27 of them yields Musik, Muziek, Música, 음악, موسيقى and so on. They carry no
 * information — every track has one — but they survive into genre lists and
 * derived hashtags, where `#muziek` next to a real genre looks like a mistake
 * because it is one.
 *
 * Matched case- and accent-insensitively so `Música` and `Musica` both go.
 */
const GENERIC_GENRE = new Set([
  'music', 'musik', 'muzik', 'musique', 'musica', 'muziek', 'musikk', 'muzyka',
  'muzica', 'zene', 'hudba', 'muusika', 'muzika', 'musiikki', 'tonlist',
  '音楽', '음악', '音乐', '音樂', 'เพลง', 'موسيقى', 'संगीत', 'संगीत',
  'am nhac', 'nhac', 'musik/lyd',
]);

function isGenericGenre(name: string): boolean {
  const folded = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim();
  return folded.length === 0 || GENERIC_GENRE.has(folded);
}

async function fetchOneMarket(code: Market, limit: number): Promise<RawRecord[]> {
  const def = marketDef(code);
  const url = `https://rss.marketingtools.apple.com/api/v2/${def.apple}/music/most-played/${limit}/songs.json`;
  const { value } = await fetchJson<AppleFeed>({
    key: `apple-${def.apple}-${limit}`,
    url,
    ttlMs: TTL_MS,
    timeoutMs: 10_000,
  });

  const results = value.feed?.results ?? [];
  return results.map((r, i) => {
    const genres = (r.genres ?? []).map((g) => g.name ?? '').filter((g) => !isGenericGenre(g));
    return {
      kind: 'sound' as const,
      title: r.name ?? 'Unknown',
      subtitle: r.artistName,
      tags: genres,
      media: {
        artworkUrl: upscaleArtwork(r.artworkUrl100),
        actionUrl: r.url,
      },
      market: code,
      rank: i + 1,
      of: results.length,
      nativeId: r.id ?? `${def.apple}-${i + 1}`,
      detail: `#${i + 1} of ${results.length} on Apple Music Most Played (${def.name})`,
      url: r.url,
      releaseDate: r.releaseDate?.slice(0, 10),
      raw: {
        storefront: def.apple,
        rank: i + 1,
        releaseDate: r.releaseDate ?? null,
        genre: genres[0] ?? null,
        feedUpdated: value.feed?.updated ?? null,
      },
    };
  });
}

/**
 * Fetch song charts across markets.
 *
 * Failures are per-market and non-fatal: if Vietnam times out we still want the
 * other twenty-six. The result is only `ok: false` when *every* market failed,
 * because that is the difference between a degraded map and a dead source.
 */
export async function fetchAppleMusic(
  markets: readonly Market[] = MARKETS.map((m) => m.code),
  limit = 50,
): Promise<SourceResult> {
  const started = Date.now();
  try {
    const settled = await Promise.allSettled(markets.map((m) => fetchOneMarket(m, limit)));
    const records: RawRecord[] = [];
    let failures = 0;
    for (const s of settled) {
      if (s.status === 'fulfilled') records.push(...s.value);
      else failures++;
    }
    if (records.length === 0) {
      return failed('apple-music', new Error(`all ${markets.length} storefronts failed`), Date.now() - started);
    }
    return {
      source: 'apple-music',
      records,
      ok: true,
      error: failures > 0 ? `${failures}/${markets.length} storefronts unavailable` : undefined,
      latencyMs: Date.now() - started,
      cached: false,
      fetchedAt: new Date().toISOString(),
    };
  } catch (err) {
    return failed('apple-music', err, Date.now() - started);
  }
}
