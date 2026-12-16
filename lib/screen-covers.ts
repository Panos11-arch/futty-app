// What covers the app's screens right now: each Sheet, each full-screen or
// pop-up Modal and the Kick-off animation counts while it is on screen. A
// pop-up the app shows by itself (the push ask, Panos 16 December) waits
// until nothing covers the screen: iOS shows one Modal at a time, and a Modal
// opened over one that is closing never appears (components/ui/sheet.tsx
// onDismissed). It only says when to wait; nothing else reads it.
import { useEffect } from 'react';

let count = 0;
const listeners = new Set<() => void>();

function change(by: number) {
  count += by;
  listeners.forEach((listener) => listener());
}

/** How many covers are on screen now. */
export function openCovers(): number {
  return count;
}

/** Calls listener each time the count changes; returns the way to stop. */
export function subscribeCovers(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Counts the calling component as a cover while on is true (a Sheet: while
 *  its Modal is mounted, the slide out included). */
export function useScreenCover(on: boolean) {
  useEffect(() => {
    if (!on) return;
    change(1);
    return () => change(-1);
  }, [on]);
}
