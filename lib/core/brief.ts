/**
 * Cusp — the brief generator.
 *
 * Turns a scored signal into a decision: act today, act this week, or leave it.
 *
 * Every sentence here is produced by a rule reading a number the engine
 * computed. There is no language model in this file and that is a deliberate
 * product decision, not a limitation:
 *
 *  - A generated paragraph is confident by default. It reads the same whether it
 *    rests on sixty days of measured data or on one snapshot, which destroys the
 *    distinction the whole product is built to preserve.
 *  - Rules are auditable. If a brief says "you have about nine days", the reader
 *    can follow that to the logistic fit and the fit to the pageview series.
 *  - Rules cannot hallucinate a trend that is not in the data, and the failure
 *    mode of this product — telling someone to spend a day making something for
 *    a dead trend — is exactly the failure mode of a confident generator.
 *
 * The cost is that the writing is plainer. That is the correct trade for a tool
 * whose value is being right.
 */
import { deriveHashtags } from './identity.ts';
import { market as marketDef, MARKETS } from './markets.ts';
import type { Signal } from './types.ts';

export type Urgency = 'today' | 'this-week' | 'this-month' | 'skip';

export interface Brief {
  urgency: Urgency;
  /** One-line verdict. */
  verdict: string;
  /** The specific angle the data supports, not generic advice. */
  angle: string;
  /** Concrete formats, chosen from the signal's kind and stage. */
  formats: string[];
  /** Derived — never measured. Labelled as such wherever it is shown. */
  hashtags: string[];
  /** What could make this the wrong call. Always present. */
  caution: string;
  /** Timing statement, with its basis. */
  timing: string;
}

const URGENCY_LABEL: Record<Urgency, string> = {
  today: 'Act today',
  'this-week': 'Act this week',
  'this-month': 'Worth planning',
  skip: 'Skip',
};

export function urgencyLabel(u: Urgency): string {
  return URGENCY_LABEL[u];
}

/** Names of markets where a signal is charting, strongest first. */
function leadMarkets(signal: Signal, limit = 3): string[] {
  const best = new Map<string, number>();
  for (const m of signal.markets) {
    if (m.market === 'ww') continue;
    const prev = best.get(m.market);
    if (prev === undefined || m.rank < prev) best.set(m.market, m.rank);
  }
  return [...best.entries()]
    .sort((a, b) => a[1] - b[1])
    .slice(0, limit)
    .map(([code, rank]) => {
      const def = MARKETS.find((x) => x.code === code);
      return `${def?.name ?? code.toUpperCase()} (#${rank})`;
    });
}

function pickUrgency(signal: Signal): Urgency {
  const s = signal.score;
  if (s.stage === 'cooling') return 'skip';
  if (s.saturation !== null && s.saturation >= 0.9) return 'skip';
  if (s.geo.incoming && s.cusp >= 35) return 'today';
  if (s.stage === 'breakout') return 'today';
  if (s.windowDays !== null && s.windowDays <= 7) return 'today';
  if (s.stage === 'peaking') return 'this-week';
  if (s.freshness.revival) return 'this-week';
  if (s.stage === 'emerging' && s.confidence < 0.35) return 'this-month';
  if (s.stage === 'emerging') return 'this-week';
  return 'this-month';
}

function buildAngle(signal: Signal, home: string): string {
  const s = signal.score;
  const homeName = marketDef(home).name;
  const leads = leadMarkets(signal);

  if (s.geo.incoming && leads.length > 0) {
    return `It is charting in ${leads.join(', ')} but has no position in ${homeName} at all. The angle is arrival: be the version your audience finds when it does land here, rather than the twentieth once it has.`;
  }
  if (s.freshness.revival) {
    const yrs = s.freshness.ageDays ? (s.freshness.ageDays / 365).toFixed(0) : 'several';
    return `This is a ${yrs}-year-old release climbing again, which means something outside the charts is driving it. The angle is the "why now" — the audience searching for this is looking for context, and almost nobody is supplying it.`;
  }
  if (s.stage === 'breakout' && s.velocityBasis === 'measured') {
    return `It is in the steep part of its curve with ${signal.series.length} days of measured growth behind it. The angle is volume and speed: this is the phase where being early beats being polished.`;
  }
  if (s.stage === 'peaking') {
    return `Growth is real but slowing. A straight take is late; the angle that still works is a reaction or a counterpoint to the takes already out there.`;
  }
  if (s.stage === 'saturated') {
    return `Everyone who was going to see this has seen it. Only a genuinely different frame is worth the time — a critique, a technical breakdown, or a niche application nobody has covered.`;
  }
  if (s.stage === 'cooling') {
    return `Measurably declining. The only angle left is retrospective, and that audience is small.`;
  }
  if (s.confirmation < 2) {
    return `Only one source sees this so far, so treat it as a cheap experiment rather than a plan. If a second source picks it up in the next few days, it becomes worth real effort.`;
  }
  return `Early and confirmed by ${s.confirmation} independent sources, but not yet moving fast. Worth preparing something now so it is ready if it accelerates.`;
}

