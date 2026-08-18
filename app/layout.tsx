import type { Metadata, Viewport } from 'next';
import { Suspense } from 'react';
import './globals.css';
import { Nav } from '../components/Nav.tsx';
import { AudioProvider } from '../components/AudioPreview.tsx';

export const metadata: Metadata = {
  title: 'Cusp — trend intelligence for creators',
  description:
    'Find what is about to break, not what already has. Cross-source momentum, diffusion across 27 markets, and an honest read on how long the window stays open.',
};

export const viewport: Viewport = {
  themeColor: '#0a0a0b',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        {/*
          Theme is applied before paint so a light-mode user never sees a dark
          flash. Inline because it must run ahead of hydration; it touches only
          the data-theme attribute.
        */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem('cusp-theme');if(t==='light'||t==='dark')document.documentElement.setAttribute('data-theme',t)}catch(e){}`,
          }}
        />
        <AudioProvider>
          {/*
            Nav reads the market from the query string itself. A layout cannot
            receive searchParams in the App Router, and threading it down from
            every page would duplicate the same lookup on each one.
          */}
          <Suspense fallback={<div style={{ height: 53 }} />}>
            <Nav />
          </Suspense>
          <main className="shell">{children}</main>
          <footer className="shell" style={{ paddingTop: 0 }}>
            <div
              className="flex flex-wrap items-center justify-between gap-3 pt-6 text-[11px]"
              style={{ borderTop: '1px solid var(--line)', color: 'var(--ink-3)' }}
            >
              <span>
                Cusp reads public data from Apple Music, Deezer, Google Trends, Wikimedia and Reddit.
                No private or scraped data, no invented metrics.
              </span>
              <a href="/method" style={{ color: 'var(--ink-2)' }}>
                How the score works →
              </a>
            </div>
          </footer>
        </AudioProvider>
      </body>
    </html>
  );
}
