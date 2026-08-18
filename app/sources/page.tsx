import { getPulse } from '../../lib/core/pipeline.ts';
import { DEFAULT_MARKET, isMarket, market as marketDef } from '../../lib/core/markets.ts';
import { storeStats } from '../../lib/core/store.ts';
import type { SourceHealth } from '../../lib/core/types.ts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Sources — Cusp' };

const DESCRIPTIONS: Record<string, { what: string; why: string; limit: string }> = {
  'apple-music': {
    what: 'Most Played songs, per storefront, across 27 markets.',
    why: 'The only free source that publishes per-market charts, which is what makes the diffusion map possible at all.',
    limit: 'Ranks only — no absolute play counts, and no history. Refreshes about daily.',
  },
  deezer: {
    what: 'Global top tracks with a raw popularity integer.',
    why: 'Independent of Apple: different catalogue, different audience, different ranking. Agreement between them is evidence; agreement with itself would not be.',
    limit: 'The public endpoint is worldwide only, so it is tagged ww and excluded from all per-market geography.',
  },
  'google-trends': {
    what: 'Daily trending searches per country, with the news stories behind each term.',
    why: 'The demand side. Charts show what people consume; search shows what they are looking for and have not found — which is the more actionable half for a creator.',
    limit: 'Traffic figures are floors ("200+"), not counts, and are treated as such. Roughly 10-20 terms per country per day.',
  },
  wikipedia: {
    what: 'Top articles plus 60 days of daily pageviews per article.',
    why: 'The only source that returns real history, so the momentum engine can fit a curve on day one instead of waiting weeks for our own snapshots.',
    limit: 'The top list lags a day or two and is dominated by portal pages, which are filtered out. Language-project scoped, not strictly country scoped.',
  },
  reddit: {
    what: 'Public Atom feeds from four communities where formats get iterated.',
    why: 'Charts tell you what has attention; this shows the shape attention is taking — the structure a creator actually has to reproduce.',
    limit: 'Rate-limited hard for anonymous readers, so feeds are fetched serially and this is the first source dropped under a time budget.',
  },
};

export default async function SourcesPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string }>;
}) {
  const sp = await searchParams;
  const code = sp.m && isMarket(sp.m) ? sp.m : DEFAULT_MARKET;
  const def = marketDef(code);
  const pulse = await getPulse(code);
  const stats = await storeStats();

  return (
    <div className="pt-8">
      <h1 className="text-[26px] font-semibold tracking-tight" style={{ color: 'var(--ink)' }}>
        Sources
      </h1>
      <p className="mt-2 max-w-[78ch] text-[13.5px] leading-relaxed" style={{ color: 'var(--ink-2)' }}>
        Five public endpoints, no keys, no scraping, nothing behind a login. This page exists so a
        thin result can always be traced to a source being down rather than to the world being
        quiet — the two look identical on a dashboard that hides its plumbing.
      </p>

      <section className="panel mt-7">
        <div className="p-5 pb-2">
          <h2 className="text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>
            Live status — {def.name}
          </h2>
        </div>
        {pulse.health.map((h) => (
          <SourceCard key={h.source} health={h} />
        ))}
      </section>

      <section className="panel mt-6 p-5">
        <h2 className="text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>
          Snapshot store
        </h2>
        <p className="mt-1 mb-4 max-w-[80ch] text-[12.5px]" style={{ color: 'var(--ink-2)' }}>
          Public charts are photographs, not films. Momentum is a property of the film, so Cusp
          records what it sees on every run and builds the history itself. Append-only JSONL, one
          file per month — greppable and diffable by hand, because a product whose pitch is that its
          numbers are checkable should keep them in a form a human can actually check.
        </p>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Figure label="Observations" value={stats.observations.toLocaleString('en-US')} />
          <Figure label="Days recorded" value={String(stats.days)} />
          <Figure label="Distinct entities" value={stats.entities.toLocaleString('en-US')} />
          <Figure label="Oldest record" value={stats.oldest ?? 'none yet'} />
        </div>
        {stats.days < 8 && (
          <p
            className="mt-4 rounded-md px-3 py-2 text-[12px]"
            style={{ background: 'var(--surface-2)', color: 'var(--ink-2)' }}
          >
            With {stats.days} day{stats.days === 1 ? '' : 's'} recorded, most chart signals still
            have inferred rather than measured direction. Run{' '}
            <code className="mono" style={{ color: 'var(--ink)' }}>
              npm run collect
            </code>{' '}
            on a daily schedule — the engine switches each signal over to measured evidence
            automatically once it has enough points.
          </p>
        )}
      </section>

      <section className="panel mt-6 p-5">
        <h2 className="text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>
          What each source contributes
        </h2>
        <div className="mt-4 flex flex-col">
          {Object.entries(DESCRIPTIONS).map(([id, d]) => (
            <div key={id} className="py-3.5" style={{ borderTop: '1px solid var(--line)' }}>
              <div className="mono text-[12.5px] font-semibold" style={{ color: 'var(--ink)' }}>
                {id}
              </div>
              <div className="mt-1.5 grid gap-3 md:grid-cols-3">
                <p className="text-[12.5px]" style={{ color: 'var(--ink-2)' }}>
                  <span className="eyebrow block mb-0.5">What</span>
                  {d.what}
                </p>
                <p className="text-[12.5px]" style={{ color: 'var(--ink-2)' }}>
                  <span className="eyebrow block mb-0.5">Why it is here</span>
                  {d.why}
                </p>
                <p className="text-[12.5px]" style={{ color: 'var(--ink-3)' }}>
                  <span className="eyebrow block mb-0.5">Limits</span>
                  {d.limit}
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function SourceCard({ health }: { health: SourceHealth }) {
  const ok = health.ok;
  const color = ok ? 'var(--good)' : 'var(--bad)';
  return (
    <div
      className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3"
      style={{ borderTop: '1px solid var(--line)' }}
    >
      <span className="flex items-center gap-2" style={{ minWidth: 150 }}>
        <span
          aria-hidden
          style={{ width: 7, height: 7, borderRadius: 99, background: color, flexShrink: 0 }}
        />
        <span className="mono text-[12.5px] font-semibold" style={{ color: 'var(--ink)' }}>
          {health.source}
        </span>
      </span>
      <span className="tnum text-[12px]" style={{ color: 'var(--ink-2)', minWidth: 96 }}>
        {health.records.toLocaleString('en-US')} records
      </span>
      <span className="tnum text-[12px]" style={{ color: 'var(--ink-3)', minWidth: 74 }}>
        {health.latencyMs.toLocaleString('en-US')} ms
      </span>
      <span className="text-[12px]" style={{ color: 'var(--ink-3)', minWidth: 96 }}>
        {health.cached ? `cached ${Math.round((health.cacheAgeMs ?? 0) / 1000)}s ago` : 'fresh fetch'}
      </span>
      {health.error && (
        <span className="text-[12px]" style={{ color: ok ? 'var(--warn)' : 'var(--bad)' }}>
          {health.error}
        </span>
      )}
      <span className="mono ml-auto text-[11px]" style={{ color: 'var(--ink-3)' }}>
        {health.fetchedAt.slice(11, 19)}Z
      </span>
    </div>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="eyebrow">{label}</div>
      <div className="tnum mt-0.5 text-[19px] font-semibold" style={{ color: 'var(--ink)' }}>
        {value}
      </div>
    </div>
  );
}
