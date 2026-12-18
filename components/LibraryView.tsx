'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ListMusic, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { useStage } from '@/lib/stageContext';
import { plural, useT } from '@/lib/i18n';
import type { Song } from '@/types';
import { Badge, Button, Card, Chip, ConfirmDialog, EmptyState, Field, IconButton, Input, Modal, Rhythms, SongNote, Stepper, UnitSwitch, VoteCounts, cx } from './ui';
import { formatIntro, introUnitWord } from '@/lib/format';
import type { IntroUnit } from '@/types';

export function LibraryView() {
  const { songs, instruments, queueItems, isManager, selectedInstrument, removeSong, songTally } = useStage();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<string | null>(null); // intro instrument
  const [rhythm, setRhythm] = useState<string | null>(null);
  const [editing, setEditing] = useState<Song | 'new' | null>(null);
  const [toDelete, setToDelete] = useState<Song | null>(null);
  const { t, lang } = useT();

  // Each filter row only offers choices that have songs, given the search and the other filter
  const searched = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? songs.filter((x) => x.title.toLowerCase().includes(s) || x.rhythms.some((r) => r.toLowerCase().includes(s))) : songs;
  }, [songs, q]);
  const sameRhythm = (x: Song) => !rhythm || x.rhythms.some((r) => r.toLowerCase() === rhythm.toLowerCase());
  const sameInst = (x: Song) => !filter || x.intro_instruments.includes(filter);
  const filtered = useMemo(() => searched.filter((x) => sameRhythm(x) && sameInst(x)), [searched, rhythm, filter]); // eslint-disable-line react-hooks/exhaustive-deps

  const instrumentChips = useMemo(() => {
    const pool = searched.filter(sameRhythm);
    return instruments
      .map((i) => ({ name: i, count: pool.filter((x) => x.intro_instruments.includes(i)).length }))
      .filter((c) => c.count > 0 || c.name === filter)
      .sort((a, b) => Number(b.name === filter) - Number(a.name === filter)); // the chosen one first, so it stays in view
  }, [searched, instruments, rhythm, filter]); // eslint-disable-line react-hooks/exhaustive-deps

  const rhythmChips = useMemo(() => {
    const pool = searched.filter(sameInst);
    const counts = new Map<string, { name: string; count: number }>();
    for (const x of songs) for (const r of x.rhythms) if (!counts.has(r.toLowerCase())) counts.set(r.toLowerCase(), { name: r, count: 0 });
    for (const x of pool) for (const r of new Set(x.rhythms.map((v) => v.toLowerCase()))) counts.get(r)!.count++;
    return [...counts.values()]
      .filter((c) => c.count > 0 || c.name.toLowerCase() === rhythm?.toLowerCase())
      .sort(
        (a, b) =>
          Number(b.name.toLowerCase() === rhythm?.toLowerCase()) - Number(a.name.toLowerCase() === rhythm?.toLowerCase()) ||
          b.count - a.count ||
          a.name.localeCompare(b.name)
      );
  }, [songs, searched, filter, rhythm]); // eslint-disable-line react-hooks/exhaustive-deps

  const usage = (songId: string) => queueItems.filter((qi) => qi.song_id === songId).length;

  return (
    <div className="max-w-5xl mx-auto w-full px-4 sm:px-6 pb-16">
      <div className="pt-4 sm:pt-6 flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[180px]">
          <h1 className="font-display text-3xl font-bold">{t('Song library')}</h1>
          <p className="text-sm text-muted tabular">
            {plural(songs.length, '{n} song', '{n} songs')}{isManager ? '' : ` · ${t('view only')}`}
          </p>
        </div>
        {isManager && (
          <Button variant="primary" onClick={() => setEditing('new')}>
            <Plus className="w-4 h-4" /> {t('Add song')}
          </Button>
        )}
      </div>

      <div className="mt-4 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-faint absolute left-3 top-1/2 -translate-y-1/2" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search songs or rhythms')} className="pl-9" />
        </div>
        {instrumentChips.length > 0 && (
          <FilterRow label={t('Intro')}>
            <Chip selected={!filter} onClick={() => setFilter(null)} className="shrink-0">
              {t('All')}
            </Chip>
            {instrumentChips.map((c) => (
              <Chip key={c.name} selected={filter === c.name} onClick={() => setFilter(filter === c.name ? null : c.name)} className="shrink-0">
                {c.name} <span className="ml-1 opacity-60 tabular">{c.count}</span>
              </Chip>
            ))}
          </FilterRow>
        )}
        {rhythmChips.length > 0 && (
          <FilterRow label={t('Rhythm')}>
            <Chip selected={!rhythm} onClick={() => setRhythm(null)} className="shrink-0">
              {t('All')}
            </Chip>
            {rhythmChips.map((c) => (
              <Chip
                key={c.name}
                selected={rhythm?.toLowerCase() === c.name.toLowerCase()}
                onClick={() => setRhythm(rhythm?.toLowerCase() === c.name.toLowerCase() ? null : c.name)}
                className="shrink-0"
              >
                {c.name} <span className="ml-1 opacity-60 tabular">{c.count}</span>
              </Chip>
            ))}
          </FilterRow>
        )}
      </div>

      <Card className="mt-4 overflow-hidden">
        {filtered.length ? (
          <ul className="divide-y divide-line">
            {filtered.map((s) => {
              const mine = !!selectedInstrument && s.intro_instruments.includes(selectedInstrument);
              return (
                <li key={s.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-medium truncate">{s.title}</span>
                      {mine && <Badge tone="brass">{t('Your cue')}</Badge>}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted tabular">
                      <span>
                        {lang === 'ms' ? 'Intro ' : ''}<b className="text-ink font-semibold">{s.intro_bar_count}</b> {introUnitWord(s.intro_bar_count, s.intro_unit)}{lang === 'ms' ? '' : ' intro'}
                      </span>
                      <span>
                        <b className="text-ink font-semibold">{s.loop_count}</b>× {t('loop')}
                      </span>
                      <span className="truncate">{s.intro_instruments.join(', ') || t('no intro instrument')}</span>
                    </div>
                    {s.rhythms.length > 0 && <Rhythms rhythms={s.rhythms} className="mt-1.5" />}
                    {s.notes && <SongNote text={s.notes} className="mt-1.5" />}
                    <VoteCounts {...songTally(s.id)} className="mt-1.5" />
                  </div>
                  {isManager && (
                    <div className="flex items-center gap-0.5 shrink-0">
                      <IconButton label={t('Edit {name}', { name: s.title })} size="sm" onClick={() => setEditing(s)}>
                        <Pencil className="w-4 h-4" />
                      </IconButton>
                      <IconButton label={t('Delete {name}', { name: s.title })} size="sm" onClick={() => setToDelete(s)} className="hover:text-danger">
                        <Trash2 className="w-4 h-4" />
                      </IconButton>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState
            icon={<ListMusic className="w-10 h-10" />}
            title={songs.length ? t('No songs match') : t('The library is empty')}
            action={
              !songs.length && isManager ? (
                <Button variant="primary" onClick={() => setEditing('new')}>
                  <Plus className="w-4 h-4" /> {t('Add the first song')}
                </Button>
              ) : undefined
            }
          >
            {songs.length ? t('Try another search or instrument.') : null}
          </EmptyState>
        )}
      </Card>

      <SongFormModal song={editing} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={!!toDelete}
        title={t('Delete “{title}”?', { title: toDelete?.title })}
        confirmLabel={t('Delete song')}
        onCancel={() => setToDelete(null)}
        onConfirm={() => {
          if (toDelete) removeSong(toDelete.id);
          setToDelete(null);
        }}
      >
        <p>{t('The song is removed from the library permanently.')}</p>
        {toDelete && usage(toDelete.id) > 0 && (
          <p className="text-danger">
            {t('It is used {n} times in setlists. Those spots will be removed too.', { n: usage(toDelete.id) })}
          </p>
        )}
      </ConfirmDialog>
    </div>
  );
}

// ---------------------------------------------------------------------------

function SongFormModal({ song, onClose }: { song: Song | 'new' | null; onClose: () => void }) {
  const { instruments, songs, addSong, editSong, notesEnabled } = useStage();
  const isNew = song === 'new';
  const [title, setTitle] = useState('');
  const [bars, setBars] = useState(4);
  const [unit, setUnit] = useState<IntroUnit>('bars');
  const [insts, setInsts] = useState<string[]>([]);
  const [loops, setLoops] = useState(4);
  const [rhythms, setRhythms] = useState<string[]>([]);
  const [rhythmDraft, setRhythmDraft] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { t } = useT();

  useEffect(() => {
    if (!song) return;
    setError(null);
    if (song === 'new') {
      setTitle('');
      setBars(4);
      setUnit('bars');
      setInsts([]);
      setLoops(4);
      setRhythms([]);
      setNotes('');
    } else {
      setTitle(song.title);
      setBars(song.intro_bar_count);
      setUnit(song.intro_unit ?? 'bars');
      setInsts(song.intro_instruments);
      setLoops(song.loop_count);
      setRhythms(song.rhythms ?? []);
      setNotes(song.notes ?? '');
    }
    setRhythmDraft('');
  }, [song]);

  // Rhythm names already used elsewhere, offered as one-tap suggestions
  const knownRhythms = useMemo(() => {
    const all = new Map<string, string>();
    songs.forEach((s) => s.rhythms.forEach((r) => all.set(r.toLowerCase(), r)));
    return [...all.values()].sort((a, b) => a.localeCompare(b));
  }, [songs]);

  const addRhythm = (name: string) => {
    const r = name.trim().replace(/\s+/g, ' ');
    if (!r) return;
    setRhythms((cur) => (cur.some((x) => x.toLowerCase() === r.toLowerCase()) ? cur : [...cur, r]));
    setRhythmDraft('');
  };

  if (!song) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = title.trim();
    if (!name) return setError(t('Enter a song title.'));
    if (!insts.length) return setError(t('Pick at least one intro instrument.'));
    if (songs.some((s) => s.title.toLowerCase() === name.toLowerCase() && (isNew || s.id !== (song as Song).id)))
      return setError(t('“{title}” is already in the library.', { title: name }));
    setSaving(true);
    try {
      const pending = rhythmDraft.trim();
      const finalRhythms =
        pending && !rhythms.some((x) => x.toLowerCase() === pending.toLowerCase()) ? [...rhythms, pending] : rhythms;
      const data = { title: name, intro_bar_count: bars, intro_unit: unit, intro_instruments: insts, loop_count: loops, rhythms: finalRhythms, ...(notesEnabled ? { notes: notes.trim() || null } : {}) };
      if (isNew) await addSong(data);
      else await editSong({ ...(song as Song), ...data });
      onClose();
    } catch {
      // toast already shown
    } finally {
      setSaving(false);
    }
  };

  const quick = (values: number[], current: number, set: (n: number) => void, unit: string) => (
    <div className="flex flex-wrap gap-1.5 mt-2">
      {values.map((v) => (
        <button
          key={v}
          type="button"
          onClick={() => set(v)}
          className={cx(
            'h-8 px-3 rounded-lg text-sm tabular border',
            current === v ? 'bg-brass text-brass-ink border-brass font-semibold' : 'bg-raised border-line text-muted hover:text-ink'
          )}
        >
          {v}
          {unit}
        </button>
      ))}
    </div>
  );

  return (
    <Modal
      open
      onClose={onClose}
      title={isNew ? t('Add song') : t('Edit song')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button variant="primary" type="submit" form="song-form" disabled={saving}>
            {saving ? t('Saving…') : isNew ? t('Add song') : t('Save changes')}
          </Button>
        </>
      }
    >
      <form id="song-form" onSubmit={submit} className="space-y-5">
        <Field label={t('Title')} htmlFor="song-title">
          <Input id="song-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('e.g. 54 Joget Pahang')} />
        </Field>
        <Field label={t('Intro length')} hint={t('Played before the whole ensemble comes in: {intro}.', { intro: formatIntro(bars, unit) })}>
          <div className="flex flex-wrap items-center gap-3">
            <Stepper value={bars} onChange={setBars} min={0} max={64} />
            <UnitSwitch value={unit} onChange={setUnit} />
          </div>
          {quick([1, 2, 4, 6, 8], bars, setBars, '')}
        </Field>
        <Field label={t('Intro instruments')} hint={t('Musicians on these instruments get a “Your cue” alert.')}>
          {instruments.length ? (
            <div className="flex flex-wrap gap-2">
              {instruments.map((i) => (
                <Chip
                  key={i}
                  selected={insts.includes(i)}
                  onClick={() => setInsts((cur) => (cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i]))}
                >
                  {i}
                </Chip>
              ))}
            </div>
          ) : (
            <p className="text-sm text-danger">{t('No instruments yet. An Admin must add them first.')}</p>
          )}
        </Field>
        <Field label={t('Loops')} hint={t('How many times the song repeats.')}>
          <Stepper value={loops} onChange={setLoops} min={1} max={99} suffix={t('times')} />
          {quick([1, 2, 3, 4, 6], loops, setLoops, '×')}
        </Field>
        <Field label={t('Rhythms')} htmlFor="song-rhythm" hint={t('Add one or more, in the order they are played. Press Enter after each.')}>
          {rhythms.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-2">
              {rhythms.map((r, i) => (
                <span key={r} className="h-9 pl-3 pr-1 rounded-full bg-jade-soft text-jade-light border border-jade/45 inline-flex items-center gap-1 text-sm font-medium">
                  <span className="text-jade/80 tabular">{i + 1}.</span> {r}
                  <button
                    type="button"
                    aria-label={t('Remove {name}', { name: r })}
                    onClick={() => setRhythms((cur) => cur.filter((x) => x !== r))}
                    className="w-7 h-7 grid place-items-center rounded-full hover:bg-jade/30"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <Input
              id="song-rhythm"
              value={rhythmDraft}
              onChange={(e) => setRhythmDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ',') {
                  e.preventDefault();
                  addRhythm(rhythmDraft);
                }
              }}
              placeholder={t('e.g. Inang')}
              autoComplete="off"
            />
            <Button onClick={() => addRhythm(rhythmDraft)} disabled={!rhythmDraft.trim()}>
              <Plus className="w-4 h-4" /> {t('Add')}
            </Button>
          </div>
          {knownRhythms.filter((r) => !rhythms.some((x) => x.toLowerCase() === r.toLowerCase())).length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-2">
              {knownRhythms
                .filter((r) => !rhythms.some((x) => x.toLowerCase() === r.toLowerCase()))
                .filter((r) => !rhythmDraft.trim() || r.toLowerCase().includes(rhythmDraft.trim().toLowerCase()))
                .slice(0, 12)
                .map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => addRhythm(r)}
                    className="h-8 px-3 rounded-lg text-sm border border-line bg-raised text-muted hover:text-ink hover:border-line-strong"
                  >
                    + {r}
                  </button>
                ))}
            </div>
          )}
        </Field>
        {notesEnabled && (
          <Field label={t('Note')} htmlFor="song-notes" hint={t('Optional. Shown to everyone on the Live screen, e.g. “Slow ending, watch the gendang”.')}>
            <textarea
              id="song-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={200}
              rows={2}
              className="w-full rounded-xl bg-bg/50 border border-line px-3.5 py-2.5 text-base placeholder:text-faint focus:outline-none focus:border-brass/70"
            />
          </Field>
        )}
        {error && <p className="text-sm text-danger">{error}</p>}
      </form>
    </Modal>
  );
}

/** One labelled row of filter chips; scrolls sideways on phones. */
function FilterRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 -mx-4 px-4 sm:mx-0 sm:px-0">
      <span className="w-14 shrink-0 text-xs font-semibold uppercase tracking-wider text-muted">{label}</span>
      <div className="flex gap-2 overflow-x-auto scrollbar-thin pb-1 min-w-0 sm:flex-wrap">{children}</div>
    </div>
  );
}
