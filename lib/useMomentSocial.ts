'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MomentComment } from '@/types';
import { supabase } from '@/lib/supabaseClient';
import * as api from '@/lib/supabaseService';

const DEVICE_KEY = 'gamelan_device_id';

function myDevice() {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return 'anon';
  }
}

type LikeRow = { moment_id: string; device_id: string };

/**
 * Likes and comment counts for the posts on screen, kept live on their own realtime channel.
 * `enabled` is null while loading and false when the tables don't exist yet (migration 18d),
 * so the wall still works without them.
 */
export function useMomentSocial(ids: string[]) {
  const key = useMemo(() => [...ids].sort().join(','), [ids]);
  const [likes, setLikes] = useState<Map<string, Set<string>>>(new Map());
  const [comments, setComments] = useState<Map<string, number>>(new Map());
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const me = useRef('');
  const recount = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idsRef = useRef<Set<string>>(new Set());
  idsRef.current = new Set(ids);

  useEffect(() => {
    me.current = myDevice();
  }, []);

  useEffect(() => {
    let alive = true;
    const list = key ? key.split(',') : [];
    api
      .fetchMomentSocial(list)
      .then((res) => {
        if (!alive) return;
        if (!res) return setEnabled(false);
        const l = new Map<string, Set<string>>();
        for (const r of res.likes) l.set(r.moment_id, new Set([...(l.get(r.moment_id) ?? []), r.device_id]));
        const c = new Map<string, number>();
        for (const r of res.comments) c.set(r.moment_id, (c.get(r.moment_id) ?? 0) + 1);
        setLikes(l);
        setComments(c);
        setEnabled(true);
      })
      .catch(() => alive && setEnabled(false));
    return () => {
      alive = false;
    };
  }, [key]);

  const addLike = (r: LikeRow) =>
    setLikes((prev) => {
      const next = new Map(prev);
      next.set(r.moment_id, new Set([...(prev.get(r.moment_id) ?? []), r.device_id]));
      return next;
    });
  const dropLike = (r: LikeRow) =>
    setLikes((prev) => {
      const next = new Map(prev);
      const set = new Set(prev.get(r.moment_id) ?? []);
      set.delete(r.device_id);
      next.set(r.moment_id, set);
      return next;
    });
  const bump = (momentId: string, by: number) =>
    setComments((prev) => new Map(prev).set(momentId, Math.max(0, (prev.get(momentId) ?? 0) + by)));

  useEffect(() => {
    if (!supabase || enabled !== true) return;
    const client = supabase;
    const mine = (id?: string) => !!id && idsRef.current.has(id);
    const channel = client
      .channel(`moment_social_${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'moment_likes' }, (p) => {
        const r = p.new as LikeRow;
        if (mine(r.moment_id)) addLike(r);
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'moment_likes' }, (p) => {
        const r = p.old as LikeRow;
        if (mine(r.moment_id)) dropLike(r);
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'moment_comments' }, (p) => {
        const r = p.new as MomentComment;
        if (mine(r.moment_id)) bump(r.moment_id, 1);
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'moment_comments' }, () => {
        // With RLS on, a realtime delete only carries the comment's id, not its post: count again.
        if (recount.current) clearTimeout(recount.current);
        recount.current = setTimeout(async () => {
          const res = await api.fetchMomentSocial([...idsRef.current]).catch(() => null);
          if (!res) return;
          const c = new Map<string, number>();
          for (const r of res.comments) c.set(r.moment_id, (c.get(r.moment_id) ?? 0) + 1);
          setComments(c);
        }, 300);
      })
      .subscribe();
    return () => {
      client.removeChannel(channel);
    };
  }, [enabled]);

  /** Like or unlike as this device. Optimistic; undone if the database refuses. */
  const toggleLike = useCallback(
    async (momentId: string, like?: boolean) => {
      const row = { moment_id: momentId, device_id: me.current || myDevice() };
      const has = likes.get(momentId)?.has(row.device_id) ?? false;
      const want = like ?? !has;
      if (want === has) return;
      if (want) addLike(row);
      else dropLike(row);
      try {
        if (want) await api.likeMoment(momentId, row.device_id);
        else await api.unlikeMoment(momentId, row.device_id);
      } catch {
        if (want) dropLike(row);
        else addLike(row);
      }
    },
    [likes]
  );

  const info = useCallback(
    (momentId: string) => {
      const set = likes.get(momentId);
      return { likes: set?.size ?? 0, liked: !!me.current && !!set?.has(me.current), comments: comments.get(momentId) ?? 0 };
    },
    [likes, comments]
  );

  return { enabled, info, toggleLike };
}
