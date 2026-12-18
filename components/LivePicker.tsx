'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useStage } from '@/lib/stageContext';
import { plural, useT } from '@/lib/i18n';
import { CircleStop } from 'lucide-react';
import { Button, ConfirmDialog, LiveDot, Modal, cx } from './ui';

/** Quick "what is live" switcher for Controller, Maestro and Admin. */
export function LivePicker({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { sessions, parts, events, roomState, resolveQueue, goLive, isFinished, liveSession } = useStage();
  const eventName = (id: string | null) => events.find((e) => e.id === id)?.name;
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const { t } = useT();

  useEffect(() => {
    if (open) setSessionId(roomState.session_id ?? sessions[0]?.id);
  }, [open, roomState.session_id, sessions]);

  const sessionParts = useMemo(
    () => parts.filter((p) => p.session_id === sessionId).sort((a, b) => a.part_number - b.part_number),
    [parts, sessionId]
  );

  return (
    <Modal open={open} onClose={onClose} title={t('Change what’s live')} description={t('Every screen switches immediately.')} size="sm">
      {sessions.length ? (
        <div className="space-y-4">
          <div>
            <label htmlFor="live-sidang" className="block text-sm text-muted mb-1.5">
              Sidang
            </label>
            <select
              id="live-sidang"
              value={sessionId}
              onChange={(e) => setSessionId(e.target.value)}
              className="w-full h-12 rounded-xl bg-bg/50 border border-line px-3 text-base font-semibold focus:outline-none focus:border-brass/70"
            >
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {eventName(s.event_id) ? `${eventName(s.event_id)} · ` : ''}
                  {s.name}
                  {s.id === roomState.session_id ? ` — ${t('live')}` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {sessionParts.map((p) => {
              const count = resolveQueue(p.id).length;
              const live = roomState.part_id === p.id && !isFinished;
              return (
                <button
                  key={p.id}
                  disabled={!count || live}
                  onClick={async () => {
                    await goLive(p.id);
                    onClose();
                  }}
                  className={cx(
                    'rounded-xl border px-4 py-3.5 text-left transition-colors',
                    live ? 'border-songket/60 bg-songket-soft' : 'border-line bg-raised hover:border-brass/60',
                    !count && 'opacity-40'
                  )}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    {p.name}
                    {live && <LiveDot className="ml-auto" />}
                  </div>
                  <div className="text-xs text-muted tabular mt-0.5">
                    {live ? t('Live now') : count ? `${plural(count, '{n} song', '{n} songs')} · ${t('tap to go live')}` : t('No songs')}
                  </div>
                </button>
              );
            })}
          </div>
          <p className="text-xs text-muted">{t('Going live starts the Bahagian from its first song.')}</p>
          {liveSession && (
            <div className="pt-3 border-t border-line flex items-center gap-3">
              <p className="flex-1 text-xs text-muted">{t('Done for today? End the live stage on every screen.')}</p>
              <EndLiveButton onEnded={onClose} />
            </div>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted">{t('There are no Sidang yet. A Maestro creates them on the event page.')}</p>
      )}
    </Modal>
  );
}

/** Ends the live stage from any Bahagian (asks first). For Controller, Maestro and Admin. */
export function EndLiveButton({ size = 'sm', className, onEnded }: { size?: 'sm' | 'md' | 'lg'; className?: string; onEnded?: () => void }) {
  const { liveSession, livePart, isFinished, canSwitchLive, endLive } = useStage();
  const [confirm, setConfirm] = useState(false);
  const { t } = useT();
  if (!canSwitchLive || !liveSession) return null;
  return (
    <>
      <Button size={size} variant="danger" className={className} onClick={() => setConfirm(true)}>
        <CircleStop className={size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4'} /> {t('End live')}
      </Button>
      <ConfirmDialog
        open={confirm}
        title={t('End live for {sidang}?', { sidang: liveSession.name })}
        confirmLabel={t('End live')}
        onCancel={() => setConfirm(false)}
        onConfirm={() => {
          endLive();
          setConfirm(false);
          onEnded?.();
        }}
      >
        <p>
          {livePart && !isFinished
            ? t('{part} stops here and the Bahagian after it will not go live.', { part: livePart.name })
            : t('The Bahagian after this will not go live.')}{' '}
          {t('Every screen goes back to “Nothing is live yet”. You can go live again any time.')}
        </p>
      </ConfirmDialog>
    </>
  );
}
