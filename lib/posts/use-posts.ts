// S7b: the switch, the composer's defaults and the viewer's age group for
// ad placement, as hooks. Nothing here decides a rule: each value is the
// server's.
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { getAdSettings } from '@/lib/ads';
import { fetchPostDefaults, fetchPostsEnabled, type PostDefaults } from '@/lib/posts/posts';

// ---- The launch switch: one value for every screen ---------------------------------

let postsEnabled = false;
let loading: Promise<boolean> | null = null;
const switchListeners = new Set<() => void>();

/** Reads app_rules.posts_enabled again and tells every screen. Anything but a clear true is off. */
export function refreshPostsEnabled(): Promise<boolean> {
  if (!loading) {
    loading = fetchPostsEnabled()
      .catch(() => false)
      .then((on) => {
        loading = null;
        if (on !== postsEnabled) {
          postsEnabled = on;
          switchListeners.forEach((l) => l());
        }
        return on;
      });
  }
  return loading;
}

/** Tests only. */
export function resetPostsEnabledForTesting() {
  postsEnabled = false;
  loading = null;
  switchListeners.clear();
}

function subscribeSwitch(listener: () => void) {
  switchListeners.add(listener);
  return () => {
    switchListeners.delete(listener);
  };
}

/** Whether posts are on (server). False until the server says so; checked again on focus. */
export function usePostsEnabled(): boolean {
  const on = useSyncExternalStore(subscribeSwitch, () => postsEnabled, () => postsEnabled);
  useFocusEffect(
    useCallback(() => {
      refreshPostsEnabled();
    }, []),
  );
  return on;
}

// ---- The composer's defaults ---------------------------------------------------------

export type DefaultsState =
  | { status: 'loading' }
  | { status: 'error'; code: string }
  | { status: 'ready'; defaults: PostDefaults };

export function usePostDefaults(enabled: boolean) {
  const [state, setState] = useState<DefaultsState>({ status: 'loading' });
  const requestId = useRef(0);

  const reload = useCallback(async () => {
    const id = ++requestId.current;
    setState({ status: 'loading' });
    const { data, error } = await fetchPostDefaults();
    if (id !== requestId.current) return;
    setState(data ? { status: 'ready', defaults: data } : { status: 'error', code: error ?? 'error' });
  }, []);

  useEffect(() => {
    if (enabled) reload();
    return () => {
      requestId.current += 1;
    };
  }, [enabled, reload]);

  /** After "I agree": no need to ask the server again. */
  const markAgreed = useCallback(() => {
    setState((s) => (s.status === 'ready' ? { status: 'ready', defaults: { ...s.defaults, agreed: true } } : s));
  }, []);

  return { state, reload, markAgreed };
}

// ---- Under 18, for ad placement (G4: never an ad between under-18s' posts) -----------

/** my_ad_settings' under_age (under 18 today, or no date of birth). Unknown counts as under 18. */
export function useUnderAgeViewer(): boolean {
  const [underAge, setUnderAge] = useState(true);
  useEffect(() => {
    let live = true;
    getAdSettings()
      .then((s) => {
        if (live) setUnderAge(s ? s.underAge : true);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return underAge;
}

// ---- Gone from every feed at once: blocks and deletes --------------------------------

type Hidden = { blockedIds: ReadonlySet<string>; goneIds: ReadonlySet<string>; version: number };
let hidden: Hidden = { blockedIds: new Set(), goneIds: new Set(), version: 0 };
const hiddenListeners = new Set<() => void>();

function changeHidden(next: Partial<Hidden>) {
  hidden = { ...hidden, ...next, version: hidden.version + 1 };
  hiddenListeners.forEach((l) => l());
}

/** After a block: their posts and comments go from every list now, and feeds reload. */
export function markBlocked(profileId: string) {
  changeHidden({ blockedIds: new Set([...hidden.blockedIds, profileId]) });
}

/** After deleting a post: it goes from every feed now. */
export function markPostGone(postId: string) {
  changeHidden({ goneIds: new Set([...hidden.goneIds, postId]) });
}

/** After a new post: every feed reloads. */
export function markFeedChanged() {
  changeHidden({});
}

export function resetHiddenForTesting() {
  hidden = { blockedIds: new Set(), goneIds: new Set(), version: 0 };
  hiddenListeners.clear();
}

function subscribeHidden(listener: () => void) {
  hiddenListeners.add(listener);
  return () => {
    hiddenListeners.delete(listener);
  };
}

export function useHiddenContent(): Hidden {
  return useSyncExternalStore(subscribeHidden, () => hidden, () => hidden);
}
