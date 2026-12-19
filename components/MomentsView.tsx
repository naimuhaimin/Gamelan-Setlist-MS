'use client';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ChevronLeft, ChevronRight, Heart, ImagePlus, Images, MapPin, MessageCircle, MoreHorizontal, Pencil, Plus, Search, Send, Trash2, X } from 'lucide-react';
import type { ConvoEvent, Moment, MomentComment } from '@/types';
import { useStage } from '@/lib/stageContext';
import { plural, useT } from '@/lib/i18n';
import { useMoments } from '@/lib/useMoments';
import { useMomentSocial } from '@/lib/useMomentSocial';
import { supabase } from '@/lib/supabaseClient';
import { looksLikePhoto, shrinkPhoto } from '@/lib/image';
import * as api from '@/lib/supabaseService';
import { Button, Card, ConfirmDialog, EmptyState, Field, FilterPill, IconButton, Input, Modal, cx } from './ui';
import { byLatestEnded, formatDate, formatDateRange, todayKey } from './Cards';

const DEVICE_KEY = 'gamelan_device_id';
const NAME_KEY = 'anjung_chat_name'; // the same name people use in chat
const MAX_PHOTOS = 10;
const CAPTION_MAX = 2200;

const readLocal = (key: string) => {
  try {
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
};
const writeLocal = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
};
const deviceId = () => {
  let id = readLocal(DEVICE_KEY);
  if (!id) {
    id = `dev-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
    writeLocal(DEVICE_KEY, id);
  }
  return id;
};

/** "5 min ago", "2 days ago"… in the app's language; a date after a week. */
function useTimeAgo() {
  const { lang } = useT();
  return useCallback(
    (iso: string) => {
      const locale = lang === 'ms' ? 'ms-MY' : 'en-GB';
      const secs = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
      const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' });
      if (secs < 60) return rtf.format(0, 'second');
      if (secs < 3600) return rtf.format(-Math.floor(secs / 60), 'minute');
      if (secs < 86400) return rtf.format(-Math.floor(secs / 3600), 'hour');
      if (secs < 7 * 86400) return rtf.format(-Math.floor(secs / 86400), 'day');
      return new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
    },
    [lang]
  );
}

/** Local YYYY-MM-DD of a timestamp. */
const dayOf = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** "2h ago" for a post shared on the day it happened; the day itself ("12 Dec 2026") for one shared later. */
function useWhen() {
  const ago = useTimeAgo();
  const { lang } = useT();
  return useCallback(
    (m: Pick<Moment, 'happened_on' | 'created_at'>) =>
      !m.happened_on || m.happened_on >= dayOf(m.created_at)
        ? ago(m.created_at)
        : new Date(m.happened_on + 'T00:00').toLocaleDateString(lang === 'ms' ? 'ms-MY' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
    [ago, lang]
  );
}

const happeningToday = (e: ConvoEvent, today: string) => !!e.start_date && e.start_date <= today && (e.end_date || e.start_date) >= today;

// ------------------------------------------------------------------------------------------------
// Photo carousel (swipe on phones, arrows on desktop)
// ------------------------------------------------------------------------------------------------

function PhotoCarousel({ photos, aspect, alt }: { photos: string[]; aspect: number; alt: string }) {
  const { t } = useT();
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const many = photos.length > 1;

  const onScroll = () => {
    const el = track.current;
    if (el) setIndex(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
  };
  const go = (i: number) => {
    const el = track.current;
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' });
  };

  return (
    <div className="relative group">
      <div
        ref={track}
        onScroll={many ? onScroll : undefined}
        data-no-swipe
        className={cx(
          'flex bg-black/40 sm:rounded-[4px] sm:ring-1 sm:ring-line/60',
          many ? 'overflow-x-auto snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden' : 'overflow-hidden'
        )}
        style={{ aspectRatio: String(aspect) }}
      >
        {photos.map((p, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={p}
            src={api.momentPhotoUrl(p)}
            alt={many ? `${alt} (${i + 1}/${photos.length})` : alt}
            loading="lazy"
            decoding="async"
            draggable={false}
            className="w-full h-full shrink-0 snap-center object-cover"
          />
        ))}
      </div>

      {many && (
        <>
          <span className="absolute top-3 right-3 rounded-full bg-black/55 text-white text-xs font-semibold px-2 py-0.5 tabular backdrop-blur-sm">
            {index + 1}/{photos.length}
          </span>
          {index > 0 && (
            <button
              type="button"
              onClick={() => go(index - 1)}
              aria-label={t('Previous photo')}
              className="hidden md:grid absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/85 text-black place-items-center opacity-0 group-hover:opacity-100 transition-opacity"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}
          {index < photos.length - 1 && (
            <button
              type="button"
              onClick={() => go(index + 1)}
              aria-label={t('Next photo')}
              className="hidden md:grid absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/85 text-black place-items-center opacity-0 group-hover:opacity-100 transition-opacity"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          )}
        </>
      )}
      {many && (
        <div className="flex justify-center gap-1.5 pt-2.5" aria-hidden="true">
          {photos.map((p, i) => (
            <span
              key={p}
              className={cx('h-1.5 rounded-full transition-all duration-300 ease-fluid', i === index ? 'w-4 bg-brass' : 'w-1.5 bg-line-strong')}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------
// Caption: three lines, "more" expands it in place
// ------------------------------------------------------------------------------------------------

function Caption({ author, text }: { author: string; text: string }) {
  const { t } = useT();
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [clamped, setClamped] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (el && !open) setClamped(el.scrollHeight > el.clientHeight + 1);
  }, [text, open]);

  if (!text) return null;
  return (
    <div className="px-3 sm:px-0 pt-2 text-[15px] leading-snug">
      <p ref={ref} className={cx('whitespace-pre-line break-words', !open && 'line-clamp-3')}>
        <span className="font-semibold mr-1.5">{author}</span>
        {text}
      </p>
      {clamped && !open && (
        <button type="button" onClick={() => setOpen(true)} className="text-muted text-sm mt-0.5 hover:text-ink">
          {t('more')}
        </button>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------
// One post
// ------------------------------------------------------------------------------------------------

function MomentCard({
  m,
  tagged,
  canEdit,
  canDelete,
  onEdit,
  onDelete,
  social,
}: {
  m: Moment;
  tagged: ConvoEvent[];
  canEdit: boolean;
  canDelete: boolean;
  onEdit: () => void;
  onDelete: () => void;
  /** Likes and comments; left out until their tables exist. */
  social?: { likes: number; liked: boolean; comments: number; onLike: (like?: boolean) => void; onComments: () => void };
}) {
  const { t } = useT();
  const when = useWhen();
  const [burst, setBurst] = useState(0);
  const likeFromPhoto = () => {
    if (!social) return;
    social.onLike(true);
    setBurst(Date.now());
  };
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState(false);

  return (
    <article className="pb-2">
      <div className="flex items-center gap-3 px-3 sm:px-0 py-2.5">
        <span className="w-8 h-8 text-sm rounded-full shrink-0 grid place-items-center bg-brass-soft text-brass font-bold ring-1 ring-brass/30">
          {m.author.trim().charAt(0).toUpperCase() || '?'}
        </span>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="flex items-baseline gap-1.5 min-w-0">
            <span className="font-semibold truncate">{m.author}</span>
            <span className="text-xs text-muted shrink-0">· {when(m)}</span>
          </div>
          {tagged.length > 0 && (
            <div className="flex items-start gap-1 mt-0.5 text-xs text-muted">
              <MapPin className="w-3.5 h-3.5 shrink-0 text-brass" />
              <span className="min-w-0 line-clamp-2">
                {tagged.map((e, i) => (
                  <React.Fragment key={e.id}>
                    {i > 0 && <span className="text-faint"> · </span>}
                    <Link href={`/konvo/${encodeURIComponent(e.id)}`} className="hover:text-ink hover:underline">
                      {e.name}
                    </Link>
                  </React.Fragment>
                ))}
              </span>
            </div>
          )}
        </div>
        {(canEdit || canDelete) && (
          <div className="relative">
            <IconButton label={t('More options')} size="sm" onClick={() => setMenu((v) => !v)}>
              <MoreHorizontal className="w-5 h-5" />
            </IconButton>
            {menu && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} />
                <div className="absolute right-0 top-9 z-20 min-w-[10rem] rounded-xl border border-line/60 glass-panel p-1 animate-fade-in">
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenu(false);
                        onEdit();
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-ink hover:bg-raised"
                    >
                      <Pencil className="w-4 h-4" /> {t('Edit post')}
                    </button>
                  )}
                  {canDelete && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenu(false);
                      setConfirm(true);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-danger hover:bg-raised"
                  >
                    <Trash2 className="w-4 h-4" /> {t('Delete post')}
                  </button>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      <div className="relative" onDoubleClick={likeFromPhoto}>
        <PhotoCarousel photos={m.photos} aspect={m.aspect} alt={m.caption ? m.caption.slice(0, 120) : t('Photo by {name}', { name: m.author })} />
        {burst > 0 && (
          <span key={burst} className="heart-pop pointer-events-none absolute inset-0 grid place-items-center" aria-hidden="true">
            <Heart className="w-24 h-24 fill-white text-white drop-shadow-lg" />
          </span>
        )}
      </div>

      {social && (
        <div className="px-3 sm:px-0">
          <div className="flex items-center -ml-2 -mt-1">
            <button
              type="button"
              onClick={() => social.onLike()}
              aria-pressed={social.liked}
              aria-label={social.liked ? t('Unlike') : t('Like')}
              className="w-10 h-10 grid place-items-center rounded-full active:scale-90 transition-transform duration-200 ease-fluid [touch-action:manipulation]"
            >
              <Heart className={cx('w-6 h-6 transition-colors', social.liked ? 'fill-songket text-songket' : 'text-ink')} />
            </button>
            <button
              type="button"
              onClick={social.onComments}
              aria-label={t('Comments')}
              className="w-10 h-10 grid place-items-center rounded-full active:scale-90 transition-transform duration-200 ease-fluid [touch-action:manipulation]"
            >
              <MessageCircle className="w-6 h-6 -scale-x-100" />
            </button>
          </div>
          {social.likes > 0 && <p className="text-sm font-semibold tabular">{plural(social.likes, '{n} like', '{n} likes')}</p>}
        </div>
      )}
      <Caption author={m.author} text={m.caption} />
      {social && (
        <button type="button" onClick={social.onComments} className="block px-3 sm:px-0 pt-1 text-sm text-muted hover:text-ink">
          {social.comments === 0
            ? t('Add a comment…')
            : social.comments === 1
              ? t('View 1 comment')
              : t('View all {n} comments', { n: social.comments })}
        </button>
      )}

      <ConfirmDialog
        open={confirm}
        title={t('Delete this post?')}
        confirmLabel={t('Delete')}
        onCancel={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          onDelete();
        }}
      >
        <p>{t('The photos and caption are removed for everyone.')}</p>
      </ConfirmDialog>
    </article>
  );
}

// ------------------------------------------------------------------------------------------------
// New post
// ------------------------------------------------------------------------------------------------

type Picked = { id: string; file: File; url: string };

const SUGGEST = 4;
const MATCHES = 6;
const dayNum = (d: string) => Math.round(Date.parse(d + 'T00:00Z') / 86400000);
/** Days between `day` and the event (0 while it runs); undated events sort last. */
const distance = (e: ConvoEvent, day: string) => {
  if (!e.start_date) return Infinity;
  const d = dayNum(day);
  const s = dayNum(e.start_date);
  const end = dayNum(e.end_date && e.end_date > e.start_date ? e.end_date : e.start_date);
  return d < s ? s - d : d > end ? d - end : 0;
};

/**
 * Event tags for a post. The picked events show as chips; the rest are found by typing, so the
 * list stays short however many events there are. With nothing typed it suggests the events
 * closest to the post's date.
 */
function EventTagPicker({
  events,
  selected,
  day,
  onToggle,
  disabled,
}: {
  events: ConvoEvent[];
  selected: string[];
  day: string;
  onToggle: (id: string) => void;
  disabled?: boolean;
}) {
  const { t } = useT();
  const [q, setQ] = useState('');
  const byId = useMemo(() => new Map(events.map((e) => [e.id, e])), [events]);
  const picked = selected.map((id) => byId.get(id)).filter((e): e is ConvoEvent => !!e);
  const query = q.trim().toLowerCase();

  const { list, more } = useMemo(() => {
    const rest = events.filter((e) => !selected.includes(e.id));
    if (!query) {
      const near = [...rest].sort((a, b) => distance(a, day) - distance(b, day) || byLatestEnded(a, b));
      return { list: near.slice(0, SUGGEST), more: 0 };
    }
    const hits = rest.filter((e) => `${e.name} ${e.venue ?? ''}`.toLowerCase().includes(query));
    return { list: hits.slice(0, MATCHES), more: Math.max(0, hits.length - MATCHES) };
  }, [events, selected, query, day]);

  const add = (id: string) => {
    onToggle(id);
    setQ('');
  };

  return (
    <div className="space-y-2">
      {picked.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label={t('Tagged events')}>
          {picked.map((e) => (
            <span key={e.id} className="inline-flex items-center max-w-full h-8 pl-3 pr-1 rounded-full bg-brass-soft border border-brass/50 text-brass text-sm font-medium">
              <span className="truncate">{e.name}</span>
              <button
                type="button"
                onClick={() => onToggle(e.id)}
                disabled={disabled}
                aria-label={t('Remove {name}', { name: e.name })}
                className="ml-0.5 w-6 h-6 shrink-0 grid place-items-center rounded-full hover:bg-brass/15 [touch-action:manipulation]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="relative">
        <Search className="w-4 h-4 text-faint absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (query && list[0]) add(list[0].id);
            }
          }}
          placeholder={t('Search {n} events', { n: events.length })}
          aria-label={t('Search events')}
          className="pl-9"
          disabled={disabled}
        />
      </div>

      {list.length > 0 ? (
        <div className="rounded-xl border border-line overflow-hidden">
          {!query && <p className="px-3 pt-2 pb-1 text-[11px] uppercase tracking-wide text-faint">{t('Around this date')}</p>}
          <ul role="listbox" aria-label={t('Events')}>
            {list.map((e) => (
              <li key={e.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={false}
                  onClick={() => add(e.id)}
                  disabled={disabled}
                  className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-raised/70 transition-colors [touch-action:manipulation]"
                >
                  <Plus className="w-4 h-4 shrink-0 text-brass" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{e.name}</span>
                    {e.start_date && <span className="block truncate text-xs text-muted">{formatDateRange(e.start_date, e.end_date)}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {more > 0 && <p className="px-3 py-1.5 text-xs text-muted border-t border-line">{plural(more, '{n} more. Keep typing to narrow it down.', '{n} more. Keep typing to narrow it down.')}</p>}
        </div>
      ) : query ? (
        <p className="text-xs text-muted px-1">{t('No events match “{q}”.', { q: q.trim() })}</p>
      ) : null}
    </div>
  );
}

function MomentComposer({
  open,
  onClose,
  onPosted,
  presetEvent,
  editing,
}: {
  open: boolean;
  onClose: () => void;
  onPosted: (m: Moment) => void;
  presetEvent?: string;
  /** Edit this post instead of making a new one (caption, events, date and name; photos stay). */
  editing?: Moment | null;
}) {
  const { events, notify } = useStage();
  const { t } = useT();
  const [picked, setPicked] = useState<Picked[]>([]);
  const [caption, setCaption] = useState('');
  const [name, setName] = useState('');
  const [eventIds, setEventIds] = useState<string[]>([]);
  const [day, setDay] = useState(todayKey());
  const [tagsTouched, setTagsTouched] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const eventOptions = useMemo(() => [...events].sort(byLatestEnded), [events]);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setName(editing.author);
      setCaption(editing.caption);
      setDay(editing.happened_on);
      setEventIds(editing.event_ids);
      setTagsTouched(true);
      return;
    }
    setName(readLocal(NAME_KEY));
    const today = todayKey();
    setDay(today);
    setTagsTouched(!!presetEvent);
    setEventIds(presetEvent ? [presetEvent] : events.filter((e) => happeningToday(e, today)).map((e) => e.id));
  }, [open, presetEvent, events, editing]);

  // Changing the date re-picks the events on that day, until the tags are changed by hand
  const changeDay = (v: string) => {
    const d = v && v <= todayKey() ? v : todayKey();
    setDay(d);
    if (!tagsTouched) setEventIds(events.filter((e) => happeningToday(e, d)).map((e) => e.id));
  };

  const toggleEvent = (id: string) => {
    setTagsTouched(true);
    setEventIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const reset = () => {
    picked.forEach((p) => URL.revokeObjectURL(p.url));
    setPicked([]);
    setCaption('');
    setBusy(null);
  };
  const close = () => {
    if (busy) return;
    reset();
    onClose();
  };

  const add = (files: FileList | null) => {
    if (!files) return;
    const room = MAX_PHOTOS - picked.length;
    const all = Array.from(files);
    const list = all.filter(looksLikePhoto);
    if (list.length < all.length) notify(t('Only photos can be posted. Skipped {n} other file(s).', { n: all.length - list.length }), 'info');
    if (list.length > room) notify(t('Up to {n} photos per post.', { n: MAX_PHOTOS }), 'info');
    setPicked((prev) => [
      ...prev,
      ...list.slice(0, room).map((file) => ({ id: Math.random().toString(36).slice(2), file, url: URL.createObjectURL(file) })),
    ]);
  };
  const remove = (id: string) =>
    setPicked((prev) => {
      const p = prev.find((x) => x.id === id);
      if (p) URL.revokeObjectURL(p.url);
      return prev.filter((x) => x.id !== id);
    });

  const save = async () => {
    const author = name.trim();
    if (!editing || !author) return;
    setBusy(t('Saving…'));
    const updates = {
      author,
      caption: caption.trim().slice(0, CAPTION_MAX),
      event_ids: eventOptions.filter((e) => eventIds.includes(e.id)).map((e) => e.id),
      happened_on: day,
    };
    try {
      await api.updateMoment(editing.id, updates);
      onPosted({ ...editing, ...updates });
      notify(t('Saved'), 'success');
      reset();
      onClose();
    } catch (err) {
      setBusy(null);
      notify((err as Error).message || t('Couldn’t save. Try again.'), 'error');
    }
  };

  const post = async () => {
    const author = name.trim();
    if (!picked.length || !author) return;
    writeLocal(NAME_KEY, author);
    const uploaded: string[] = [];
    let aspect = 1;
    try {
      for (let i = 0; i < picked.length; i++) {
        setBusy(t('Uploading {n} of {total}…', { n: i + 1, total: picked.length }));
        let shrunk;
        try {
          shrunk = await shrinkPhoto(picked[i].file);
        } catch (e) {
          throw new Error(
            (e as Error).message === 'heic'
              ? t('“{file}” is a HEIC photo this browser can’t open. On iPhone, share it from Photos, or set Camera → Formats → Most Compatible.', { file: picked[i].file.name })
              : t('“{file}” can’t be read on this phone. Try a JPEG or PNG.', { file: picked[i].file.name })
          );
        }
        if (i === 0) aspect = Math.min(1.91, Math.max(0.8, shrunk.width / shrunk.height));
        uploaded.push(await api.uploadMomentPhoto(shrunk.blob));
      }
      setBusy(t('Posting…'));
      const m: Moment = {
        id: api.newId('moment'),
        author,
        device_id: deviceId(),
        caption: caption.trim().slice(0, CAPTION_MAX),
        event_ids: eventOptions.filter((e) => eventIds.includes(e.id)).map((e) => e.id),
        photos: uploaded,
        aspect: Math.round(aspect * 1000) / 1000,
        happened_on: day,
        created_at: new Date().toISOString(),
      };
      const { created_at: _c, ...row } = m;
      await api.insertMoment(row);
      onPosted(m);
      notify(t('Posted'), 'success');
      reset();
      onClose();
    } catch (err) {
      api.removeMomentPhotos(uploaded).catch(() => undefined);
      setBusy(null);
      notify((err as Error).message || t('Couldn’t post. Try again.'), 'error');
    }
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={editing ? t('Edit post') : t('New moment')}
      size="md"
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={!!busy}>
            {t('Cancel')}
          </Button>
          <Button variant="primary" onClick={editing ? save : post} disabled={!!busy || (!editing && !picked.length) || !name.trim()}>
            {busy ?? (editing ? t('Save') : t('Post'))}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <input
          ref={inputRef}
          type="file"
          accept="image/*,.jpg,.jpeg,.jfif,.png,.webp,.heic,.heif"
          multiple
          className="hidden"
          onChange={(e) => {
            add(e.target.files);
            e.target.value = '';
          }}
        />
        {editing ? (
          <div>
            <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1 scrollbar-thin" data-no-swipe>
              {editing.photos.map((p, i) => (
                <div key={p} className="relative w-20 h-20 shrink-0 rounded-xl overflow-hidden border border-line bg-raised">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={api.momentPhotoUrl(p)} alt="" className="w-full h-full object-cover" />
                  {i === 0 && (
                    <span className="absolute left-1 bottom-1 rounded-md bg-black/60 text-white text-[10px] font-semibold px-1.5 py-px">{t('Cover')}</span>
                  )}
                </div>
              ))}
            </div>
            <p className="text-xs text-muted mt-1.5">{t('Photos stay as posted. To change them, delete the post and share it again.')}</p>
          </div>
        ) : picked.length ? (
          <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1 scrollbar-thin" data-no-swipe>
            {picked.map((p, i) => (
              <div key={p.id} className="relative w-24 h-24 shrink-0 rounded-xl overflow-hidden border border-line bg-raised">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt="" className="w-full h-full object-cover" />
                {i === 0 && (
                  <span className="absolute left-1 bottom-1 rounded-md bg-black/60 text-white text-[10px] font-semibold px-1.5 py-px">{t('Cover')}</span>
                )}
                {!busy && (
                  <button
                    type="button"
                    onClick={() => remove(p.id)}
                    aria-label={t('Remove photo')}
                    className="absolute right-1 top-1 w-6 h-6 rounded-full bg-black/65 text-white grid place-items-center"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
            {picked.length < MAX_PHOTOS && !busy && (
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="w-24 h-24 shrink-0 rounded-xl border border-dashed border-line-strong text-muted hover:text-ink hover:border-brass/60 grid place-items-center"
                aria-label={t('Add more photos')}
              >
                <Plus className="w-6 h-6" />
              </button>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="w-full aspect-[16/9] rounded-2xl border border-dashed border-line-strong text-muted hover:text-ink hover:border-brass/60 flex flex-col items-center justify-center gap-2"
          >
            <ImagePlus className="w-9 h-9" />
            <span className="font-medium">{t('Choose photos')}</span>
            <span className="text-xs text-faint">{t('Up to {n} photos per post.', { n: MAX_PHOTOS })}</span>
          </button>
        )}

        <Field label={t('Caption')} htmlFor="moment-caption" hint={`${caption.length}/${CAPTION_MAX}`}>
          <textarea
            id="moment-caption"
            value={caption}
            maxLength={CAPTION_MAX}
            onChange={(e) => setCaption(e.target.value)}
            rows={3}
            placeholder={t('Write a caption…')}
            className="w-full rounded-xl bg-bg/50 border border-line px-3.5 py-2.5 text-base placeholder:text-faint focus:outline-none focus:border-brass/70 resize-y"
          />
        </Field>

        <Field
          label={t('Date')}
          htmlFor="moment-date"
          hint={day === todayKey() ? t('Today. Pick an earlier day for photos you’re sharing later.') : formatDate(day)}
        >
          <Input id="moment-date" type="date" value={day} max={todayKey()} onChange={(e) => changeDay(e.target.value)} disabled={!!busy} />
        </Field>

        <div>
          <div className="flex items-baseline justify-between gap-2 mb-1.5">
            <span className="text-sm font-medium">{t('Events')}</span>
            {eventIds.length > 0 && (
              <button type="button" onClick={() => { setTagsTouched(true); setEventIds([]); }} className="text-xs text-muted hover:text-ink" disabled={!!busy}>
                {t('Clear')}
              </button>
            )}
          </div>
          {eventOptions.length ? (
            <EventTagPicker events={eventOptions} selected={eventIds} day={day} onToggle={toggleEvent} disabled={!!busy} />
          ) : null}
          <p className="text-xs text-muted mt-1.5">
            {eventIds.length
              ? plural(eventIds.length, 'Tagged in {n} event', 'Tagged in {n} events')
              : t('No event picked: this is a team moment. Add every event the photos are from.')}
          </p>
        </div>

        <Field label={t('Your name')} htmlFor="moment-name">
          <Input id="moment-name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder={t('Shown on your post')} />
        </Field>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------------------------------------
// Comments on a post (bottom sheet on phones)
// ------------------------------------------------------------------------------------------------

const COMMENT_MAX = 500;

function MomentComments({ moment, onClose }: { moment: Moment | null; onClose: () => void }) {
  const { isManager, notify } = useStage();
  const { t } = useT();
  const ago = useTimeAgo();
  const [list, setList] = useState<MomentComment[] | null>(null);
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [needName, setNeedName] = useState(false);
  const [sending, setSending] = useState(false);
  const [me, setMe] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const id = moment?.id;

  useEffect(() => {
    if (!id) return;
    setList(null);
    setText('');
    const saved = readLocal(NAME_KEY);
    setName(saved);
    setNeedName(!saved);
    setMe(deviceId());
    let alive = true;
    api
      .fetchMomentComments(id)
      .then((c) => alive && setList(c))
      .catch(() => alive && setList([]));
    if (!supabase) return () => void (alive = false);
    const client = supabase;
    const channel = client
      .channel(`moment_comments_${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'moment_comments', filter: `moment_id=eq.${id}` }, (p) => {
        const c = p.new as MomentComment;
        setList((prev) => (prev && !prev.some((x) => x.id === c.id) ? [...prev, c] : prev));
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'moment_comments' }, (p) => {
        const gone = (p.old as { id?: string }).id;
        if (gone) setList((prev) => prev?.filter((x) => x.id !== gone) ?? prev);
      })
      .subscribe();
    return () => {
      alive = false;
      client.removeChannel(channel);
    };
  }, [id]);

  useEffect(() => {
    if (list?.length) endRef.current?.scrollIntoView({ block: 'end' });
  }, [list?.length]);

  const send = async () => {
    const body = text.trim().slice(0, COMMENT_MAX);
    const author = name.trim().slice(0, 40);
    if (!id || !body || !author || sending) return;
    writeLocal(NAME_KEY, author);
    setNeedName(false);
    const c: MomentComment = { id: api.newId('mc'), moment_id: id, author, device_id: deviceId(), body, created_at: new Date().toISOString() };
    setSending(true);
    setList((prev) => [...(prev ?? []), c]);
    setText('');
    try {
      const { created_at: _c, ...row } = c;
      await api.addMomentComment(row);
    } catch {
      setList((prev) => prev?.filter((x) => x.id !== c.id) ?? prev);
      setText(body);
      notify(t('Couldn’t post your comment. Try again.'), 'error');
    } finally {
      setSending(false);
    }
  };

  const remove = async (c: MomentComment) => {
    setList((prev) => prev?.filter((x) => x.id !== c.id) ?? prev);
    try {
      await api.deleteMomentComment(c.id);
    } catch {
      setList((prev) => (prev ? [...prev, c].sort((a, b) => a.created_at.localeCompare(b.created_at)) : prev));
      notify(t('Couldn’t delete it. Try again.'), 'error');
    }
  };

  return (
    <Modal
      open={!!moment}
      onClose={onClose}
      title={t('Comments')}
      size="md"
      footer={
        <form
          className="w-full space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          {needName && (
            <Input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder={t('Your name')} aria-label={t('Your name')} />
          )}
          <div className="flex items-center gap-2">
            <Input
              value={text}
              maxLength={COMMENT_MAX}
              onChange={(e) => setText(e.target.value)}
              placeholder={t('Add a comment…')}
              aria-label={t('Add a comment…')}
              className="flex-1"
            />
            <Button type="submit" variant="primary" disabled={!text.trim() || !name.trim() || sending} aria-label={t('Post')}>
              <Send className="w-4 h-4" />
            </Button>
          </div>
        </form>
      }
    >
      {moment && moment.caption && (
        <div className="flex gap-3 pb-3 mb-3 border-b border-line/60">
          <span className="w-8 h-8 text-sm rounded-full shrink-0 grid place-items-center bg-brass-soft text-brass font-bold ring-1 ring-brass/30">
            {moment.author.trim().charAt(0).toUpperCase() || '?'}
          </span>
          <p className="text-sm leading-snug whitespace-pre-line break-words min-w-0">
            <span className="font-semibold mr-1.5">{moment.author}</span>
            {moment.caption}
          </p>
        </div>
      )}
      {list === null ? (
        <div className="mx-auto my-6 w-6 h-6 rounded-full border-2 border-line border-t-brass animate-spin" />
      ) : list.length === 0 ? (
        <p className="text-center text-sm text-muted py-8">{t('No comments yet. Start the conversation.')}</p>
      ) : (
        <ul className="space-y-4">
          {list.map((c) => (
            <li key={c.id} className="flex gap-3 group">
              <span className="w-8 h-8 text-sm rounded-full shrink-0 grid place-items-center bg-raised text-ink font-bold ring-1 ring-line">
                {c.author.trim().charAt(0).toUpperCase() || '?'}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm leading-snug whitespace-pre-line break-words">
                  <span className="font-semibold mr-1.5">{c.author}</span>
                  {c.body}
                </p>
                <p className="text-xs text-muted mt-0.5">{ago(c.created_at)}</p>
              </div>
              {(isManager || (!!me && c.device_id === me)) && (
                <IconButton label={t('Delete comment')} size="sm" onClick={() => remove(c)}>
                  <Trash2 className="w-4 h-4" />
                </IconButton>
              )}
            </li>
          ))}
        </ul>
      )}
      <div ref={endRef} />
    </Modal>
  );
}

