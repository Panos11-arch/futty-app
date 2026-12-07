import { useCallback, useEffect, useRef, useState } from 'react';

import { useAuth } from '@/lib/auth';
import { follow, unfollow, type FollowTarget } from '@/lib/community';
import { supabase } from '@/lib/supabase';

function followKey(targetType: FollowTarget, targetId: string) {
  return `${targetType}:${targetId}`;
}

type FollowsState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; keys: Set<string> };

/** The signed-in user's own follow state — never anyone else's, since
 *  follower counts and "who follows me" aren't part of this feature. */
export function useFollows() {
  const { user } = useAuth();
  const [state, setState] = useState<FollowsState>({ status: 'loading' });
  const requestIdRef = useRef(0);

  const reload = useCallback(async () => {
    if (!user) return;

    const requestId = ++requestIdRef.current;
    setState({ status: 'loading' });

    const { data, error } = await supabase
      .from('user_follows')
      .select('target_type, target_id')
      .eq('follower_id', user.id);

    if (requestIdRef.current !== requestId) return;

    if (error) {
      setState({ status: 'error', message: error.message });
    } else {
      const keys = new Set((data ?? []).map((row) => followKey(row.target_type, row.target_id)));
      setState({ status: 'ready', keys });
    }
  }, [user]);

  useEffect(() => {
    reload();
    return () => {
      requestIdRef.current += 1;
    };
  }, [reload]);

  const isFollowing = useCallback(
    (targetType: FollowTarget, targetId: string) =>
      state.status === 'ready' && state.keys.has(followKey(targetType, targetId)),
    [state]
  );

  // Keys with a follow or unfollow on its way. A second tap on the same button
  // meanwhile does nothing: a double tap used to send two follows, and the
  // second one's "already following" put the button back to Follow with an
  // error although the follow was saved (Panos, 7 December).
  const pending = useRef(new Set<string>());

  /** Sets one button's state, leaving every other button as it is. */
  const setKey = useCallback((key: string, following: boolean) => {
    setState((prev) => {
      if (prev.status !== 'ready') return prev;
      const keys = new Set(prev.keys);
      if (following) keys.add(key);
      else keys.delete(key);
      return { status: 'ready', keys };
    });
  }, []);

  const toggle = useCallback(
    async (targetType: FollowTarget, targetId: string) => {
      if (!user || state.status !== 'ready') return { error: null };

      const key = followKey(targetType, targetId);
      if (pending.current.has(key)) return { error: null };
      pending.current.add(key);
      const wasFollowing = state.keys.has(key);

      // Optimistic, in place: only this button changes.
      setKey(key, !wasFollowing);
      try {
        const { error } = wasFollowing
          ? await unfollow(user.id, targetType, targetId)
          : await follow(user.id, targetType, targetId);
        // Already following (the unique index: 23505) is the state he asked for.
        const alreadyFollowing = !wasFollowing && (error as { code?: string } | null)?.code === '23505';
        if (error && !alreadyFollowing) {
          setKey(key, wasFollowing); // revert this button only
          return { error };
        }
        return { error: null };
      } finally {
        pending.current.delete(key);
      }
    },
    [user, state, setKey]
  );

  return { status: state.status, isFollowing, toggle, reload };
}
