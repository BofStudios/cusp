/**
 * Calibration harness for the logistic identifiability gate.
 * Run with:  node scripts/calibrate.ts
 *
 * The gate decides whether Cusp is allowed to tell a creator a trend is
 * finished. Getting the threshold from one hand-picked example would be
 * overfitting to that example, so instead we generate two populations with
 * known truth and measure where they actually separate:
 *
 *   POSITIVE — genuinely saturating S-curves (ceiling really is knowable)
 *   NEGATIVE — random walks and still-growing curves (ceiling is NOT knowable)
 *
 * A good threshold puts recall high on POSITIVE while keeping false positives
 * near zero on NEGATIVE, because a false positive is the expensive error here:
 * it means telling someone to skip a trend that is still climbing.
 */
import { fitLogistic, cumsum, percentile } from '../lib/core/math.ts';

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

interface Case {
  label: string;
  snr: number;
  decel: number;
  rollover: number;
  identifiable: boolean;
}

const positives: Case[] = [];
const negatives: Case[] = [];

const push = (into: Case[], label: string, series: number[]): void => {
  const f = fitLogistic(series);
  if (!f) return; // refused outright — counts as "not claimed", handled below
  into.push({
    label,
    snr: Number.isFinite(f.rolloverSnr) ? f.rolloverSnr : 999,
    decel: f.deceleration,
    rollover: f.rollover,
    identifiable: f.ceilingIdentifiable,
  });
};

let refusedPos = 0;
let refusedNeg = 0;

// --- POSITIVES: saturating curves, observed well past the inflection ---------
for (let i = 0; i < 200; i++) {
  const rnd = lcg(1000 + i);
  const L = 5000 + rnd() * 50000;
  const k = 0.12 + rnd() * 0.35;
  const t0 = 18 + rnd() * 14;
  const n = Math.round(t0 * 2 + 12 + rnd() * 20); // window extends past the top
  const noiseAmp = 0.15 + rnd() * 0.45; // 15%-60% multiplicative noise
  const daily = Array.from({ length: n }, (_, t) => {
    const d = (L * k * Math.exp(-k * (t - t0))) / (1 + Math.exp(-k * (t - t0))) ** 2;
    return Math.max(0, d * (1 - noiseAmp + 2 * noiseAmp * rnd()));
  });
  const before = positives.length;
  push(positives, 'saturating', cumsum(daily));
  if (positives.length === before) refusedPos++;
}

// --- NEGATIVES: random walks --------------------------------------------------
for (let i = 0; i < 120; i++) {
  const rnd = lcg(50000 + i);
  const n = 30 + Math.floor(rnd() * 40);
  const scale = 10 + rnd() * 500;
  const before = negatives.length;
  push(negatives, 'random-walk', cumsum(Array.from({ length: n }, () => rnd() * scale)));
  if (negatives.length === before) refusedNeg++;
}

// --- NEGATIVES: still-growing curves (pre-inflection / exponential) -----------
for (let i = 0; i < 80; i++) {
  const rnd = lcg(90000 + i);
  const L = 5000 + rnd() * 50000;
  const k = 0.12 + rnd() * 0.3;
  const t0 = 30 + rnd() * 25;
  const n = Math.round(t0 * (0.55 + rnd() * 0.3)); // cut off BEFORE the top
  const noiseAmp = 0.15 + rnd() * 0.4;
  const daily = Array.from({ length: Math.max(10, n) }, (_, t) => {
    const d = (L * k * Math.exp(-k * (t - t0))) / (1 + Math.exp(-k * (t - t0))) ** 2;
    return Math.max(0, d * (1 - noiseAmp + 2 * noiseAmp * rnd()));
  });
  const before = negatives.length;
  push(negatives, 'still-growing', cumsum(daily));
  if (negatives.length === before) refusedNeg++;
}

const fmt = (xs: number[]): string =>
  xs.length === 0
    ? 'n/a'
    : `p10=${percentile(xs, 0.1).toFixed(2)} p50=${percentile(xs, 0.5).toFixed(2)} p90=${percentile(xs, 0.9).toFixed(2)}`;

console.log(`\nPopulations: ${positives.length} saturating (+${refusedPos} refused), ${negatives.length} not-saturating (+${refusedNeg} refused)`);
console.log(`\nrolloverSnr distribution`);
console.log(`  saturating      ${fmt(positives.map((c) => c.snr))}`);
console.log(`  not-saturating  ${fmt(negatives.map((c) => c.snr))}`);
console.log(`\ndeceleration distribution`);
console.log(`  saturating      ${fmt(positives.map((c) => c.decel))}`);
console.log(`  not-saturating  ${fmt(negatives.map((c) => c.decel))}`);

console.log(`\nrollover distribution`);
console.log(`  saturating      ${fmt(positives.map((c) => c.rollover))}`);
console.log(`  not-saturating  ${fmt(negatives.map((c) => c.rollover))}`);

// Grid-search the three thresholds. A false positive (declaring a live trend
// dead) is far more costly than a miss (staying quiet about a dead one), so we
// maximise recall subject to a hard zero-false-positive constraint, and report
// the runner-up frontier so the trade is visible rather than assumed.
const nPos = positives.length + refusedPos;
const nNeg = negatives.length + refusedNeg;
interface Combo { d: number; r: number; s: number; recall: number; fp: number }
const combos: Combo[] = [];
for (const d of [0.25, 0.35, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.8, 0.9])
  for (const r of [0, 0.02, 0.05, 0.1, 0.15, 0.25])
    for (const s of [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.75, 1.0]) {
      const gate = (c: Case): boolean => c.decel >= d && c.rollover >= r && c.snr >= s;
      combos.push({
        d, r, s,
        recall: positives.filter(gate).length / Math.max(1, nPos),
        fp: negatives.filter(gate).length / Math.max(1, nNeg),
      });
    }

const zeroFp = combos.filter((c) => c.fp === 0).sort((a, b) => b.recall - a.recall);
console.log(`\nBest gates with ZERO false positives (${combos.length} combos searched):`);
console.log(`  decel  rollover  snr    recall`);
for (const c of zeroFp.slice(0, 6)) {
  console.log(`  ${c.d.toFixed(2)}   ${c.r.toFixed(2)}      ${c.s.toFixed(2)}   ${(c.recall * 100).toFixed(1)}%`);
}
const tolerant = combos.filter((c) => c.fp <= 0.01).sort((a, b) => b.recall - a.recall);
console.log(`\nBest gates allowing <=1% false positives:`);
for (const c of tolerant.slice(0, 4)) {
  console.log(`  ${c.d.toFixed(2)}   ${c.r.toFixed(2)}      ${c.s.toFixed(2)}   recall ${(c.recall * 100).toFixed(1)}%  fp ${(c.fp * 100).toFixed(1)}%`);
}

// The shipped gate must never invent a finished trend out of a growing one.
const shippedFp = negatives.filter((c) => c.identifiable).length;
const shippedRecall = positives.filter((c) => c.identifiable).length;
console.log(`\nShipped gate: recall ${((shippedRecall / (positives.length + refusedPos)) * 100).toFixed(1)}%, false positives ${shippedFp}/${negatives.length + refusedNeg}`);
if (shippedFp > 0) {
  console.log('\nFALSE POSITIVES (told a creator a live trend was over):');
  for (const c of negatives.filter((x) => x.identifiable).slice(0, 10)) {
    console.log(`  ${c.label}  snr=${c.snr.toFixed(2)} decel=${c.decel.toFixed(2)} rollover=${c.rollover.toFixed(2)}`);
  }
}
process.exit(shippedFp === 0 ? 0 : 1);