// ------------------------------------------------------------------------------------------------
// The wall
// ------------------------------------------------------------------------------------------------

export function MomentsView() {
  const { events, isManager, notify } = useStage();
  const { t } = useT();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname() || '/moments';
  const param = params.get('event');
  // Old "?event=team" links just show everything now
  const filter: api.MomentFilter = param && param !== 'team' ? { kind: 'event', eventId: param } : { kind: 'all' };
  const { posts, available, hasMore, loadingMore, loadMore, addLocal, updateLocal, removeLocal, reload } = useMoments(filter);
  const [composing, setComposing] = useState(false);
  const [editingPost, setEditingPost] = useState<Moment | null>(null);
  const [commentsFor, setCommentsFor] = useState<Moment | null>(null);
  const postIds = useMemo(() => posts.map((p) => p.id), [posts]);
  const social = useMomentSocial(postIds);
  const [eventCounts, setEventCounts] = useState<Record<string, number>>({});
  const [me, setMe] = useState('');
  const sentinel = useRef<HTMLDivElement>(null);

  useEffect(() => setMe(readLocal(DEVICE_KEY)), [composing]);
  useEffect(() => {
    if (available) api.fetchMomentEventCounts().then(setEventCounts).catch(() => undefined);
  }, [available, posts.length]);

  // Load the next page when the bottom comes into view
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore) return;
    const io = new IntersectionObserver((entries) => entries[0].isIntersecting && loadMore(), { rootMargin: '800px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, loadMore, posts.length]);

  const byId = useMemo(() => new Map(events.map((e) => [e.id, e])), [events]);
  const chipEvents = useMemo(
    () =>
      // Every event, latest ended first; the count shows how many moments each has
      [...events].sort(byLatestEnded),
    [events]
  );

  const setFilter = (value: string | null) => router.replace(value ? `${pathname}?event=${encodeURIComponent(value)}` : pathname, { scroll: false });

  const remove = async (m: Moment) => {
    removeLocal(m.id);
    try {
      await api.deleteMoment(m);
    } catch {
      notify(t('Couldn’t delete it. Try again.'), 'error');
      reload();
    }
  };

  return (
    <div className="max-w-[500px] mx-auto w-full px-3 sm:px-0 pb-10">
      <div className="flex items-end justify-between gap-3 pt-6">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold">{t('Moments')}</h1>
          <p className="text-sm text-muted mt-0.5">{t('Photos from performances, practice and everything in between.')}</p>
        </div>
        {available && (
          <Button variant="primary" className="hidden md:inline-flex" onClick={() => setComposing(true)}>
            <Plus className="w-4 h-4" /> {t('New post')}
          </Button>
        )}
      </div>

      {available !== false && (
        <div className="mt-4 flex items-center gap-2">
          {chipEvents.length > 0 && (
            <FilterPill
              label={t('Event')}
              value={filter.kind === 'event' ? filter.eventId : null}
              onChange={(v) => setFilter(v)}
              options={chipEvents.map((e) => ({ value: e.id, label: e.name, count: eventCounts[e.id] ?? 0 }))}
              className="min-w-0 sm:max-w-[18rem]"
            />
          )}
        </div>
      )}

      <div className="mt-3 -mx-3 sm:mx-0 space-y-4 sm:space-y-8">
        {available === null ? (
          [0, 1].map((i) => (
            <div key={i}>
              <div className="flex items-center gap-3 px-3 sm:px-0 py-2.5">
                <span className="w-8 h-8 rounded-full bg-raised animate-pulse" />
                <span className="h-3 w-32 rounded bg-raised animate-pulse" />
              </div>
              <div className="aspect-[4/5] bg-raised/60 animate-pulse sm:rounded-[4px]" />
              <div className="h-12" />
            </div>
          ))
        ) : available === false ? (
          <Card className="mx-3 sm:mx-0">
            <EmptyState icon={<Images className="w-10 h-10" />} title={t('Moments isn’t set up yet')}>
              {t('An Admin needs to run section 18 of supabase-schema.sql in Supabase.')}
            </EmptyState>
          </Card>
        ) : !posts.length ? (
          <Card className="mx-3 sm:mx-0">
            <EmptyState
              icon={<Images className="w-10 h-10" />}
              title={filter.kind === 'all' ? t('No moments yet') : t('Nothing here yet')}
              action={
                <Button variant="primary" onClick={() => setComposing(true)}>
                  <ImagePlus className="w-4 h-4" /> {t('Post the first one')}
                </Button>
              }
            >
              {t('Share photos from performances, practice and everything in between.')}
            </EmptyState>
          </Card>
        ) : (
          posts.map((m) => (
            <MomentCard
              key={m.id}
              m={m}
              tagged={m.event_ids.map((id) => byId.get(id)).filter((e): e is ConvoEvent => !!e)}
              canEdit={!!me && m.device_id === me}
              canDelete={isManager || (!!me && m.device_id === me)}
              onEdit={() => setEditingPost(m)}
              onDelete={() => remove(m)}
              social={
                social.enabled
                  ? { ...social.info(m.id), onLike: (like?: boolean) => social.toggleLike(m.id, like), onComments: () => setCommentsFor(m) }
                  : undefined
              }
            />
          ))
        )}
        <div ref={sentinel} />
        {loadingMore && <div className="mx-auto w-6 h-6 rounded-full border-2 border-line border-t-brass animate-spin" />}
        {available && posts.length > 0 && !hasMore && <p className="text-center text-xs text-faint py-2">{t('You’re all caught up')}</p>}
      </div>

      {available && (
        <button
          type="button"
          onClick={() => setComposing(true)}
          aria-label={t('New post')}
          className={cx(
            'md:hidden fixed right-4 z-30 w-14 h-14 rounded-full bg-brass text-brass-ink grid place-items-center glass-sheen',
            'bottom-[calc(var(--above-nav)+var(--player-h,0px)+0.25rem)] active:scale-90 transition-transform duration-300 ease-fluid'
          )}
        >
          <Plus className="w-7 h-7" />
        </button>
      )}

      <MomentComposer
        open={composing}
        onClose={() => setComposing(false)}
        onPosted={addLocal}
        presetEvent={filter.kind === 'event' ? filter.eventId : undefined}
      />
      <MomentComposer open={!!editingPost} editing={editingPost} onClose={() => setEditingPost(null)} onPosted={updateLocal} />
      <MomentComments moment={commentsFor} onClose={() => setCommentsFor(null)} />
    </div>
  );
}

// ------------------------------------------------------------------------------------------------
// A row of an event's latest moments, for its event page
// ------------------------------------------------------------------------------------------------

export function MomentsStrip({ eventId }: { eventId: string }) {
  return <MomentsMarquee eventId={eventId} className="mt-8" />;
}

// ------------------------------------------------------------------------------------------------
// Home: the latest moments gliding sideways (pauses on hover/touch; still with reduced motion)
// ------------------------------------------------------------------------------------------------

/**
 * Drives the Home strip: it glides left on its own, can be dragged or flicked sideways (touch, mouse,
 * trackpad), coasts after a flick, then eases back into the glide. Loops seamlessly over two copies.
 * Vertical swipes still scroll the page (touch-action: pan-y). Returns a click guard so a drag never
 * opens a tile.
 */
function useGlideStrip(ready: boolean) {
  const viewport = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const dragged = useRef(false);

  useEffect(() => {
    const vp = viewport.current;
    const tr = track.current;
    if (!ready || !vp || !tr) return;
    const SPEED = 0.035; // px per ms, the idle glide
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let x = 0; // how far the track has moved left
    let vel = 0; // fling speed in px per ms
    let glide = 1; // 0..1, eases the idle glide back in after a touch
    let hover = false;
    let down: { id: number; start: number; last: number; t: number } | null = null;
    let dragging = false;
    let prev = performance.now();
    let raf = 0;

    const half = () => tr.scrollWidth / 2;
    const paint = () => {
      const h = half();
      if (h > 0) x = ((x % h) + h) % h;
      tr.style.transform = `translate3d(${-x}px,0,0)`;
    };
    const frame = (now: number) => {
      const dt = Math.min(64, now - prev);
      prev = now;
      if (!dragging) {
        if (Math.abs(vel) > 0.02) {
          x += vel * dt;
          vel *= Math.pow(0.94, dt / 16);
          glide = 0;
        } else {
          vel = 0;
          if (!hover && !reduce) {
            glide = Math.min(1, glide + dt / 900);
            x += SPEED * glide * dt;
          }
        }
        paint();
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      down = { id: e.pointerId, start: e.clientX, last: e.clientX, t: performance.now() };
      dragged.current = false;
      vel = 0;
      glide = 0;
    };
    const onMove = (e: PointerEvent) => {
      if (!down || e.pointerId !== down.id) return;
      if (!dragging) {
        if (Math.abs(e.clientX - down.start) < 6) return;
        dragging = true;
        dragged.current = true;
        try {
          vp.setPointerCapture(e.pointerId);
        } catch {
          /* fine */
        }
      }
      const now = performance.now();
      const dx = e.clientX - down.last;
      const dt = Math.max(1, now - down.t);
      x -= dx;
      vel = 0.75 * (-dx / dt) + 0.25 * vel;
      down.last = e.clientX;
      down.t = now;
      paint();
    };
    const onUp = (e: PointerEvent) => {
      if (!down || e.pointerId !== down.id) return;
      if (dragging && performance.now() - down.t > 90) vel = 0; // held still before letting go
      vel = Math.max(-3, Math.min(3, vel));
      dragging = false;
      down = null;
    };
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      x += e.deltaX;
      vel = 0;
      glide = 0;
      paint();
    };
    const onEnter = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') hover = true;
    };
    const onLeave = () => {
      hover = false;
    };

    vp.addEventListener('pointerdown', onDown);
    vp.addEventListener('pointermove', onMove);
    vp.addEventListener('pointerup', onUp);
    vp.addEventListener('pointercancel', onUp);
    vp.addEventListener('wheel', onWheel, { passive: false });
    vp.addEventListener('pointerenter', onEnter);
    vp.addEventListener('pointerleave', onLeave);
    return () => {
      cancelAnimationFrame(raf);
      vp.removeEventListener('pointerdown', onDown);
      vp.removeEventListener('pointermove', onMove);
      vp.removeEventListener('pointerup', onUp);
      vp.removeEventListener('pointercancel', onUp);
      vp.removeEventListener('wheel', onWheel);
      vp.removeEventListener('pointerenter', onEnter);
      vp.removeEventListener('pointerleave', onLeave);
    };
  }, [ready]);

  /** Put on the strip's onClickCapture: a drag ends without opening the tile under the finger. */
  const guardClick = (e: React.MouseEvent) => {
    if (dragged.current) {
      e.preventDefault();
      e.stopPropagation();
      dragged.current = false;
    }
  };
  return { viewport, track, guardClick };
}

