/**
 * Cusp — market definitions.
 *
 * One market is one creator audience. Every source keys markets differently
 * (Apple uses storefront codes, Google Trends uses geo codes, Wikipedia uses
 * language projects) so this is the single place those mappings live. Adding a
 * market anywhere else in the codebase is a bug.
 *
 * The set below is chosen for *diffusion coverage*, not GDP: a trend usually
 * lands somewhere small and loud before it lands somewhere large and slow, so
 * the list deliberately includes early-signal markets (KR, SE, NL, PH) next to
 * the big ones. Watching only the US is how you find out about a trend a week
 * after your audience did.
 */
import type { Market } from './types.ts';

export interface MarketDef {
  code: Market;
  name: string;
  /** Apple Music storefront code. */
  apple: string;
  /** Google Trends geo code, or null where Trends has no daily feed. */
  trends: string | null;
  /** Wikipedia project host prefix, or null. */
  wiki: string | null;
  /** Primary language, used for labelling and hashtag derivation. */
  lang: string;
  /**
   * Diffusion role, used by the geography panel to explain *why* a market
   * matters rather than just listing it.
   *  - bellwether: reliably early, small enough to move fast
   *  - major: large, sets global visibility once it turns
   *  - follower: typically receives trends after the above
   */
  role: 'bellwether' | 'major' | 'follower';
}

export const MARKETS: readonly MarketDef[] = [
  { code: 'tr', name: 'Türkiye', apple: 'tr', trends: 'TR', wiki: 'tr', lang: 'tr', role: 'major' },
  { code: 'us', name: 'United States', apple: 'us', trends: 'US', wiki: 'en', lang: 'en', role: 'major' },
  { code: 'gb', name: 'United Kingdom', apple: 'gb', trends: 'GB', wiki: 'en', lang: 'en', role: 'major' },
  { code: 'de', name: 'Germany', apple: 'de', trends: 'DE', wiki: 'de', lang: 'de', role: 'major' },
  { code: 'fr', name: 'France', apple: 'fr', trends: 'FR', wiki: 'fr', lang: 'fr', role: 'major' },
  { code: 'es', name: 'Spain', apple: 'es', trends: 'ES', wiki: 'es', lang: 'es', role: 'major' },
  { code: 'it', name: 'Italy', apple: 'it', trends: 'IT', wiki: 'it', lang: 'it', role: 'follower' },
  { code: 'nl', name: 'Netherlands', apple: 'nl', trends: 'NL', wiki: 'nl', lang: 'nl', role: 'bellwether' },
  { code: 'se', name: 'Sweden', apple: 'se', trends: 'SE', wiki: 'sv', lang: 'sv', role: 'bellwether' },
  { code: 'pl', name: 'Poland', apple: 'pl', trends: 'PL', wiki: 'pl', lang: 'pl', role: 'follower' },
  { code: 'br', name: 'Brazil', apple: 'br', trends: 'BR', wiki: 'pt', lang: 'pt', role: 'major' },
  { code: 'mx', name: 'Mexico', apple: 'mx', trends: 'MX', wiki: 'es', lang: 'es', role: 'major' },
  { code: 'ar', name: 'Argentina', apple: 'ar', trends: 'AR', wiki: 'es', lang: 'es', role: 'follower' },
  { code: 'ca', name: 'Canada', apple: 'ca', trends: 'CA', wiki: 'en', lang: 'en', role: 'follower' },
  { code: 'au', name: 'Australia', apple: 'au', trends: 'AU', wiki: 'en', lang: 'en', role: 'follower' },
  { code: 'jp', name: 'Japan', apple: 'jp', trends: 'JP', wiki: 'ja', lang: 'ja', role: 'major' },
  { code: 'kr', name: 'South Korea', apple: 'kr', trends: 'KR', wiki: 'ko', lang: 'ko', role: 'bellwether' },
  { code: 'id', name: 'Indonesia', apple: 'id', trends: 'ID', wiki: 'id', lang: 'id', role: 'major' },
  { code: 'ph', name: 'Philippines', apple: 'ph', trends: 'PH', wiki: 'en', lang: 'en', role: 'bellwether' },
  { code: 'vn', name: 'Vietnam', apple: 'vn', trends: 'VN', wiki: 'vi', lang: 'vi', role: 'follower' },
  { code: 'th', name: 'Thailand', apple: 'th', trends: 'TH', wiki: 'th', lang: 'th', role: 'follower' },
  { code: 'in', name: 'India', apple: 'in', trends: 'IN', wiki: 'hi', lang: 'hi', role: 'major' },
  { code: 'sa', name: 'Saudi Arabia', apple: 'sa', trends: 'SA', wiki: 'ar', lang: 'ar', role: 'follower' },
  { code: 'ae', name: 'UAE', apple: 'ae', trends: 'AE', wiki: 'ar', lang: 'ar', role: 'follower' },
  { code: 'eg', name: 'Egypt', apple: 'eg', trends: 'EG', wiki: 'ar', lang: 'ar', role: 'follower' },
  { code: 'ng', name: 'Nigeria', apple: 'ng', trends: 'NG', wiki: 'en', lang: 'en', role: 'bellwether' },
  { code: 'za', name: 'South Africa', apple: 'za', trends: 'ZA', wiki: 'en', lang: 'en', role: 'follower' },
];

export type MarketRole = MarketDef['role'];

/** Market codes grouped by diffusion role — the ordering the geo read uses. */
export const MARKET_ROLES: ReadonlyMap<MarketRole, readonly Market[]> = new Map([
  ['bellwether', MARKETS.filter((m) => m.role === 'bellwether').map((m) => m.code)],
  ['major', MARKETS.filter((m) => m.role === 'major').map((m) => m.code)],
  ['follower', MARKETS.filter((m) => m.role === 'follower').map((m) => m.code)],
]);

export const ROLE_NOTE: Record<MarketRole, string> = {
  bellwether: 'Turns early. Small, fast, and reliably ahead of the majors.',
  major: 'Sets global visibility once it moves. Slower to turn.',
  follower: 'Typically receives a trend after the bellwethers and majors.',
};

export const DEFAULT_MARKET: Market = 'tr';

const byCode = new Map(MARKETS.map((m) => [m.code, m]));

export function market(code: string | undefined | null): MarketDef {
  return byCode.get((code ?? DEFAULT_MARKET).toLowerCase()) ?? byCode.get(DEFAULT_MARKET)!;
}

export function isMarket(code: string): boolean {
  return byCode.has(code.toLowerCase());
}

/**
 * The markets scanned for geographic diffusion.
 *
 * Every market is polled for music, because the whole point of the geography
 * panel is to catch a track before it reaches the user market — restricting the
 * scan to "important" markets would defeat it.
 */
export const DIFFUSION_MARKETS: readonly Market[] = MARKETS.map((m) => m.code);
