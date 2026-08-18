/**
 * End-to-end probe against the live sources. Run:  node scripts/pulse.probe.ts [market]
 *
 * Not a unit test — it hits the real internet and prints what came back, so a
 * schema change upstream shows up as a visible diff rather than an empty page.
 */
import { buildPulse } from '../lib/core/pipeline.ts';
import { STAGE_LABEL } from '../lib/core/scoring.ts';

const market = process.argv[2] ?? 'tr';
const t0 = Date.now();

const pulse = await buildPulse({ market, limit: 20, enrich: true, persist: true });

console.log(`\n=== SOURCE HEALTH (${Date.now() - t0}ms total) ===`);
for (const h of pulse.health) {
  const flag = h.ok ? 'OK  ' : 'FAIL';
  const cache = h.cached ? ` cached ${Math.round((h.cacheAgeMs ?? 0) / 1000)}s` : '';
  console.log(
    `  ${flag} ${h.source.padEnd(15)} ${String(h.records).padStart(5)} records  ${String(h.latencyMs).padStart(6)}ms${cache}${h.error ? `  [${h.error}]` : ''}`,
  );
}

console.log(`\n=== SNAPSHOT DEPTH: ${pulse.snapshotDepth} day(s) of own history ===`);

const byKind = new Map<string, number>();
for (const s of pulse.signals) byKind.set(s.kind, (byKind.get(s.kind) ?? 0) + 1);
console.log(`=== TOP ${pulse.signals.length} SIGNALS (${[...byKind].map(([k, v]) => `${k}:${v}`).join(' ')}) ===\n`);

for (const s of pulse.signals.slice(0, 14)) {
  const sat = s.score.saturation === null ? 'n/a' : `${(s.score.saturation * 100).toFixed(0)}%`;
  const win = s.score.windowDays === null ? 'n/a' : `${s.score.windowDays}d`;
  console.log(
    `${String(s.score.cusp).padStart(5)}  ${STAGE_LABEL[s.score.stage].padEnd(10)} ${s.kind.padEnd(9)} ${s.title.slice(0, 38).padEnd(38)} ${(s.subtitle ?? '').slice(0, 22).padEnd(22)}`,
  );
  console.log(
    `       vel=${(s.score.velocity * 100).toFixed(1)}%/d acc=${(s.score.acceleration * 100).toFixed(1)} reach=${(s.score.reach * 100).toFixed(0)}% sat=${sat} window=${win} conf=${s.score.confirmation}src/${(s.score.confidence * 100).toFixed(0)}% hist=${s.series.length}d(${s.seriesSource ?? 'none'}) mkts=${new Set(s.markets.map((m) => m.market)).size}`,
  );
}

const withHistory = pulse.signals.filter((s) => s.series.length >= 8).length;
const withPreview = pulse.signals.filter((s) => s.media.previewUrl).length;
const identifiable = pulse.signals.filter((s) => s.score.saturation !== null).length;
console.log(`\n=== COVERAGE ===`);
console.log(`  signals with >=8d history : ${withHistory}/${pulse.signals.length}`);
console.log(`  signals with audio preview: ${withPreview}/${pulse.signals.filter((s) => s.kind === 'sound').length} sounds`);
console.log(`  signals with identifiable ceiling: ${identifiable}/${pulse.signals.length}`);
console.log(`  multi-source signals: ${pulse.signals.filter((s) => s.score.confirmation >= 2).length}/${pulse.signals.length}`);

console.log(`\n=== SAMPLE RATIONALE (top signal) ===`);
for (const line of pulse.signals[0]?.score.rationale ?? []) console.log(`  - ${line}`);
