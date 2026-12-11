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
// It is forgotten when the app restarts.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

const shares = new Set<string>();
let snapshot: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

function changed() {
  snapshot = new Set(shares);
  listeners.forEach((listener) => listener());
}

/** Stripe's sheet succeeded for this share (or the server said Stripe has it). */
export function markShareInFlight(shareId: string | null | undefined) {
  if (!shareId || shares.has(shareId)) return;
  shares.add(shareId);
  changed();
}

export function clearShareInFlight(shareId: string | null | undefined) {
  if (shareId && shares.delete(shareId)) changed();
}

export function isShareInFlight(shareId: string | null | undefined): boolean {
  return shareId ? shares.has(shareId) : false;
}

/** Forgets the share once the server's read no longer says pending (held,
 *  paid, or anything else the webhook or the server set). */
export function settleShareInFlight(shareId: string | null | undefined, status: string | null | undefined) {
  if (status && status !== 'pending') clearShareInFlight(shareId);
}

/** For tests. */
export function resetSharesInFlight() {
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
  return useSyncExternalStore(subscribe, () => snapshot);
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
