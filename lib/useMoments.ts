'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Moment } from '@/types';
import { isSupabaseConfigured, supabase } from '@/lib/supabaseClient';
import * as api from '@/lib/supabaseService';

const PAGE = 8;

/** Put a post in feed order. A backdated post older than everything loaded waits for its page. */
const place = (prev: Moment[], m: Moment, more: boolean) => {
  if (prev.some((x) => x.id === m.id)) return prev;
  const next = [...prev, m].sort(api.momentOrder);
  return more && next[next.length - 1].id === m.id ? prev : next;
};

/** An edited post: re-placed by its (maybe new) date, or dropped if it no longer fits the filter. */
const update = (prev: Moment[], m: Moment, f: api.MomentFilter, more: boolean) => {
  const rest = prev.filter((x) => x.id !== m.id);
  return matches(m, f) ? place(rest, { ...m, event_ids: m.event_ids ?? [] }, more) : rest;
};

const matches = (m: Moment, f: api.MomentFilter) =>
  f.kind === 'all' || (f.kind === 'team' ? !m.event_ids?.length : !!m.event_ids?.includes(f.eventId));

/**
 * The Moments wall: loads posts a page at a time (newest first) and follows new and deleted posts
 * in realtime on its own channel. `available` is null while loading and false when the moments
 * table doesn't exist yet (migration 18).
 */
export function useMoments(filter: api.MomentFilter, pageSize = PAGE) {
  const key = filter.kind === 'event' ? `event:${filter.eventId}` : filter.kind;
  const [posts, setPosts] = useState<Moment[]>([]);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const hasMoreRef = useRef(hasMore);
  hasMoreRef.current = hasMore;
  const filterRef = useRef(filter);
  filterRef.current = filter;
  const keyRef = useRef(key);
  keyRef.current = key;

  const loadFirst = useCallback(async () => {
    if (!isSupabaseConfigured) return setAvailable(false);
    const k = keyRef.current;
    const list = await api.fetchMoments(filterRef.current, undefined, pageSize).catch(() => null);
    if (k !== keyRef.current) return; // the filter changed while loading
    setAvailable(list !== null);
    setPosts(list ?? []);
    setHasMore(!!list && list.length === pageSize);
  }, [pageSize]);

  useEffect(() => {
    setPosts([]);
    setAvailable(null);
    setHasMore(true);
    loadFirst();
  }, [key, loadFirst]);

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore || !posts.length) return;
    setLoadingMore(true);
    const k = keyRef.current;
    const list = await api.fetchMoments(filterRef.current, posts[posts.length - 1], pageSize).catch(() => null);
    setLoadingMore(false);
    if (k !== keyRef.current || !list) return;
    setPosts((prev) => [...prev, ...list.filter((m) => !prev.some((p) => p.id === m.id))]);
    setHasMore(list.length === pageSize);
  }, [loadingMore, hasMore, posts, pageSize]);

  // Realtime: new posts appear on top, deleted ones disappear
  useEffect(() => {
    if (!supabase || available !== true) return;
    const client = supabase;
    const channel = client
      .channel(`moments_${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'moments' }, (p) => {
        const m = p.new as Moment;
        if (!matches(m, filterRef.current)) return;
        setPosts((prev) => place(prev, m, hasMoreRef.current));
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'moments' }, (p) => {
        const m = p.new as Moment;
        setPosts((prev) => update(prev, m, filterRef.current, hasMoreRef.current));
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'moments' }, (p) => {
        const id = (p.old as { id?: string }).id;
        if (id) setPosts((prev) => prev.filter((x) => x.id !== id));
      })
      .subscribe();
    return () => {
      client.removeChannel(channel);
    };
  }, [available]);

  /** Optimistic local add/remove (realtime confirms). */
  const addLocal = (m: Moment) => matches(m, filterRef.current) && setPosts((prev) => place(prev, m, hasMoreRef.current));
  const updateLocal = (m: Moment) => setPosts((prev) => update(prev, m, filterRef.current, hasMoreRef.current));
  const removeLocal = (id: string) => setPosts((prev) => prev.filter((x) => x.id !== id));

  return { posts, available, hasMore, loadingMore, loadMore, reload: loadFirst, addLocal, updateLocal, removeLocal };
}
