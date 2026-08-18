/**
 * Cusp — a very small XML reader.
 *
 * Two of our sources speak RSS/Atom (Google Trends, Reddit). Pulling in a full
 * XML stack for that would add a dependency, a build step and an attack surface
 * to read maybe six tag names, so this does exactly what those two feeds need
 * and nothing else.
 *
 * It is intentionally not a general XML parser: no namespace resolution, no
 * DTDs, no entity expansion beyond the standard five plus numerics. That last
 * point is also a safety property — an XML parser that expands external
 * entities is how you get billion-laughs and file disclosure, and the simplest
 * way not to have that bug is to not have that feature.
 */

/** Decode the character entities that actually appear in these feeds. */
export function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    // Ampersand last, so &amp;lt; decodes to &lt; and not to <.
    .replace(/&amp;/g, '&');
}

const stripCdata = (s: string): string =>
  s.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1');

/**
 * Extract the inner text of every occurrence of a tag.
 * Handles namespaced tags (`ht:approx_traffic`) and attributes on the open tag.
 */
export function tagValues(xml: string, tag: string): string[] {
  const esc = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<${esc}(?:\\s[^>]*)?>([\\s\\S]*?)</${esc}>`, 'g');
  const out: string[] = [];
  for (const m of xml.matchAll(re)) out.push(decodeEntities(stripCdata(m[1])).trim());
  return out;
}

/** First value of a tag, or undefined. */
export function tagValue(xml: string, tag: string): string | undefined {
  const esc = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`<${esc}(?:\\s[^>]*)?>([\\s\\S]*?)</${esc}>`).exec(xml);
  return m ? decodeEntities(stripCdata(m[1])).trim() : undefined;
}

/** Value of an attribute on the first matching self-closing or open tag. */
export function tagAttr(xml: string, tag: string, attr: string): string | undefined {
  const esc = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`<${esc}\\s[^>]*${attr}="([^"]*)"`).exec(xml);
  return m ? decodeEntities(m[1]) : undefined;
}

/** Split a feed into its repeating record blocks (`item` for RSS, `entry` for Atom). */
export function blocks(xml: string, tag: string): string[] {
  const esc = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<${esc}(?:\\s[^>]*)?>([\\s\\S]*?)</${esc}>`, 'g');
  const out: string[] = [];
  for (const m of xml.matchAll(re)) out.push(m[1]);
  return out;
}

/** Strip tags from an HTML fragment, leaving readable text. */
export function textOf(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}
