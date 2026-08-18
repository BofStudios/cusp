/**
 * Cusp — the network layer.
 *
 * Every byte this product shows comes from a public endpoint that owes us
 * nothing: no SLA, no versioning, no warning before a schema change. So the
 * rules here are defensive by default.
 *
 *   1. Nothing hangs forever. Every request carries a timeout.
 *   2. A dead source degrades the page, it never breaks it.
 *   3. Stale data beats no data — but the UI is always told which it got.
 *   4. We cache aggressively, because hammering a free endpoint is how it
 *      stops being free for everyone.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const CACHE_DIR = path.join(process.cwd(), 'data', 'cache');

/** Identify ourselves honestly — several of these APIs ask for it. */
const USER_AGENT =
  'Cusp/0.1 (trend intelligence for creators; contact via app repository)';

export interface FetchOutcome<T> {
  value: T;
  /** True when served from disk rather than the network. */
  cached: boolean;
  /** Age of the served data in ms. 0 for a fresh network hit. */
  ageMs: number;
  latencyMs: number;
  /** Set when the network failed and we fell back to stale cache. */
  degraded?: string;
}

interface CacheEnvelope {
  fetchedAt: number;
  url: string;
  body: string;
}

const cachePath = (key: string): string =>
  path.join(CACHE_DIR, `${key.replace(/[^a-z0-9._-]/gi, '_')}.json`);

async function readCache(key: string): Promise<CacheEnvelope | null> {
  try {
    const raw = await fs.readFile(cachePath(key), 'utf8');
    const env = JSON.parse(raw) as CacheEnvelope;
    return typeof env.body === 'string' ? env : null;
  } catch {
    return null;
  }
}

async function writeCache(key: string, env: CacheEnvelope): Promise<void> {
  try {
    await fs.mkdir(CACHE_DIR, { recursive: true });
    // Write-then-rename so a crashed process cannot leave a half-written file
    // that later parses as valid JSON.
    const tmp = `${cachePath(key)}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(env), 'utf8');
    await fs.rename(tmp, cachePath(key));
  } catch {
    // A read-only or full disk must not take the app down.
  }
}

export interface FetchTextOptions {
  /** Stable cache key. Include every parameter that changes the response. */
  key: string;
  url: string;
  ttlMs: number;
  timeoutMs?: number;
  headers?: Record<string, string>;
  /** Retries on network error or 5xx. Default 2. */
  retries?: number;
}

/**
 * Fetch text with disk caching, retry-with-backoff, and stale-on-error.
 *
 * The stale-on-error path is the important one: when Deezer has a bad minute,
 * a creator opening the dashboard should see yesterday data clearly labelled as
 * such, not an error page.
 */
export async function fetchText(opts: FetchTextOptions): Promise<FetchOutcome<string>> {
  const { key, url, ttlMs, timeoutMs = 12_000, headers = {}, retries = 2 } = opts;
  const started = Date.now();

  const cached = await readCache(key);
  if (cached && Date.now() - cached.fetchedAt < ttlMs) {
    return {
      value: cached.body,
      cached: true,
      ageMs: Date.now() - cached.fetchedAt,
      latencyMs: Date.now() - started,
    };
  }

  let lastError = '';
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) {
      // Exponential backoff with jitter, so parallel sources do not retry in lockstep.
      const wait = 300 * 2 ** (attempt - 1) + Math.random() * 200;
      await new Promise((r) => setTimeout(r, wait));
    }
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        signal: ac.signal,
        redirect: 'follow',
        headers: { 'user-agent': USER_AGENT, accept: '*/*', ...headers },
      });
      clearTimeout(timer);
      if (!res.ok) {
        lastError = `HTTP ${res.status}`;
        // 4xx is our fault or a dead endpoint; retrying will not help.
        if (res.status < 500 && res.status !== 429) break;
        continue;
      }
      const body = await res.text();
      if (body.length === 0) {
        lastError = 'empty body';
        continue;
      }
      await writeCache(key, { fetchedAt: Date.now(), url, body });
      return { value: body, cached: false, ageMs: 0, latencyMs: Date.now() - started };
    } catch (err) {
      clearTimeout(timer);
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  // Network is down but we have something on disk: serve it, flagged.
  if (cached) {
    return {
      value: cached.body,
      cached: true,
      ageMs: Date.now() - cached.fetchedAt,
      latencyMs: Date.now() - started,
      degraded: lastError,
    };
  }
  throw new Error(`${key}: ${lastError || 'unknown fetch failure'}`);
}

/** JSON convenience wrapper. Parse errors are treated as source failures. */
export async function fetchJson<T>(opts: FetchTextOptions): Promise<FetchOutcome<T>> {
  const out = await fetchText(opts);
  try {
    return { ...out, value: JSON.parse(out.value) as T };
  } catch {
    throw new Error(`${opts.key}: response was not valid JSON`);
  }
}

/**
 * Cap how long a source may take, whatever it is doing internally.
 *
 * Per-request timeouts are not enough: an adapter that makes several sequential
 * calls — Reddit, throttled to respect its rate limit — can stay well inside
 * every individual timeout and still take twenty seconds in total. The page has
 * a budget; a slow source spends its share of it and then yields whatever it
 * has, rather than holding the render hostage.
 *
 * The underlying work is not cancelled. It keeps running and populates the disk
 * cache, so the source it could not serve this time is warm for the next.
 */
export async function withBudget<T>(work: Promise<T>, ms: number, fallback: () => T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const guard = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback()), ms);
  });
  try {
    return await Promise.race([work, guard]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Run source fetches concurrently without letting one failure sink the batch.
 * Returns results in input order, with failures as `null`.
 */
export async function gather<T>(
  tasks: readonly (() => Promise<T>)[],
): Promise<(T | { error: string })[]> {
  const settled = await Promise.allSettled(tasks.map((t) => t()));
  return settled.map((s) =>
    s.status === 'fulfilled'
      ? s.value
      : { error: s.reason instanceof Error ? s.reason.message : String(s.reason) },
  );
}

export function isError<T>(x: T | { error: string }): x is { error: string } {
  return typeof x === 'object' && x !== null && 'error' in x;
}
