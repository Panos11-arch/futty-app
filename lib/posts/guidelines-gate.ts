// S7b: "guidelines first". Before a player's first post or comment (and
// again when the guidelines version changes) the guidelines screen opens; the
// post or comment waits here and is sent only once they tap "I agree" and the
// server has stored it. Leaving the screen any other way sends nothing.
import { router } from 'expo-router';

import { GUIDELINES_HREF } from '@/lib/posts/links';

let pending: ((agreed: boolean) => void) | null = null;

/** Opens the guidelines; resolves true once agreed, false if they leave. */
export function requestGuidelines(): Promise<boolean> {
  pending?.(false);
  return new Promise<boolean>((resolve) => {
    pending = resolve;
    router.push(GUIDELINES_HREF);
  });
}

/** Called by the guidelines screen: true after "I agree" is stored, false when it closes without. */
export function settleGuidelines(agreed: boolean) {
  const resolve = pending;
  pending = null;
  resolve?.(agreed);
}
