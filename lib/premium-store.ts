// The App Store connection for the Premium screens, one for the whole app.
//
// startStore connects once and every caller shares that answer. It is the
// first store call the app makes on a screen: useIAP (app/premium-plan.tsx)
// mounts only after it has answered. useIAP asks for a promoted product on a
// background thread just before it connects, and with OpenIAP's shared module
// not made yet the two calls froze the app (10 December, see
// patches/expo-iap+5.0.0.patch). Connecting here first, alone, makes that
// module before any such call.
//
// holdStore counts the screens using the connection: the last one to let go
// ends it. When a connection ends (useIAP ends its own on unmount), the shared
// answer is dropped so the next caller connects again instead of trusting a
// stale "connected".
//
// The store's display prices are kept here too, so Account > Premium and the
// plans screen show the same string (F6) without each holding a connection.
import { endConnection, initConnection } from 'expo-iap';

/** The longest the plans screen waits for its opening slide to report its
 *  end before it starts the store anyway, so a missed event never leaves the
 *  screen without its store. */
export const STORE_START_FALLBACK_MS = 1000;

let starting: Promise<boolean> | null = null;
let holders = 0;
const prices = new Map<string, string>();
const priceListeners = new Set<() => void>();

/** Connects to the store, once for every caller. A failed or refused
 *  connection is not kept: the next caller tries again. */
export function startStore(): Promise<boolean> {
  if (starting) return starting;
  const attempt: Promise<boolean> = initConnection().then(
    (connected) => {
      if (!connected && starting === attempt) starting = null;
      return connected;
    },
    (error: unknown) => {
      if (starting === attempt) starting = null;
      throw error;
    },
  );
  starting = attempt;
  return attempt;
}

/** The connection has ended: the next startStore connects again. */
export function storeEnded(): void {
  starting = null;
}

/** A screen uses the connection until it calls the returned release. When
 *  the last screen lets go, the connection ends. */
export function holdStore(): () => void {
  holders += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holders -= 1;
    if (holders > 0) return;
    storeEnded();
    endConnection().catch(() => {
      // Already ended (useIAP ends its own): nothing to do.
    });
  };
}

/** Keeps the store's display price for each product it returned. */
export function noteStorePrices(products: readonly { id: string; displayPrice?: string | null }[]): void {
  let changed = false;
  for (const product of products) {
    if (!product.displayPrice || prices.get(product.id) === product.displayPrice) continue;
    prices.set(product.id, product.displayPrice);
    changed = true;
  }
  if (changed) priceListeners.forEach((listener) => listener());
}

/** The store's last display price for this product, or null. */
export function storePriceFor(productId: string): string | null {
  return prices.get(productId) ?? null;
}

export function subscribeStorePrices(listener: () => void): () => void {
  priceListeners.add(listener);
  return () => {
    priceListeners.delete(listener);
  };
}

/** For tests. */
export function resetPremiumStoreForTests(): void {
  starting = null;
  holders = 0;
  prices.clear();
  priceListeners.clear();
}
