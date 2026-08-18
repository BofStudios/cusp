'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * 30-second preview playback.
 *
 * A single shared <audio> element rather than one per row. With sixty rows on
 * screen, per-row elements would mean sixty media resources, and the browser
 * would let two of them play at once the first time a user clicked quickly —
 * one element makes "only one thing plays" structural instead of something the
 * UI has to police.
 *
 * Audio never autoplays. This is a tool people use in an office, and a page that
 * makes noise on load is a page they close.
 */

interface PlayerState {
  playingId: string | null;
  toggle: (id: string, url: string) => void;
}

const Ctx = createContext<PlayerState>({ playingId: null, toggle: () => {} });

export function AudioProvider({ children }: { children: ReactNode }) {
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const a = new Audio();
    a.preload = 'none';
    a.volume = 0.7;
    a.addEventListener('ended', () => setPlayingId(null));
    a.addEventListener('error', () => setPlayingId(null));
    audioRef.current = a;
    return () => {
      a.pause();
      a.src = '';
      audioRef.current = null;
    };
  }, []);

  const toggle = (id: string, url: string): void => {
    const a = audioRef.current;
    if (!a) return;
    if (playingId === id) {
      a.pause();
      setPlayingId(null);
      return;
    }
    a.pause();
    a.src = url;
    void a
      .play()
      .then(() => setPlayingId(id))
      .catch(() => setPlayingId(null));
  };

  return <Ctx.Provider value={{ playingId, toggle }}>{children}</Ctx.Provider>;
}

export function PlayButton({
  id,
  url,
  title,
  size = 30,
}: {
  id: string;
  url?: string;
  title: string;
  size?: number;
}) {
  const { playingId, toggle } = useContext(Ctx);
  const playing = playingId === id;

  if (!url) {
    return (
      <span
        title="No preview available from any source for this track"
        className="flex items-center justify-center rounded-full"
        style={{
          width: size,
          height: size,
          border: '1px dashed var(--line-strong)',
          color: 'var(--ink-3)',
          fontSize: 10,
          flexShrink: 0,
        }}
        aria-hidden
      >
        —
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={() => toggle(id, url)}
      aria-label={playing ? `Pause preview of ${title}` : `Play 30-second preview of ${title}`}
      className="flex items-center justify-center rounded-full transition-colors"
      style={{
        width: size,
        height: size,
        flexShrink: 0,
        background: playing ? 'var(--accent)' : 'transparent',
        border: `1px solid ${playing ? 'var(--accent)' : 'var(--line-strong)'}`,
        color: playing ? '#141405' : 'var(--ink-2)',
        cursor: 'pointer',
      }}
    >
      <svg width="10" height="11" viewBox="0 0 10 11" fill="currentColor" aria-hidden>
        {playing ? (
          <>
            <rect x="1" y="1" width="3" height="9" rx="1" />
            <rect x="6" y="1" width="3" height="9" rx="1" />
          </>
        ) : (
          <path d="M1 1.2c0-.5.5-.8.9-.5l7 4.3c.4.2.4.8 0 1l-7 4.3c-.4.3-.9 0-.9-.5V1.2z" />
        )}
      </svg>
    </button>
  );
}
