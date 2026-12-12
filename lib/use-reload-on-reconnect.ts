// Reload when the connection comes back (12 December, follow-up to PR 507).
// lib/auth.tsx counts each return from 'offline' to 'online' (useAuth's
// `reconnects`). A screen or section that uses this reloads by itself then,
// without the player pressing «Δοκίμασε ξανά», but only when it showed an
// error (`failed`) or is the screen in view: screens kept mounted behind it
// with good data stay as they are, so nothing refetches everything at once.
//
// The signal moves only when lib/auth.tsx notices the app was offline, which
// is when a session refresh is due (about hourly); a short drop it never
// noticed still needs «Δοκίμασε ξανά».
import * as Router from 'expo-router';
import { useEffect, useRef } from 'react';

import { useAuth } from '@/lib/auth';

/** The reconnect count; 0 outside an AuthProvider (a part rendered on its
 *  own, as in its tests). useAuth reads its context on every call before it
 *  throws, so the hooks run in the same order either way. */
function useReconnects(): number {
  try {
    return useAuth().reconnects ?? 0;
  } catch {
    return 0;
  }
}

/** Whether the screen is in view. A test's router mock without
 *  useIsFocused counts as in view; the app always has it. */
const useInView: () => boolean = typeof Router.useIsFocused === 'function' ? Router.useIsFocused : () => true;

export function useReloadOnReconnect(reload: () => unknown, { failed = false }: { failed?: boolean } = {}) {
  const reconnects = useReconnects();
  const inView = useInView();
  const first = useRef(reconnects);
  const latest = useRef({ reload, failed, inView });
  latest.current = { reload, failed, inView };

  useEffect(() => {
    if (reconnects === first.current) return;
    first.current = reconnects;
    if (latest.current.failed || latest.current.inView) void latest.current.reload();
  }, [reconnects]);
}
