'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { DEFAULT_MARKET, MARKETS, isMarket } from '../lib/core/markets.ts';

const LINKS = [
  { href: '/', label: 'Radar' },
  { href: '/sounds', label: 'Sounds' },
  { href: '/topics', label: 'Topics' },
  { href: '/communities', label: 'Formats' },
  { href: '/method', label: 'Method' },
  { href: '/sources', label: 'Sources' },
];

/**
 * The market selector is in the header rather than buried in a settings page
 * because it changes the meaning of every number below it: "spread" and
 * "incoming" are defined relative to where the creator's audience is. It belongs
 * next to the data it reframes.
 */
export function Nav() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const raw = params.get('m');
  const market = raw && isMarket(raw) ? raw : DEFAULT_MARKET;
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');

  useEffect(() => {
    const saved = window.localStorage.getItem('cusp-theme');
    if (saved === 'light' || saved === 'dark') {
      setTheme(saved);
      document.documentElement.setAttribute('data-theme', saved);
    }
  }, []);

  const flip = (): void => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    window.localStorage.setItem('cusp-theme', next);
  };

  const changeMarket = (code: string): void => {
    const q = new URLSearchParams(params.toString());
    q.set('m', code);
    router.push(`${pathname}?${q.toString()}`);
  };

  const withMarket = (href: string): string => `${href}?m=${market}`;

  return (
    <header
      className="sticky top-0 z-30"
      style={{ background: 'color-mix(in srgb, var(--plane) 88%, transparent)', backdropFilter: 'blur(8px)' }}
    >
      <div className="shell" style={{ paddingBottom: 0 }}>
        <div
          className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-3"
          style={{ borderBottom: '1px solid var(--line)' }}
        >
          <div className="flex items-center gap-6">
            <Link href={withMarket('/')} className="flex items-center gap-2">
              <Mark />
              <span className="text-[15px] font-semibold tracking-tight" style={{ color: 'var(--ink)' }}>
                Cusp
              </span>
            </Link>
            <nav className="flex items-center gap-1">
              {LINKS.map((l) => {
                const active = l.href === '/' ? pathname === '/' : pathname.startsWith(l.href);
                return (
                  <Link
                    key={l.href}
                    href={withMarket(l.href)}
                    className="rounded-md px-2.5 py-1 text-[12.5px] font-medium transition-colors"
                    style={{
                      color: active ? 'var(--ink)' : 'var(--ink-3)',
                      background: active ? 'var(--surface-2)' : 'transparent',
                    }}
                  >
                    {l.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <label className="eyebrow" htmlFor="market-select">
              Market
            </label>
            <select
              id="market-select"
              value={market}
              onChange={(e) => changeMarket(e.target.value)}
              className="mono rounded-md px-2 py-1 text-[12px]"
              style={{
                background: 'var(--surface)',
                color: 'var(--ink)',
                border: '1px solid var(--line-strong)',
              }}
            >
              {MARKETS.map((m) => (
                <option key={m.code} value={m.code}>
                  {m.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={flip}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              className="rounded-md px-2 py-1 text-[12px]"
              style={{ border: '1px solid var(--line-strong)', color: 'var(--ink-3)' }}
            >
              {theme === 'dark' ? '☾' : '☀'}
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}

/**
 * The mark: a curve with its cusp — the point where a rising line turns.
 * The product's whole argument in one glyph.
 */
function Mark() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden>
      <path
        d="M2 16C5 16 6.2 5 10 5c3.8 0 5 11 8 11"
        fill="none"
        stroke="var(--ink-3)"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <circle cx="10" cy="5" r="2.6" fill="var(--accent)" />
    </svg>
  );
}
