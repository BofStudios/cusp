/**
 * Self-test for the momentum maths. Run with:  node scripts/math.test.ts
 *
 * These are not decorative. The logistic fit drives the "how long have I got"
 * number the whole product is sold on, so it gets checked against synthetic
 * curves whose true parameters we know, plus contaminated input.
 */
import {
  theilSen,
  fitLogistic,
  cumsum,
  robustZ,
  normalisedEntropy,
  ewma,
  median,
  mad,
} from '../lib/core/math.ts';

let failures = 0;
let checks = 0;

function ok(name: string, cond: boolean, detail = ''): void {
  checks++;
  if (cond) {
    console.log(`  PASS  ${name}${detail ? `  (${detail})` : ''}`);
  } else {
    failures++;
    console.log(`  FAIL  ${name}${detail ? `  (${detail})` : ''}`);
  }
}

function near(a: number, b: number, tol: number): boolean {
  return Math.abs(a - b) <= tol;
}

console.log('\nTheil-Sen');
{
  const clean = Array.from({ length: 30 }, (_, i) => 3 + 2 * i);
  const { slope } = theilSen(clean);
  ok('recovers exact slope on clean line', near(slope, 2, 1e-9), `slope=${slope}`);

  // Contaminate 20% of points with a huge spike. OLS would be dragged badly.
  const dirty = [...clean];
  for (let i = 0; i < 6; i++) dirty[i * 5] += 500;
  const robust = theilSen(dirty).slope;
  const olsSlope = (() => {
    const n = dirty.length;
    const xs = dirty.map((_, i) => i);
    const mx = xs.reduce((a, b) => a + b, 0) / n;
    const my = dirty.reduce((a, b) => a + b, 0) / n;
    let num = 0;
    let den = 0;
    for (let i = 0; i < n; i++) {
      num += (xs[i] - mx) * (dirty[i] - my);
      den += (xs[i] - mx) ** 2;
    }
    return num / den;
  })();
  ok(
    'survives 20% contamination better than OLS',
    Math.abs(robust - 2) < Math.abs(olsSlope - 2),
    `theil-sen=${robust.toFixed(3)} ols=${olsSlope.toFixed(3)} truth=2`,
  );
  ok('stays within 15% of truth under contamination', near(robust, 2, 0.3), `slope=${robust.toFixed(3)}`);
}

console.log('\nLogistic fit');
{
  // Synthesise a known S-curve: L=10000, k=0.25, t0=30, sampled 60 days.
  const L = 10000;
  const k = 0.25;
  const t0 = 30;
  const truth = Array.from({ length: 60 }, (_, t) => L / (1 + Math.exp(-k * (t - t0))));
  const fit = fitLogistic(truth);
  ok('fits a clean S-curve', fit !== null);
  if (fit) {
    ok('recovers ceiling within 10%', near(fit.L / L, 1, 0.1), `L=${fit.L.toFixed(0)} truth=${L}`);
    ok('recovers growth rate within 25%', near(fit.k / k, 1, 0.25), `k=${fit.k.toFixed(3)} truth=${k}`);
    ok('recovers inflection within 4 days', near(fit.t0, t0, 4), `t0=${fit.t0.toFixed(1)} truth=${t0}`);
    ok('reports high r2 on clean data', fit.r2 > 0.99, `r2=${fit.r2.toFixed(4)}`);
  }

  // Noisy but real-shaped curve: does it still fit, and stay honest?
  let seed = 42;
  const rnd = (): number => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const daily = Array.from({ length: 45 }, (_, t) => {
    const d = (L * k * Math.exp(-k * (t - t0))) / (1 + Math.exp(-k * (t - t0))) ** 2;
    return Math.max(0, d * (0.8 + 0.4 * rnd()));
  });
  const noisyFit = fitLogistic(cumsum(daily));
  ok('fits a noisy cumulative series', noisyFit !== null, noisyFit ? `r2=${noisyFit.r2.toFixed(3)}` : 'null');

  ok('refuses too-short input', fitLogistic([1, 2, 3, 4]) === null);
  ok('refuses non-cumulative input', fitLogistic([1, 5, 2, 9, 3, 11, 4, 15, 6]) === null);
}

