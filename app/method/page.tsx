import { WEIGHTS } from '../../lib/core/scoring.ts';
import { MARKETS, ROLE_NOTE } from '../../lib/core/markets.ts';

export const metadata = { title: 'Method — Cusp' };

/**
 * The method page.
 *
 * A ranking that will not show its own weights is asking to be taken on faith.
 * This one does not need to be, so everything that goes into the score is
 * printed here — including what it deliberately refuses to claim, which is the
 * part most trend tools leave out.
 */
export default function MethodPage() {
  const weights = [
    {
      k: 'Velocity',
      w: WEIGHTS.velocity,
      d: 'Robust daily growth rate. Estimated with Theil-Sen on the log of the smoothed series, so it reports a rate rather than a slope and one viral day cannot define the trend. Theil-Sen tolerates roughly 29% contaminated points before it breaks down; least squares would chase every spike.',
    },
    {
      k: 'Acceleration',
      w: WEIGHTS.acceleration,
      d: 'Change in velocity between the earlier and later halves of the window. This is what separates "still building" from "already turning over" while both still look like growth — the distinction that decides whether you are early or late.',
    },
    {
      k: 'Headroom',
      w: WEIGHTS.headroom,
      d: 'How much of the fitted ceiling is left. Only counted when the ceiling is statistically identifiable; otherwise treated as neutral, never as "plenty".',
    },
    {
      k: 'Confirmation',
      w: WEIGHTS.confirmation,
      d: 'How many independent sources see the same signal. A move visible on one platform is often that platform promoting something; a move visible on three is usually real.',
    },
    {
      k: 'Timing',
      w: WEIGHTS.timing,
      d: 'An inverted-U on market spread. Visible nowhere is unproven; visible everywhere is over. The peak sits around a quarter of scanned markets — escaped its first market, not yet arrived in most.',
    },
  ];

  return (
    <div className="pt-8">
      <h1 className="text-[26px] font-semibold tracking-tight" style={{ color: 'var(--ink)' }}>
        How the score works
      </h1>
      <p className="mt-2 max-w-[76ch] text-[13.5px] leading-relaxed" style={{ color: 'var(--ink-2)' }}>
        Ranking by growth alone is the obvious approach and it is wrong in an expensive way: the
        fastest-growing thing is usually already everywhere, so by the time it tops a growth chart
        the opportunity has closed. Cusp scores the intersection of three things instead — moving
        fast, not yet saturated, and real rather than a single-platform blip.
      </p>

      <section className="panel mt-7 p-5">
        <h2 className="text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>
          The five components
        </h2>
        <p className="mt-1 mb-4 text-[12px]" style={{ color: 'var(--ink-3)' }}>
          Each normalised to 0-1, combined with the weights below, then damped by confidence so a
          strong single observation cannot outrank a corroborated measurement.
        </p>
        <div className="flex flex-col">
          {weights.map((w) => (
            <div
              key={w.k}
              className="flex flex-wrap items-start gap-x-5 gap-y-2 py-3"
              style={{ borderTop: '1px solid var(--line)' }}
            >
              <div style={{ width: 130, flexShrink: 0 }}>
                <div className="text-[13px] font-semibold" style={{ color: 'var(--ink)' }}>
                  {w.k}
                </div>
                <div className="tnum text-[11.5px]" style={{ color: 'var(--ink-3)' }}>
                  weight {w.w.toFixed(2)}
                </div>
              </div>
              <div style={{ width: 120, flexShrink: 0, paddingTop: 5 }}>
                <div style={{ height: 4, background: 'var(--line)', borderRadius: 99 }}>
                  <div
                    style={{
                      width: `${w.w * 100 * 3.3}%`,
                      maxWidth: '100%',
                      height: '100%',
                      background: 'var(--s1)',
                      borderRadius: 99,
                    }}
                  />
                </div>
              </div>
              <p className="max-w-[62ch] flex-1 text-[12.5px]" style={{ color: 'var(--ink-2)' }}>
                {w.d}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="panel mt-6 p-5">
        <h2 className="text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>
          What Cusp refuses to claim
        </h2>
        <p className="mt-1 mb-4 max-w-[80ch] text-[12.5px]" style={{ color: 'var(--ink-2)' }}>
          The most important behaviour in the system is where it stops. A trend tool that always has
          an answer is a tool that is guessing some of the time, and you cannot tell which times.
        </p>
        <div className="grid gap-4 md:grid-cols-3">
          <Refusal
            title="No saturation before the curve turns"
            body="A logistic ceiling is only identifiable once the observation window contains the inflection point and growth has visibly slowed. Before that, a still-accelerating series and one about to flatten look identical. Cusp reports 'not claimable' instead of a number. The threshold was calibrated against 200 genuinely saturating curves and 200 that only look like it — random walks and pre-inflection growth — and tuned for zero false positives, because declaring a live trend dead is the costliest error this product can make."
          />
          <Refusal
            title="No invented hashtag volumes"
            body="No public API exposes real TikTok or Instagram hashtag reach. Cusp derives hashtag candidates from the signal and labels them as derived. Plausible-looking view counts would be the easiest lie in the app, and they would poison every real number sitting next to them."
          />
          <Refusal
            title="No AI-written rationales"
            body="Every explanation is generated by fixed rules reading computed values. A generated paragraph reads identically whether it rests on sixty days of data or one snapshot — which would destroy the exact distinction this product exists to preserve."
          />
        </div>
      </section>

      <section className="panel mt-6 p-5">
        <h2 className="text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>
          Two kinds of evidence
        </h2>
        <div className="mt-3 grid gap-5 md:grid-cols-2">
          <div>
            <div className="mono mb-1 text-[12px]" style={{ color: 'var(--good)' }}>
              ◆ measured
            </div>
            <p className="max-w-[54ch] text-[12.5px]" style={{ color: 'var(--ink-2)' }}>
              Direction computed from an actual daily series. Wikimedia returns 60 days of pageviews
              per article, and Cusp records its own chart snapshots on every run, so this coverage
              grows from the day you install it.
            </p>
          </div>
          <div>
            <div className="mono mb-1 text-[12px]" style={{ color: 'var(--ink-3)' }}>
              ◇ inferred
            </div>
            <p className="max-w-[54ch] text-[12.5px]" style={{ color: 'var(--ink-2)' }}>
              No history yet, so direction is read from geography instead. Diffusion research since
              Rogers holds that an innovation spreads through space and time as one process, so a
              snapshot across 27 markets carries information about <em>when</em>. It is a weaker
              claim, it is weighted lower, and it is always labelled.
            </p>
          </div>
        </div>
      </section>

      <section className="panel mt-6 p-5">
        <h2 className="text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>
          Markets, and why these ones
        </h2>
        <p className="mt-1 mb-4 max-w-[80ch] text-[12.5px]" style={{ color: 'var(--ink-2)' }}>
          Chosen for diffusion coverage, not economy size. A trend usually lands somewhere small and
          loud before somewhere large and slow, so early-signal markets sit alongside the big ones.
          Watching only the US is how you learn about a trend a week after your audience did.
        </p>
        <div className="grid gap-4 md:grid-cols-3">
          {(['bellwether', 'major', 'follower'] as const).map((role) => (
            <div key={role}>
              <div className="eyebrow mb-1.5">{role}</div>
              <p className="mb-2 text-[11.5px]" style={{ color: 'var(--ink-3)' }}>
                {ROLE_NOTE[role]}
              </p>
              <div className="flex flex-wrap gap-1">
                {MARKETS.filter((m) => m.role === role).map((m) => (
                  <span
                    key={m.code}
                    className="mono rounded px-1.5 py-0.5 text-[11px]"
                    style={{ background: 'var(--surface-2)', color: 'var(--ink-2)' }}
                  >
                    {m.name}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="panel mt-6 p-5">
        <h2 className="text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>
          Known limits
        </h2>
        <ul className="mt-3 flex flex-col gap-2.5">
          {[
            'Cusp measures attention on the platforms it can legally read: music charts, search, encyclopedia pageviews, public forums. It cannot see TikTok, Instagram or YouTube directly, because none of them expose trend data without a commercial agreement.',
            'Music coverage is far stronger than video coverage, because Apple and Deezer publish per-market charts and no video platform publishes anything comparable.',
            'On a fresh install, most chart signals have inferred rather than measured direction. This corrects itself: every collection run adds a day of real history.',
            'Attention is not conversion. A signal at the top of this board is one your audience is likely to recognise, not one guaranteed to perform for your specific channel.',
            'Reddit is rate-limited hard for anonymous readers and is the first source to be dropped under a time budget. When it is missing, the Sources page says so.',
          ].map((l) => (
            <li key={l} className="flex gap-2.5 text-[12.5px]" style={{ color: 'var(--ink-2)' }}>
              <span aria-hidden style={{ color: 'var(--ink-3)' }}>
                ·
              </span>
              <span className="max-w-[92ch]">{l}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Refusal({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-md p-3.5" style={{ background: 'var(--surface-2)' }}>
      <h3 className="text-[12.5px] font-semibold" style={{ color: 'var(--ink)' }}>
        {title}
      </h3>
      <p className="mt-1.5 text-[12px] leading-relaxed" style={{ color: 'var(--ink-2)' }}>
        {body}
      </p>
    </div>
  );
}