function buildFormats(signal: Signal): string[] {
  const s = signal.score;
  if (signal.kind === 'sound') {
    const base = [
      'Short-form video using the track under an original visual idea',
      'A 15-second hook cut — the section people will recognise first',
    ];
    if (s.freshness.revival) base.push('An explainer on why this old track is back');
    if (s.geo.incoming) base.push('A localised version: your language over the same arrangement');
    else base.push('A behind-the-scenes or process clip scored to it');
    return base;
  }
  if (signal.kind === 'topic') {
    const base = [
      'A plain explainer: what this is and why it is on screens today',
      'A short take with a clear position, published while the search volume is live',
    ];
    if (s.velocityBasis === 'measured' && s.velocity > 0.05) {
      base.push('A follow-up piece scheduled for 2-3 days out, when the second wave of searches arrives');
    }
    return base;
  }
  return [
    'Adapt the format itself, not the specific post — the structure is what is spreading',
    'A commentary piece on why this format is landing right now',
  ];
}

function buildTiming(signal: Signal): string {
  const s = signal.score;
  if (s.windowDays !== null) {
    return `About ${s.windowDays} day${s.windowDays === 1 ? '' : 's'} before this reaches 90% of its fitted ceiling. That figure comes from an S-curve fit on ${signal.series.length} days of measured data whose ceiling is statistically identifiable — the estimate is only offered when the curve has actually rolled over.`;
  }
  if (s.velocityBasis === 'measured') {
    return `No end date can be estimated: the curve has not rolled over yet, so any ceiling would be guesswork. What is measured is direction — ${(s.velocity * 100).toFixed(1)}% per day across ${signal.series.length} days.`;
  }
  return `No measured history for this signal yet, so no timing estimate is offered. Direction is inferred from its position across ${s.geo.presentMarkets} markets, which is a weaker claim and is weighted as one.`;
}

function buildCaution(signal: Signal): string {
  const s = signal.score;
  if (s.confirmation < 2) {
    return `Single-source signal. Chart quirks and platform promotions look exactly like this, and there is nothing here to rule that out.`;
  }
  if (s.velocityBasis !== 'measured') {
    return `Direction here is inferred from geography, not measured over time. It is a reasonable read of diffusion, but it is an inference — this becomes a measurement once the snapshot store has a week of history for it.`;
  }
  if (s.confidence < 0.45) {
    return `Confidence is ${(s.confidence * 100).toFixed(0)}%. The direction is real but the sample is thin; do not commit a week of production to it.`;
  }
  if (s.saturation !== null && s.saturation > 0.7) {
    return `Roughly ${(s.saturation * 100).toFixed(0)}% of the fitted ceiling is already used. Anything you publish arrives near the top of the curve.`;
  }
  return `Every number here comes from public chart and pageview data. It measures attention, not whether attention converts for your specific audience.`;
}

export function buildBrief(signal: Signal, home: string): Brief {
  const urgency = pickUrgency(signal);
  const s = signal.score;

  const verdict =
    urgency === 'skip'
      ? `Not worth production time. ${s.stage === 'cooling' ? 'It is measurably declining.' : 'It is at or past its ceiling.'}`
      : urgency === 'today'
        ? `Make something today. ${s.geo.incoming ? 'It has not reached your market yet, which is the only moment being early is available.' : 'It is in the steep part of the curve.'}`
        : urgency === 'this-week'
          ? `Worth a slot this week, not an emergency.`
          : `Keep it on the list. Not enough evidence yet to spend real time on.`;

  return {
    urgency,
    verdict,
    angle: buildAngle(signal, home),
    formats: buildFormats(signal),
    hashtags: deriveHashtags(signal.title, signal.tags),
    caution: buildCaution(signal),
    timing: buildTiming(signal),
  };
}
