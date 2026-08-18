/**
 * Source: Google Trends daily trending searches (RSS).
 * https://trends.google.com/trending/rss?geo=XX
 *
 * This is the demand side of the product. Charts tell you what people are
 * *consuming*; search tells you what they are *looking for* and have not found
 * yet — which, for a creator deciding what to make, is the more actionable half.
 * A spike in searches with thin supply is the clearest brief there is.
 *
 * The feed also carries the news stories driving each term, which is how the
 * app can explain *why* something is trending instead of only that it is.
 */
import { fetchText } from '../core/http.ts';
import { market as marketDef } from '../core/markets.ts';
import { blocks, tagValue, tagValues } from '../core/xml.ts';
import type { Market } from '../core/types.ts';
import { failed, type RawRecord, type SourceResult } from './types.ts';

const TTL_MS = 45 * 60 * 1000; // 45m — the feed refreshes through the day

/**
 * Google reports approximate traffic as "200+", "1000+", "2M+".
 * These are floors, not counts, and are treated as such everywhere downstream.
 */
export function parseApproxTraffic(s: string | undefined): number | null {
  if (!s) return null;
  const m = /([\d.,]+)\s*([KMB])?\s*\+?/i.exec(s.trim());
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  if (!Number.isFinite(n)) return null;
  const mult = m[2] ? { k: 1e3, m: 1e6, b: 1e9 }[m[2].toLowerCase()] ?? 1 : 1;
  return n * mult;
}

export async function fetchGoogleTrends(code: Market): Promise<SourceResult> {
  const started = Date.now();
  const def = marketDef(code);
  if (!def.trends) {
    return failed('google-trends', new Error(`no Trends feed for ${def.name}`), Date.now() - started);
  }
  try {
    const { value, cached, ageMs } = await fetchText({
      key: `gtrends-${def.trends}`,
      url: `https://trends.google.com/trending/rss?geo=${def.trends}`,
      ttlMs: TTL_MS,
      timeoutMs: 12_000,
    });

    const items = blocks(value, 'item');
    const records: RawRecord[] = [];
    items.forEach((item, i) => {
      const title = tagValue(item, 'title');
      if (!title) return;
      const traffic = parseApproxTraffic(tagValue(item, 'ht:approx_traffic'));
      const newsTitles = tagValues(item, 'ht:news_item_title');
      const newsSources = tagValues(item, 'ht:news_item_source');
      const newsUrls = tagValues(item, 'ht:news_item_url');
      const picture = tagValue(item, 'ht:picture');

      records.push({
        kind: 'topic',
        title,
        // The lead story is the "why". Without it a trending term is a riddle.
        subtitle: newsTitles[0],
        tags: newsSources.slice(0, 3),
        media: {
          artworkUrl: picture,
          actionUrl: newsUrls[0],
        },
        market: code,
        rank: i + 1,
        of: items.length,
        value: traffic ?? undefined,
        nativeId: `${def.trends}:${title}`,
        detail: traffic
          ? `#${i + 1} trending search in ${def.name}, ${traffic.toLocaleString('en-US')}+ searches`
          : `#${i + 1} trending search in ${def.name}`,
        url: newsUrls[0] ?? `https://trends.google.com/trends/explore?geo=${def.trends}&q=${encodeURIComponent(title)}`,
        raw: {
          approxTraffic: traffic,
          leadStory: newsTitles[0] ?? null,
          leadSource: newsSources[0] ?? null,
          storyCount: newsTitles.length,
          pubDate: tagValue(item, 'pubDate') ?? null,
        },
      });
    });

    return {
      source: 'google-trends',
      records,
      ok: records.length > 0,
      error: records.length === 0 ? 'feed parsed but contained no items' : undefined,
      latencyMs: Date.now() - started,
      cached,
      cacheAgeMs: ageMs,
      fetchedAt: new Date().toISOString(),
    };
  } catch (err) {
    return failed('google-trends', err, Date.now() - started);
  }
}