/** The gliding strip: all moments on Home, or one event's moments on its event page. */
export function MomentsMarquee({ eventId, className }: { eventId?: string; className?: string } = {}) {
  const { t } = useT();
  const { posts, available } = useMoments(eventId ? { kind: 'event', eventId } : { kind: 'all' }, 12);
  const href = eventId ? `/moments?event=${encodeURIComponent(eventId)}` : '/moments';
  const strip = useGlideStrip(!!available && posts.length > 0);
  if (!available || !posts.length) return null;

  // Repeat short lists so one copy is always wider than the screen, then render it twice for a seamless loop
  const base: Moment[] = [];
  while (base.length < 8) base.push(...posts);

  const tile = (m: Moment, key: string, hidden?: boolean) => (
    <Link
      key={key}
      href={href}
      aria-hidden={hidden || undefined}
      tabIndex={hidden ? -1 : undefined}
      draggable={false}
      className="relative w-40 h-52 sm:w-48 sm:h-60 shrink-0 mr-3 rounded-2xl overflow-hidden border border-line/70 bg-raised glass-edge"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={api.momentPhotoUrl(m.photos[0])}
        alt={hidden ? '' : m.caption.slice(0, 80) || m.author}
        loading="lazy"
        draggable={false}
        className="w-full h-full object-cover"
      />
      <span className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />
      {m.photos.length > 1 && (
        <span className="absolute right-2 top-2 rounded-md bg-black/55 text-white text-[10px] font-semibold px-1.5 py-px tabular">
          1/{m.photos.length}
        </span>
      )}
      <span className="absolute inset-x-0 bottom-0 p-3 text-white">
        <span className="block text-sm font-semibold truncate">{m.author}</span>
        {m.caption && <span className="text-xs text-white/80 leading-snug line-clamp-2 mt-0.5">{m.caption}</span>}
      </span>
    </Link>
  );

  return (
    <section aria-label={t('Moments')} className={className}>
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-display text-2xl font-bold inline-flex items-center gap-2">
          <Images className="w-5 h-5 text-brass" /> {t('Moments')}
        </h2>
        <Link href={href} className="text-sm text-brass inline-flex items-center gap-0.5 hover:underline">
          {t('See all')} <ChevronRight className="w-4 h-4" />
        </Link>
      </div>
      <div ref={strip.viewport} onClickCapture={strip.guardClick} className="marquee -mx-4 sm:-mx-6 pl-4 sm:pl-6" data-no-swipe>
        <div ref={strip.track} className="marquee-track">
          {base.map((m, i) => tile(m, `a${i}`, i >= posts.length))}
          {base.map((m, i) => tile(m, `b${i}`, true))}
        </div>
      </div>
    </section>
  );
}
