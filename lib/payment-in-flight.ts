// A share's payment in flight (phone test, 11 December). Stripe's sheet can
// succeed a while before its verified webhook reaches our server, and until
// then the server still says the share is pending (spec 13: payment state
// changes only from verified webhooks). The app remembers, in memory only,
// the shares whose sheet it saw succeed, or that create-share-payment
// answered already_paid for (Stripe has it: another phone, or after a
// restart). Screens then show "Confirming your payment…" in place of Pay and
// ask the server again, as the order screen does (app/venue/order-sent.tsx).
//
// This memory only changes what the screens show. Nothing from it is ever
// sent to the server, and it never says paid: only the server's read does.
// It is forgotten when the app restarts, and each share 3 minutes after it
// was marked (Panos, 11 December), so Pay comes back if a payment silently
// failed. Pay is safe then: if Stripe has it after all, create-share-payment
// answers already_paid and the share is marked again.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

/** How long a share stays in flight after it was marked. */
export const FORGET_AFTER_MS = 3 * 60_000;

/** Each share with when it was marked (Date.now()), and its forget timer. */
const shares = new Map<string, { at: number; timer: ReturnType<typeof setTimeout> }>();
let snapshot: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

function fresh(at: number) {
  return Date.now() - at < FORGET_AFTER_MS;
}

/** The shares marked less than 3 minutes ago. The same set object while
 *  nothing changed, so screens re-render only when it does. */
function current(): ReadonlySet<string> {
  const ids = [...shares].filter(([, s]) => fresh(s.at)).map(([id]) => id);
  if (ids.length !== snapshot.size || ids.some((id) => !snapshot.has(id))) snapshot = new Set(ids);
  return snapshot;
}

function changed() {
  current();
  listeners.forEach((listener) => listener());
}

/** Stripe's sheet succeeded for this share (or the server said Stripe has
 *  it). Marking again starts its 3 minutes again. */
export function markShareInFlight(shareId: string | null | undefined) {
  if (!shareId) return;
  const before = shares.get(shareId);
  if (before) clearTimeout(before.timer);
  const at = Date.now();
  // The timer tells the screens; the age check in current() covers an app
  // that was asleep when it was due.
  const timer = setTimeout(() => {
    if (shares.get(shareId)?.at === at) clearShareInFlight(shareId);
  }, FORGET_AFTER_MS);
  shares.set(shareId, { at, timer });
  changed();
}

export function clearShareInFlight(shareId: string | null | undefined) {
  const share = shareId ? shares.get(shareId) : undefined;
  if (!shareId || !share) return;
  clearTimeout(share.timer);
  shares.delete(shareId);
  changed();
}

export function isShareInFlight(shareId: string | null | undefined): boolean {
  const share = shareId ? shares.get(shareId) : undefined;
  return share ? fresh(share.at) : false;
}

/** Forgets the share once the server's read no longer says pending (held,
 *  paid, or anything else the webhook or the server set). */
export function settleShareInFlight(shareId: string | null | undefined, status: string | null | undefined) {
  if (status && status !== 'pending') clearShareInFlight(shareId);
}

/** For tests. */
export function resetSharesInFlight() {
  shares.forEach((share) => clearTimeout(share.timer));
  shares.clear();
  changed();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The shares in flight; re-renders when one is added or forgotten. */
export function useSharesInFlight(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, current);
}

/** create-share-payment's already_paid: Stripe already has this payment. */
export function isAlreadyPaid(outcome: { status: string; message?: string; code?: string }): boolean {
  return outcome.status === 'error' && outcome.code === 'already_paid';
}

// ---- Waiting for the webhook -------------------------------------------------

/** How often, and how many times, to ask the server again (as the order
 *  screen does, app/venue/order-sent.tsx). */
export const CHECK_EVERY_MS = 2000;
export const CHECKS = 6;

export type ConfirmPhase = 'confirming' | 'not_confirmed';

/** What a screen shows in place of Pay while a payment is in flight. */
export type PaymentConfirming = { phase: ConfirmPhase; onRetry: () => void };

/** While `active`, calls `refresh` every CHECK_EVERY_MS, CHECKS times; then
 *  the phase is not_confirmed until retry(), which asks at once and starts
 *  over. `refresh` should keep what is on screen while it loads. */
export function usePaymentConfirmation(active: boolean, refresh: () => unknown): { phase: ConfirmPhase; retry: () => void } {
  const [phase, setPhase] = useState<ConfirmPhase>('confirming');
  const [round, setRound] = useState(0);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    setPhase('confirming');
    if (!active) return;
    let checks = 0;
    const timer = setInterval(() => {
      if (checks >= CHECKS) {
        clearInterval(timer);
        setPhase('not_confirmed');
        return;
      }
      checks += 1;
      void refreshRef.current();
    }, CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [active, round]);

  const retry = useCallback(() => {
    setRound((r) => r + 1);
    void refreshRef.current();
  }, []);

  return { phase, retry };
}
