/**
 * Cusp — the snapshot store.
 *
 * Public charts are photographs, not films: Apple Music tells you what is #4
 * today and nothing about yesterday. Momentum is a property of the film, so we
 * have to shoot it ourselves — every collection run appends what it saw, and the
 * history accumulates into real, measured series.
 *
 * Storage is append-only JSONL, one file per month. That choice is deliberate:
 *
 *   - append-only means a crashed or concurrent run can never corrupt history,
 *     only truncate the tail of one line, which the reader skips;
 *   - JSONL is greppable and diffable, so the data stays inspectable by a human
 *     with no tooling, which matters for a product whose whole pitch is that its
 *     numbers are checkable;
 *   - monthly files keep any single read bounded without needing an index.
 *
 * A database would be the right call at a thousand collectors. At one, it would
 * be a dependency and a native build step in exchange for nothing.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Market, SourceId, TimePoint } from './types.ts';

const SNAP_DIR = path.join(process.cwd(), 'data', 'snapshots');

export interface Observation {
  /** ISO day, YYYY-MM-DD. Day granularity: these charts move daily at most. */
  t: string;
  source: SourceId;
  market: Market;
  /** Stable entity id, matching Signal.id. */
  entityId: string;
  /** Denormalised so history stays readable years later, after ids drift. */
  title: string;
  /** 1-based chart position, when the source is a ranked chart. */
  rank?: number;
  /** Size of the chart the rank came from. */
  of?: number;
  /** Absolute measure, when the source provides one (pageviews, traffic). */
  value?: number;
}

const monthFile = (day: string): string => path.join(SNAP_DIR, `${day.slice(0, 7)}.jsonl`);

export const today = (): string => new Date().toISOString().slice(0, 10);

/**
 * Append observations for one collection run.
 * Idempotent per (day, source, market, entity): re-running a collection on the
 * same day overwrites nothing but is deduplicated on read, so a cron that fires
 * twice cannot double-count.
 */
export async function appendObservations(obs: readonly Observation[]): Promise<number> {
  if (obs.length === 0) return 0;
  await fs.mkdir(SNAP_DIR, { recursive: true });
  const byMonth = new Map<string, string[]>();
  for (const o of obs) {
    const f = monthFile(o.t);
    const line = JSON.stringify(o);
    const arr = byMonth.get(f);
    if (arr) arr.push(line);
    else byMonth.set(f, [line]);
  }
  for (const [file, lines] of byMonth) {
    await fs.appendFile(file, `${lines.join('\n')}\n`, 'utf8');
  }
  return obs.length;
}

async function readMonth(file: string): Promise<Observation[]> {
  let raw: string;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch {
    return [];
  }
  const out: Observation[] = [];
  for (const line of raw.split('\n')) {
    if (line.length === 0) continue;
    try {
      const o = JSON.parse(line) as Observation;
      // Guard against a torn final line from an interrupted append.
      if (typeof o.t === 'string' && typeof o.entityId === 'string') out.push(o);
    } catch {
      // Skip unparseable lines rather than failing the whole read.
    }
  }
  return out;
}

/** Month keys (YYYY-MM) covering the last `days` days, newest first. */
function monthsBack(days: number): string[] {
  const keys = new Set<string>();
  const d = new Date();
  for (let i = 0; i <= days; i += 15) {
    const x = new Date(d.getTime() - i * 86_400_000);
    keys.add(x.toISOString().slice(0, 7));
  }
  keys.add(d.toISOString().slice(0, 7));
  return [...keys].sort().reverse();
}

let memo: { at: number; days: number; rows: Observation[] } | null = null;

/**
 * Load recent observations. Cached in-process for 30s because a single page
 * render asks for history dozens of times and the files do not change under it.
 */
export async function loadRecent(days = 90): Promise<Observation[]> {
  if (memo && memo.days === days && Date.now() - memo.at < 30_000) return memo.rows;
  const cutoff = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const rows: Observation[] = [];
  for (const m of monthsBack(days)) {
    const chunk = await readMonth(path.join(SNAP_DIR, `${m}.jsonl`));
    for (const o of chunk) if (o.t >= cutoff) rows.push(o);
  }
  memo = { at: Date.now(), days, rows };
  return rows;
}

/** Drop the in-process cache. Called right after a collection run writes. */
export function invalidate(): void {
  memo = null;
}

/**
 * Has a source already been recorded for a given day and market?
 *
 * Guards against the page render itself writing a snapshot on every rebuild.
 * Duplicates are harmless to the maths — same-day observations collapse to
 * their maximum on read — but a dashboard left open would append tens of
 * thousands of identical rows a day, and the store's value is that a human can
 * still open it and read it.
 */
export async function hasObservations(day: string, market: Market): Promise<boolean> {
  const rows = await loadRecent(3);
  for (const o of rows) if (o.t === day && o.market === market) return true;
  return false;
}

export interface HistoryIndex {
  /** entityId -> daily series of chart weight (0-1) or absolute value. */
  series: Map<string, TimePoint[]>;
  /** Distinct collection days present, ascending. */
  days: string[];
}

/**
 * Build a per-entity daily series from stored observations.
 *
 * `valueOf` decides what a day is worth — chart weight for ranked sources,
 * the raw measure for absolute ones. Same-day duplicates collapse to their
 * best (highest) value, which is the right call for a re-run: the strongest
 * observation of the day is the one that happened.
 */
export function indexHistory(
  rows: readonly Observation[],
  valueOf: (o: Observation) => number | null,
  filter?: (o: Observation) => boolean,
): HistoryIndex {
  const byEntity = new Map<string, Map<string, number>>();
  const days = new Set<string>();
  for (const o of rows) {
    if (filter && !filter(o)) continue;
    const v = valueOf(o);
    if (v === null || !Number.isFinite(v)) continue;
    days.add(o.t);
    let m = byEntity.get(o.entityId);
    if (!m) {
      m = new Map();
      byEntity.set(o.entityId, m);
    }
    const prev = m.get(o.t);
    m.set(o.t, prev === undefined ? v : Math.max(prev, v));
  }
  const series = new Map<string, TimePoint[]>();
  for (const [id, m] of byEntity) {
    const pts = [...m.entries()]
      .map(([t, v]) => ({ t, v }))
      .sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
    series.set(id, pts);
  }
  return { series, days: [...days].sort() };
}

/** How many distinct days of history back the engine for a given market. */
export async function snapshotDepth(market?: Market): Promise<number> {
  const rows = await loadRecent(90);
  const days = new Set<string>();
  for (const o of rows) if (!market || o.market === market) days.add(o.t);
  return days.size;
}

/** Total observations on disk, for the transparency panel. */
export async function storeStats(): Promise<{
  observations: number;
  days: number;
  entities: number;
  oldest: string | null;
}> {
  const rows = await loadRecent(90);
  const days = new Set<string>();
  const ents = new Set<string>();
  let oldest: string | null = null;
  for (const o of rows) {
    days.add(o.t);
    ents.add(o.entityId);
    if (oldest === null || o.t < oldest) oldest = o.t;
  }
  return { observations: rows.length, days: days.size, entities: ents.size, oldest };
}
