/**
 * Source: Reddit public Atom feeds.
 * https://www.reddit.com/r/{sub}/hot/.rss
 *
 * Reddit is the format laboratory. Charts and search tell you *what* has
 * attention; Reddit shows the shape attention is taking — the joke structure,
 * the edit style, the argument people are having about it. That is the part a
 * creator has to reproduce, and it exists nowhere in a chart position.
 *
 * Note: the JSON API (`/r/x.json`) is bot-blocked from most clients and returns
 * an HTML challenge page. The Atom feeds are not, so this adapter uses those and
 * parses them — a deliberate choice, not an oversight. Nothing here attempts to
 * defeat the block on the JSON endpoint; we use the door that is open.
 */
import { fetchText } from '../core/http.ts';
import { blocks, tagAttr, tagValue, textOf } from '../core/xml.ts';
import type { Market } from '../core/types.ts';
import { failed, type RawRecord, type SourceResult } from './types.ts';

// Long TTL by necessity as much as design: anonymous Reddit feed reads are
// rate-limited aggressively, so the budget is a handful of requests per hour.
const TTL_MS = 3 * 60 * 60 * 1000;

/**
 * Four communities, chosen for *format* signal rather than raw size: each is a
 * place where a way of making something gets iterated in public. Kept short
 * deliberately — every extra feed is another serial request against a tight
 * rate limit, and the marginal one adds little the others do not.
 */
const FEEDS: readonly { sub: string; label: string; tag: string }[] = [
  { sub: 'popular', label: 'front page', tag: 'mainstream' },
  { sub: 'OutOfTheLoop', label: 'explaining the moment', tag: 'context' },
  { sub: 'TikTokCringe', label: 'short-form video', tag: 'short-form' },
  { sub: 'InternetIsBeautiful', label: 'net culture', tag: 'net-culture' },
];

/** Atom entries carry the score nowhere, so engagement is proxied by rank. */
async function fetchFeed(sub: string, label: string, tag: string, code: Market, limit: number): Promise<RawRecord[]> {
  const { value } = await fetchText({
    key: `reddit-${sub}-${limit}`,
    url: `https://www.reddit.com/r/${sub}/hot/.rss?limit=${limit}`,
    ttlMs: TTL_MS,
    timeoutMs: 12_000,
    retries: 1,
    // Reddit rejects unfamiliar agents on some paths; a browser-shaped UA on the
    // public RSS endpoint is what a feed reader would send.
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; CuspFeedReader/0.1)' },
  });

  const entries = blocks(value, 'entry');
  const out: RawRecord[] = [];
  entries.forEach((e, i) => {
    const title = tagValue(e, 'title');
    if (!title) return;
    const link = tagAttr(e, 'link', 'href');
    const author = tagValue(e, 'name');
    const content = tagValue(e, 'content');
    const updated = tagValue(e, 'updated');
    const thumb = tagAttr(e, 'media:thumbnail', 'url');

    out.push({
      kind: 'community',
      title,
      subtitle: `r/${sub}`,
      tags: [tag, label],
      media: { artworkUrl: thumb, actionUrl: link },
      market: code,
      rank: i + 1,
      of: entries.length,
      nativeId: link ?? `${sub}-${i}`,
      detail: `#${i + 1} in r/${sub} (${label})`,
      url: link,
      raw: {
        subreddit: sub,
        author: author ?? null,
        updated: updated ?? null,
        excerpt: content ? textOf(content).slice(0, 240) : null,
      },
    });
  });
  return out;
}

/**
 * Reddit rate-limits hard on anonymous feed reads: firing all six requests at
 * once reliably returns 429 for five of them. So these are fetched *serially*
 * with a gap between them.
 *
 * The long cache TTL is what makes that acceptable — a cold run costs a few
 * seconds once, and every subsequent one is free. Parallelising to save those
 * seconds would just re-earn the block.
 */
export async function fetchReddit(code: Market, limitPerFeed = 25): Promise<SourceResult> {
  const started = Date.now();
  try {
    const records: RawRecord[] = [];
    let failures = 0;
    for (let i = 0; i < FEEDS.length; i++) {
      const f = FEEDS[i];
      if (i > 0) await new Promise((r) => setTimeout(r, 1100));
      try {
        records.push(...(await fetchFeed(f.sub, f.label, f.tag, code, limitPerFeed)));
      } catch {
        failures++;
      }
    }
    if (records.length === 0) {
      return failed('reddit', new Error(`all ${FEEDS.length} feeds failed`), Date.now() - started);
    }
    return {
      source: 'reddit',
      records,
      ok: true,
      error: failures > 0 ? `${failures}/${FEEDS.length} feeds unavailable` : undefined,
      latencyMs: Date.now() - started,
      cached: false,
      fetchedAt: new Date().toISOString(),
    };
  } catch (err) {
    return failed('reddit', err, Date.now() - started);
  }
}
