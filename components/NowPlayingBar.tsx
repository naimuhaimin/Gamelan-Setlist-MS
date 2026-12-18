'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronRight, Coffee, Pause, SkipForward } from 'lucide-react';
import { useStage } from '@/lib/stageContext';
import { useT } from '@/lib/i18n';
import { BreakIcon, cx } from './ui';

/** Animated equaliser bars, like a music app's "playing" icon. Still while on hold. */
function Equalizer({ playing, className }: { playing: boolean; className?: string }) {
  return (
    <span className={cx('inline-flex items-end gap-[3px] h-4', className)} aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className={cx('w-[3px] rounded-full bg-current', playing ? 'eq-bar' : 'h-1.5')}
          style={playing ? { animationDelay: `${i * -0.35}s` } : undefined}
        />
      ))}
    </span>
  );
}

/**
 * "Now playing" mini bar above the phone nav (bottom centre on desktop), like a music app.
 * Shown on every page while something is on stage, except where the full live view is already
 * on screen. Tapping it opens /live. Sets --player-h so the chat button, toasts and the page
 * footer make room for it.
 */
export function NowPlayingBar({ stageOnScreen }: { stageOnScreen: boolean }) {
  const {
    stageLive,
    liveSession,
    livePart,
    liveQueue,
    activeIndex,
    activeItem,
    roomState,
    isFinished,
    liveInterlude,
    interludeDone,
    nextPart,
    isCued,
    canControl,
    goNext,
  } = useStage();
  const { t } = useT();
  const pathname = usePathname() || '/';

  const intermission = !!(isFinished && liveInterlude);
  const show = stageLive && !!liveSession && !!livePart && !stageOnScreen && !pathname.startsWith('/live') && (intermission || !!activeItem);

  useEffect(() => {
    const root = document.documentElement;
    if (show) root.style.setProperty('--player-h', '4rem');
    else root.style.removeProperty('--player-h');
    return () => {
      root.style.removeProperty('--player-h');
    };
  }, [show]);

  if (!show || !liveSession || !livePart) return null;

  const paused = !!roomState.is_paused;
  const isBreak = !intermission && !!activeItem?.isBreak;
  const cued = !intermission && !!activeItem && !isBreak && isCued(activeItem.introInstruments);
  const loop = roomState.current_loop_iteration || 1;
  const progress = intermission
    ? liveInterlude!.songs
      ? interludeDone / liveInterlude!.songs
      : 0
    : liveQueue.length
      ? (activeIndex + 1) / liveQueue.length
      : 0;

  const title = intermission ? liveInterlude!.label : activeItem!.song.title;
  const subtitle = intermission
    ? t('Intermission') + (nextPart ? ` · ${t('Up next')}: ${nextPart.name}` : '')
    : `${liveSession.name} · ${livePart.name}`;

  return (
    <div
      className={cx(
        'fixed z-40 left-3 right-3 mx-auto max-w-md bottom-[var(--above-nav)] animate-sheet-up',
        'md:max-w-[26rem] md:bottom-[var(--nav-gap)]'
      )}
    >
      <div
        className={cx(
          'relative h-14 rounded-2xl border glass-panel overflow-hidden flex items-center',
          cued ? 'border-brass/70' : isBreak ? 'border-stop/50' : 'border-line/60'
        )}
      >
        <Link
          href="/live"
          className="flex-1 min-w-0 h-full flex items-center gap-3 pl-2 pr-2"
          aria-label={t('Now playing: {title}. Open the live stage.', { title })}
        >
          {/* Artwork tile */}
          <span
            className={cx(
              'w-10 h-10 shrink-0 rounded-xl grid place-items-center',
              intermission
                ? 'bg-brass-soft text-brass'
                : isBreak
                  ? 'bg-stop-soft text-stop-light'
                  : cued
                    ? 'bg-brass text-brass-ink'
                    : paused
                      ? 'bg-raised text-muted'
                      : 'bg-songket-soft text-songket-light'
            )}
          >
            {intermission ? (
              <Coffee className="w-5 h-5" />
            ) : isBreak ? (
              <BreakIcon className="w-5 h-5" />
            ) : paused ? (
              <Pause className="w-5 h-5" />
            ) : (
              <Equalizer playing />
            )}
          </span>

          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className="truncate font-semibold text-[15px] leading-tight text-ink">{title}</span>
              {cued && (
                <span className="shrink-0 rounded-md bg-brass px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-brass-ink">
                  {t('Your cue')}
                </span>
              )}
            </span>
            <span className="block truncate text-xs text-muted leading-tight mt-0.5">
              {paused && !intermission ? `${t('ON HOLD')} · ` : ''}
              {subtitle}
            </span>
          </span>

          {!intermission && !isBreak && activeItem && (
            <span className="shrink-0 text-right leading-none tabular">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-muted block">{t('Loop')}</span>
              <span className="text-sm font-bold text-brass">
                {loop}
                <span className="text-muted font-medium">/{activeItem.loopCount}</span>
              </span>
            </span>
          )}
          {!canControl && <ChevronRight className="w-4 h-4 shrink-0 text-faint" />}
        </Link>

        {canControl && !intermission && (
          <button
            type="button"
            onClick={goNext}
            aria-label={t('Next')}
            title={t('Next')}
            className="shrink-0 w-11 h-11 mr-1.5 rounded-xl grid place-items-center text-ink hover:bg-raised active:scale-90 transition-[transform,background-color] duration-300 ease-fluid"
          >
            <SkipForward className="w-5 h-5" />
          </button>
        )}

        {/* Progress through the setlist (or the intermission songs) */}
        <span className="absolute left-3 right-3 bottom-0 h-[2px] rounded-full bg-line/60" aria-hidden="true">
          <span
            className={cx('block h-full rounded-full transition-[width] duration-500 ease-fluid', isBreak ? 'bg-stop' : 'bg-brass')}
            style={{ width: `${Math.round(progress * 100)}%` }}
          />
        </span>
      </div>
    </div>
  );
}
