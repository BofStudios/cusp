/**
 * Cusp — entity identity and fuzzy matching.
 *
 * Cross-source confirmation is the single strongest signal this product has: a
 * song climbing on Apple Music *and* Deezer *and* being searched on Google is a
 * different proposition from one chart moving alone. That claim is only worth
 * anything if we can tell when two sources are talking about the same thing —
 * and they never spell it the same way:
 *
 *   Apple    "Sebebi Yar"
 *   Deezer   "Sebebi Yar (feat. Someone)"
 *   iTunes   "Sebebi Yar - Single"
 *   Trends   "sebebi yar sarki"
 *
 * So: aggressive normalisation first, then a similarity measure that tolerates
 * word order and extra tokens. Over-merging is worse than under-merging here
 * (a wrongly merged pair invents confirmation that does not exist), so the
 * thresholds are deliberately conservative.
 */

/**
 * Fold a title to a comparable core.
 *
 * Turkish matters here and is a genuine trap: the dotted/dotless i pair means
 * naive lowercasing mangles Turkish titles, so the fold is done explicitly
 * before the locale-independent lowercase.
 */
export function normalizeTitle(s: string): string {
  return s
    .replace(/İ/g, 'i') // İ -> i  (before toLowerCase, which would give i̇)
    .replace(/ı/g, 'i') // ı -> i
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // strip combining accents
    .replace(/[‘’“”]/g, "'")
    // Drop the packaging noise that charts add and humans ignore.
    .replace(/\((feat|ft|with|prod|remix|remaster|live|explicit|radio edit)[^)]*\)/g, ' ')
    .replace(/\[(feat|ft|with|prod|remix|remaster|live|explicit|radio edit)[^\]]*\]/g, ' ')
    .replace(/\s-\s(single|ep|remaster(ed)?( \d{4})?|radio edit|explicit).*$/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Stable, url-safe id for an entity. Same input always yields the same id. */
export function slugId(kind: string, ...parts: string[]): string {
  const core = parts
    .map((p) => normalizeTitle(p))
    .filter(Boolean)
    .join('~')
    .replace(/\s+/g, '-')
    .slice(0, 120);
  return `${kind}:${core || 'unknown'}`;
}

/**
 * Jaro-Winkler similarity, 0-1.
 * Chosen over Levenshtein because it rewards a shared prefix, which is exactly
 * the shape of chart-title drift (a common head plus trailing decoration).
 */
export function jaroWinkler(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length === 0 || b.length === 0) return 0;

  const matchWindow = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aFlags = new Array<boolean>(a.length).fill(false);
  const bFlags = new Array<boolean>(b.length).fill(false);

  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    const lo = Math.max(0, i - matchWindow);
    const hi = Math.min(i + matchWindow + 1, b.length);
    for (let j = lo; j < hi; j++) {
      if (bFlags[j] || a[i] !== b[j]) continue;
      aFlags[i] = true;
      bFlags[j] = true;
      matches++;
      break;
    }
  }
  if (matches === 0) return 0;

  let transpositions = 0;
  let k = 0;
  for (let i = 0; i < a.length; i++) {
    if (!aFlags[i]) continue;
    while (!bFlags[k]) k++;
    if (a[i] !== b[k]) transpositions++;
    k++;
  }
  transpositions /= 2;

  const m = matches;
  const jaro = (m / a.length + m / b.length + (m - transpositions) / m) / 3;

  // Winkler prefix bonus, capped at 4 characters.
  let prefix = 0;
  for (let i = 0; i < Math.min(4, a.length, b.length); i++) {
    if (a[i] === b[i]) prefix++;
    else break;
  }
  return jaro + prefix * 0.1 * (1 - jaro);
}

/**
 * Token-set similarity: how much of the smaller title is contained in the
 * larger, ignoring order. Handles "sebebi yar" vs "yar sebebi bootleg".
 */
export function tokenSetRatio(a: string, b: string): number {
  const ta = new Set(a.split(' ').filter((t) => t.length > 1));
  const tb = new Set(b.split(' ').filter((t) => t.length > 1));
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return shared / Math.min(ta.size, tb.size);
}

/**
 * Combined similarity of two already-normalised titles, 0-1.
 *
 * The max of the two measures rather than a blend: each one catches a failure
 * mode the other misses (character drift vs word-order drift), and averaging
 * them would let a strong match on one be dragged under threshold by the other.
 */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length === 0 || b.length === 0) return 0;
  // Containment is a strong signal on its own: "toz pembe" inside
  // "toz pembe akustik" is the same song with a suffix.
  const contained =
    (a.includes(b) || b.includes(a)) &&
    Math.min(a.length, b.length) / Math.max(a.length, b.length) > 0.5;
  if (contained) return 0.95;
  return Math.max(jaroWinkler(a, b), tokenSetRatio(a, b));
}

/**
 * Threshold above which two entities are considered the same thing.
 *
 * Set high on purpose. A false merge fabricates cross-source confirmation, which
 * inflates the headline score of something no one is actually converging on —
 * the most damaging kind of error this system can make. A false split merely
 * costs a signal some confirmation credit it deserved.
 */
export const MATCH_THRESHOLD = 0.88;

/** Do two titles refer to the same entity? Both inputs must be normalised. */
export function sameEntity(a: string, b: string): boolean {
  return similarity(a, b) >= MATCH_THRESHOLD;
}

/**
 * Artist-aware match for music: titles must match AND artists must not
 * contradict. Covers different songs sharing a common title, which is far more
 * frequent than it sounds ("Alone", "Happy", "帰り道").
 */
export function sameTrack(
  aTitle: string,
  aArtist: string | undefined,
  bTitle: string,
  bArtist: string | undefined,
): boolean {
  if (!sameEntity(aTitle, bTitle)) return false;
  if (!aArtist || !bArtist) return true; // no evidence to contradict with
  const na = normalizeTitle(aArtist);
  const nb = normalizeTitle(bArtist);
  if (na === nb) return true;
  // Collaborations list artists differently across sources; a shared primary
  // artist token is enough given the titles already matched.
  return similarity(na, nb) >= 0.75 || tokenSetRatio(na, nb) >= 0.5;
}

/**
 * Derive candidate hashtags from a title.
 *
 * Note on honesty: these are *derived*, never measured. No public API exposes
 * real TikTok or Instagram hashtag volume, so the product does not pretend to
 * know it — the UI labels these as derived and ranks them by the momentum of
 * the underlying signal, which we did measure. Inventing plausible-looking
 * view counts here would be the easiest lie in the whole app and would poison
 * every number next to it.
 */
export function deriveHashtags(title: string, tags: readonly string[] = []): string[] {
  const norm = normalizeTitle(title);
  const words = norm.split(' ').filter((w) => w.length > 2);
  const out = new Set<string>();

  const camel = words.map((w) => w[0].toUpperCase() + w.slice(1)).join('');
  if (camel.length > 2 && camel.length <= 30) out.add(`#${camel}`);
  const joined = words.join('');
  if (joined.length > 2 && joined.length <= 24) out.add(`#${joined}`);
  for (const w of words.slice(0, 3)) if (w.length >= 4) out.add(`#${w}`);
  for (const t of tags) {
    const nt = normalizeTitle(t).replace(/\s+/g, '');
    if (nt.length >= 3 && nt.length <= 20) out.add(`#${nt}`);
  }
  return [...out].slice(0, 8);
}
