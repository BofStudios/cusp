/**
 * Source: iTunes Search API — used as an *enricher*, not a chart.
 * https://itunes.apple.com/search
 *
 * Apple's RSS charts give ranks but no audio. This fills that gap: a 30-second
 * preview stream and a release date per track. The preview is what turns the
 * sounds page from a list of names into something a creator can actually judge
 * in two seconds, which is the difference between a report and a tool.
 *
 * The release date matters more than it looks. A track three years old that is
 * climbing again is a *revival* — a completely different creative brief from a
 * new release climbing for the first time, and the only way to tell them apart.
 *
 * Rate discipline: this endpoint is documented at roughly 20 calls/minute, so
 * enrichment is capped, sequential-ish in small batches, cached for a week
 * (release dates do not change), and always optional — a failure here costs a
 * preview button, never a signal.
 */
import { fetchJson } from '../core/http.ts';
import { market as marketDef } from '../core/markets.ts';
import { normalizeTitle, sameTrack } from '../core/identity.ts';
import type { Market } from '../core/types.ts';

const TTL_MS = 7 * 24 * 60 * 60 * 1000; // a week

interface ITunesResult {
  trackName?: string;
  artistName?: string;
  previewUrl?: string;
  artworkUrl100?: string;
  releaseDate?: string;
  trackViewUrl?: string;
  primaryGenreName?: string;
  collectionName?: string;
}

interface ITunesResponse {
  resultCount?: number;
  results?: ITunesResult[];
}

export interface Enrichment {
  previewUrl?: string;
  artworkUrl?: string;
  releaseDate?: string;
  genre?: string;
  actionUrl?: string;
}

/**
 * Look up one track. Returns null rather than throwing: enrichment is a bonus
 * layer and must never be able to fail a page render.
 */
export async function enrichTrack(
  title: string,
  artist: string | undefined,
  code: Market,
): Promise<Enrichment | null> {
  const def = marketDef(code);
  const term = [title, artist].filter(Boolean).join(' ').slice(0, 120);
  if (term.length < 2) return null;

  try {
    const { value } = await fetchJson<ITunesResponse>({
      key: `itunes-${def.apple}-${normalizeTitle(term).replace(/\s+/g, '-')}`.slice(0, 100),
      url:
        `https://itunes.apple.com/search?term=${encodeURIComponent(term)}` +
        `&entity=song&limit=5&country=${def.apple}`,
      ttlMs: TTL_MS,
      timeoutMs: 8_000,
      retries: 1,
    });

    const results = value.results ?? [];
    if (results.length === 0) return null;

    // Verify the match instead of trusting the first row. Search endpoints are
    // happy to return a cover version or an unrelated track with a similar name,
    // and attaching the wrong preview to a signal is worse than attaching none.
    const nTitle = normalizeTitle(title);
    const hit =
      results.find((r) =>
        sameTrack(nTitle, artist, normalizeTitle(r.trackName ?? ''), r.artistName),
      ) ?? null;
    if (!hit) return null;

    return {
      previewUrl: hit.previewUrl,
      artworkUrl: hit.artworkUrl100?.replace(/\/\d+x\d+bb\.(jpg|png)$/, '/300x300bb.$1'),
      releaseDate: hit.releaseDate?.slice(0, 10),
      genre: hit.primaryGenreName,
      actionUrl: hit.trackViewUrl,
    };
  } catch {
    return null;
  }
}

/**
 * Enrich a batch with bounded concurrency.
 * Small pool on purpose — the goal is to stay a good citizen on a free endpoint,
 * not to saturate it.
 */
export async function enrichBatch(
  tracks: readonly { title: string; artist?: string }[],
  code: Market,
  max = 24,
  concurrency = 4,
): Promise<Map<string, Enrichment>> {
  const out = new Map<string, Enrichment>();
  const queue = tracks.slice(0, max);
  let cursor = 0;

  const worker = async (): Promise<void> => {
    for (;;) {
      const i = cursor++;
      if (i >= queue.length) return;
      const t = queue[i];
      const e = await enrichTrack(t.title, t.artist, code);
      if (e) out.set(`${normalizeTitle(t.title)}|${normalizeTitle(t.artist ?? '')}`, e);
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  return out;
}
