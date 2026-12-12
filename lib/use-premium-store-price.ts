// The App Store's live price for Personal Premium (premium_monthly_v2), for
// every screen that shows it (F6): the Go Premium list and the plan sheet
// show the same string. null until the store has answered (or when it isn't
// connected): callers fall back to the rules' label through
// personalPremiumPriceLabel.
//
// One fetch through the shared connection (lib/premium-store.ts), not a
// useIAP of its own: closing the plans screen (whose useIAP ends the store
// connection) no longer leaves this screen holding a dead connection, and
// the price stays.
import { fetchProducts } from 'expo-iap';
import { useEffect, useSyncExternalStore } from 'react';

import { PERSONAL_PREMIUM_SKU, premiumStoreAvailable, warnIfPremiumPriceDiffers } from '@/lib/premium';
import { holdStore, noteStorePrices, startStore, storePriceFor, subscribeStorePrices } from '@/lib/premium-store';

const personalPrice = () => storePriceFor(PERSONAL_PREMIUM_SKU);

export function usePremiumStorePrice(rulesLabel: string | null | undefined): string | null {
  const livePrice = useSyncExternalStore(subscribeStorePrices, personalPrice, personalPrice);

  useEffect(() => {
    // Bug hunt bug 3: no store off iOS, so no «Failed to query product».
    if (!premiumStoreAvailable()) return;
    const release = holdStore();
    let live = true;
    (async () => {
      if (!(await startStore()) || !live) return;
      const products = await fetchProducts({ skus: [PERSONAL_PREMIUM_SKU], type: 'subs' });
      if (live) noteStorePrices((products ?? []) as { id: string; displayPrice?: string | null }[]);
    })().catch(() => {
      // No store (offline, no Apple Account): the rules' label stands in.
    });
    return () => {
      live = false;
      release();
    };
  }, []);

  useEffect(() => {
    warnIfPremiumPriceDiffers(livePrice, rulesLabel);
  }, [livePrice, rulesLabel]);

  return livePrice;
}
