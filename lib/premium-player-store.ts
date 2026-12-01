// Whether the signed-in player is on Premium, read once for the whole app
// (the Card button and every Futty logo ask here: an inbox with 50 logos makes
// one read, not 50). The server decides (profiles.is_premium, through
// isPremiumPlayer). Every read of the player's own profile (useProfile)
// writes its answer here too, so the reload after a Premium purchase switches
// every logo at once. An answer belongs to one player: another player signing
// in on this phone starts from Basic until his own answer arrives.
import { isPremiumPlayer } from '@/lib/premium';
import { supabase } from '@/lib/supabase';

type Answer = { userId: string; premium: boolean };

let answer: Answer | null = null;
let reading: { userId: string; done: Promise<void> } | null = null;
const listeners = new Set<() => void>();

export function subscribePremiumPlayer(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The last answer for this player, or null when there's none yet. */
export function premiumPlayerFor(userId: string | null | undefined): boolean | null {
  return userId && answer?.userId === userId ? answer.premium : null;
}

/** Whether this player has an answer, or a read for one under way. */
export function premiumPlayerKnown(userId: string): boolean {
  return answer?.userId === userId || reading?.userId === userId;
}

/** The server's answer for this player, from any read of his profile. */
export function notePremiumPlayer(userId: string, premium: boolean): void {
  if (answer?.userId === userId && answer.premium === premium) return;
  answer = { userId, premium };
  listeners.forEach((listener) => listener());
}

/** Reads the player's Premium from the server. A read already under way for
 *  him is shared, not repeated. A failed or empty read keeps the last answer. */
export function refreshPremiumPlayer(userId: string): Promise<void> {
  if (reading?.userId === userId) return reading.done;
  const done: Promise<void> = Promise.resolve()
    .then(() => supabase.from('profiles').select('is_premium').eq('id', userId).maybeSingle())
    .then(({ data, error }) => {
      const premium = error || !data ? null : isPremiumPlayer({ status: 'ready', profile: data });
      if (premium !== null) notePremiumPlayer(userId, premium);
    })
    .catch(() => {
      // Offline: keep the last answer.
    })
    .finally(() => {
      if (reading?.done === done) reading = null;
    });
  reading = { userId, done };
  return done;
}

/** For tests. */
export function resetPremiumPlayerForTests(): void {
  answer = null;
  reading = null;
  listeners.clear();
}