console.log('\nIdentifiability gate (the flag that stops false "you are too late")');
{
  const L = 10000;
  const k = 0.25;
  const t0 = 30;

  // 1. Completed curve: inflection observed and growth rolled over -> claimable.
  const done = fitLogistic(Array.from({ length: 60 }, (_, t) => L / (1 + Math.exp(-k * (t - t0)))));
  ok('completed S-curve: ceiling IS identifiable', done?.ceilingIdentifiable === true,
    done ? `decel=${done.deceleration.toFixed(2)}` : 'no fit');

  // 2. Same curve truncated BEFORE the inflection: must refuse to claim a ceiling.
  const early = fitLogistic(Array.from({ length: 22 }, (_, t) => L / (1 + Math.exp(-k * (t - t0)))));
  ok('pre-inflection curve: ceiling NOT identifiable', early === null || early.ceilingIdentifiable === false,
    early ? `t0=${early.t0.toFixed(1)} decel=${early.deceleration.toFixed(2)}` : 'no fit');

  // 3. Straight line (constant daily growth) — the case that failed before.
  const linear = fitLogistic(Array.from({ length: 40 }, (_, t) => 100 * (t + 1)));
  ok('linear growth: ceiling NOT identifiable', linear === null || linear.ceilingIdentifiable === false,
    linear ? `decel=${linear.deceleration.toFixed(2)} used=${(linear.L ? (4000 / linear.L) : 0).toFixed(2)}` : 'no fit');

  // 4. Random walk cumulative — noise must never read as saturation.
  let s = 42;
  const rnd = (): number => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
  const noise = fitLogistic(cumsum(Array.from({ length: 40 }, () => rnd() * 100)));
  ok('random walk: ceiling NOT identifiable', noise === null || noise.ceilingIdentifiable === false,
    noise ? `decel=${noise.deceleration.toFixed(2)}` : 'no fit');

  // 5. Exponential (still accelerating) must never read as saturated.
  const expo = fitLogistic(cumsum(Array.from({ length: 30 }, (_, t) => Math.exp(0.18 * t))));
  ok('exponential growth: ceiling NOT identifiable', expo === null || expo.ceilingIdentifiable === false,
    expo ? `decel=${expo.deceleration.toFixed(2)}` : 'no fit');
}

console.log('\nSupport functions');
{
  ok('median odd', median([3, 1, 2]) === 2);
  ok('median even', median([4, 1, 2, 3]) === 2.5);
  ok('mad of constant series is 0', mad([5, 5, 5, 5]) === 0);
  ok('ewma is smoother than raw', (() => {
    const raw = [10, 90, 10, 90, 10, 90];
    const sm = ewma(raw, 0.3);
    const spread = (xs: number[]): number => Math.max(...xs) - Math.min(...xs);
    return spread(sm) < spread(raw);
  })());

  const flat = [10, 11, 10, 9, 10, 11, 10];
  const spike = [...flat, 90];
  ok('robustZ flags a spike', robustZ(spike) > 5, `z=${robustZ(spike).toFixed(1)}`);
  ok('robustZ ignores flat noise', Math.abs(robustZ(flat)) < 3, `z=${robustZ(flat).toFixed(2)}`);

  ok('entropy: concentrated = low', normalisedEntropy([100, 1, 1, 1]) < 0.35);
  ok('entropy: even = 1', near(normalisedEntropy([5, 5, 5, 5]), 1, 1e-9));
  ok('entropy: degenerate = 0', normalisedEntropy([7]) === 0);
}

console.log(`\n${checks - failures}/${checks} checks passed`);
if (failures > 0) {
  console.log(`${failures} FAILED`);
  process.exit(1);
}
