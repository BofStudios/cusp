/**
 * Source: Wikimedia Pageviews API.
 * https://wikimedia.org/api/rest_v1/metrics/pageviews/
 *
 * The most valuable source in the product, for one reason: it is the only free
 * endpoint that hands back *history*. Every other source is a photograph of
 * today; this one returns sixty days of daily counts per article, which means
 * the momentum engine can fit a real curve on day one instead of waiting weeks
 * for our own snapshots to accumulate.
 *
 * It is also a genuinely good proxy for public attention. People look things up
 * on Wikipedia at the moment they become curious — after the song, after the
 * clip, after the name comes up. That is the exact moment a creator wants to
 * catch, and unlike a chart position it is an absolute, comparable number.
 *
 * Two per-project quirks the adapter has to handle:
 *   - the top-list lags by a day or two, so it walks backwards to find data;
 *   - the list is dominated by portal and maintenance pages, which are noise.
 */
import { fetchJson } from '../core/http.ts';
import { market as marketDef } from '../core/markets.ts';
import type { Market, TimePoint } from '../core/types.ts';
import { failed, type RawRecord, type SourceResult } from './types.ts';

const TOP_TTL_MS = 6 * 60 * 60 * 1000;
const SERIES_TTL_MS = 12 * 60 * 60 * 1000;
const SERIES_DAYS = 60;

interface TopResponse {
  items?: { articles?: { article?: string; views?: number; rank?: number }[] }[];
}

interface PerArticleResponse {
  items?: { timestamp?: string; views?: number }[];
}

/**
 * Portal, maintenance and search pages dominate every project's top list and
 * mean nothing as trend signals. Matching is on the normalised article key.
 */
const NOISE = new Set([
  'anasayfa', 'main_page', 'hauptseite', 'portada', 'accueil', 'pagina_principale',
  'hoofdpagina', 'huvudsida', 'strona_główna', 'página_principal', 'メインページ',
  '위키백과:대문', 'trang_chính', 'หน้าหลัก', 'الصفحة_الرئيسية', 'मुखपृष्ठ',
  'special:search', 'özel:arama', 'spezial:suche', 'wikipedia:hakkında',
]);

function isNoise(article: string): boolean {
  const a = article.toLowerCase();
  if (NOISE.has(a)) return true;
  // Namespaced pages (Special:, Portal:, Category:, Wikipedia:) are never trends.
  if (/^[a-zçğıöşü_]+:/i.test(a) && !a.startsWith('list_of')) return true;
  return false;
}

const pad = (n: number): string => String(n).padStart(2, '0');

function dayParts(offsetDays: number): { y: string; m: string; d: string; iso: string } {
  const d = new Date(Date.now() - offsetDays * 86_400_000);
  return {
    y: String(d.getUTCFullYear()),
    m: pad(d.getUTCMonth() + 1),
    d: pad(d.getUTCDate()),
    iso: d.toISOString().slice(0, 10),
  };
}

/** Wikimedia timestamps are YYYYMMDDHH; we only want the day. */
const isoFromStamp = (s: string): string => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;

async function fetchSeries(project: string, article: string): Promise<TimePoint[]> {
  const end = dayParts(1);
  const start = dayParts(SERIES_DAYS);
  const enc = encodeURIComponent(article);
  const url =
    `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/${project}.wikipedia/all-access/user/${enc}/daily/` +
    `${start.y}${start.m}${start.d}/${end.y}${end.m}${end.d}`;
  const { value } = await fetchJson<PerArticleResponse>({
    key: `wiki-series-${project}-${article}`.slice(0, 100),
    url,
    ttlMs: SERIES_TTL_MS,
    timeoutMs: 10_000,
    retries: 1,
  });
  return (value.items ?? [])
    .filter((i) => i.timestamp && typeof i.views === 'number')
    .map((i) => ({ t: isoFromStamp(i.timestamp as string), v: i.views as number }));
}

export async function fetchWikipedia(code: Market, topN = 24): Promise<SourceResult> {
  const started = Date.now();
  const def = marketDef(code);
  if (!def.wiki) {
    return failed('wikipedia', new Error(`no Wikipedia project mapped for ${def.name}`), Date.now() - started);
  }
  const project = def.wiki;

  try {
    // The top list lags. Walk back until a day has data rather than guessing.
    let top: TopResponse | null = null;
    let cachedTop = false;
    let ageTop = 0;
    let usedDay = '';
    for (const offset of [1, 2, 3]) {
      const { y, m, d, iso } = dayParts(offset);
      try {
        const res = await fetchJson<TopResponse>({
          key: `wiki-top-${project}-${y}${m}${d}`,
          url: `https://wikimedia.org/api/rest_v1/metrics/pageviews/top/${project}.wikipedia/all-access/${y}/${m}/${d}`,
          ttlMs: TOP_TTL_MS,
          timeoutMs: 10_000,
          retries: 1,
        });
        if (res.value.items?.[0]?.articles?.length) {
          top = res.value;
          cachedTop = res.cached;
          ageTop = res.ageMs;
          usedDay = iso;
          break;
        }
      } catch {
        // try the next day back
      }
    }
    if (!top) {
      return failed('wikipedia', new Error('no pageview data for the last 3 days'), Date.now() - started);
    }

    const articles = (top.items?.[0]?.articles ?? [])
      .filter((a) => a.article && !isNoise(a.article))
      .slice(0, topN);

    // Pull history in parallel. A missing series is survivable — the record still
    // carries today's views — so failures degrade to "no history" rather than
    // dropping the record.
    const seriesResults = await Promise.allSettled(
      articles.map((a) => fetchSeries(project, a.article as string)),
    );

    const records: RawRecord[] = articles.map((a, i) => {
      const article = a.article as string;
      const label = article.replace(/_/g, ' ');
      const s = seriesResults[i];
      const series = s.status === 'fulfilled' && s.value.length >= 5 ? s.value : undefined;
      return {
        kind: 'topic',
        title: label,
        subtitle: series ? `${series.length} days of measured pageviews` : undefined,
        tags: ['wikipedia', def.lang],
        media: {
          actionUrl: `https://${project}.wikipedia.org/wiki/${encodeURIComponent(article)}`,
        },
        market: code,
        rank: a.rank ?? i + 1,
        of: articles.length,
        value: a.views,
        nativeId: `${project}:${article}`,
        detail: `${(a.views ?? 0).toLocaleString('en-US')} pageviews on ${usedDay} (${project}.wikipedia)`,
        url: `https://${project}.wikipedia.org/wiki/${encodeURIComponent(article)}`,
        series,
        raw: {
          project: `${project}.wikipedia`,
          article,
          views: a.views ?? null,
          day: usedDay,
          historyDays: series?.length ?? 0,
        },
      };
    });

    return {
      source: 'wikipedia',
      records,
      ok: records.length > 0,
      latencyMs: Date.now() - started,
      cached: cachedTop,
      cacheAgeMs: ageTop,
      fetchedAt: new Date().toISOString(),
    };
  } catch (err) {
    return failed('wikipedia', err, Date.now() - started);
  }
}
