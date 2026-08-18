#!/usr/bin/env node
/**
 * Daily collector. Run against a running Cusp instance:
 *
 *   npm run collect                       # localhost:4311
 *   CUSP_URL=https://your-host npm run collect
 *
 * Schedule this once a day. Every run adds one measured point per signal, and
 * the engine switches signals from inferred to measured direction on its own as
 * the history deepens. Running it more often than daily adds nothing — the
 * underlying charts do not refresh faster than that.
 */
const base = process.env.CUSP_URL ?? 'http://localhost:4311';
const started = Date.now();

console.log(`Collecting into ${base} ...`);

try {
  const res = await fetch(`${base}/api/collect`, { method: 'POST' });
  if (!res.ok) {
    console.error(`FAILED: HTTP ${res.status}`);
    process.exit(1);
  }
  const out = await res.json();
  console.log(`\nDone in ${(out.durationMs / 1000).toFixed(1)}s`);
  console.log(`Store now holds ${out.store.observations.toLocaleString()} observations`);
  console.log(`  across ${out.store.days} day(s) and ${out.store.entities.toLocaleString()} entities`);
  console.log(`  oldest record: ${out.store.oldest ?? 'none'}`);
  const failed = out.markets.filter((m) => m.error);
  if (failed.length > 0) {
    console.log(`\n${failed.length} market(s) failed:`);
    for (const f of failed) console.log(`  ${f.market}: ${f.error}`);
  }
} catch (err) {
  console.error(`FAILED: ${err.message}`);
  console.error(`Is Cusp running at ${base}?`);
  process.exit(1);
}

console.log(`\nTotal ${(Date.now() - started) / 1000}s`);
