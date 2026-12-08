import { deepLinkToSubscriptions, ErrorCode, useIAP } from 'expo-iap';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { PlansView } from '@/components/premium/plans-view';
import { useAdsLive } from '@/lib/ads';
import { describeFunctionError } from '@/lib/edge-functions';
import { t } from '@/lib/i18n';
import { syncPremiumIconAfterPurchase } from '@/lib/premium-icon';
import {
  PERSONAL_PREMIUM_SKU,
  PERSONAL_PREMIUM_SKUS,
  premiumPlans,
  premiumTier,
  verifyPurchaseOnServer,
  warnIfPremiumPriceDiffers,
} from '@/lib/premium';
import { useRules } from '@/lib/use-rules';
import { useProfile } from '@/lib/use-profile';

/** The Premium screen: Basic, Premium and Premium Plus (P1, image 22). Team
 *  Premium is dropped (Panos, 7 December), so every link opens these plans;
 *  an old ?plan=team-… link does too. */
export default function PremiumPlanScreen() {
  return <PersonalPlans />;
}

/** Premium and Premium Plus: one subscription group, so buying the higher
 *  plan upgrades at once and a lower one (from the store's settings) takes
 *  effect at the next renewal. The server sets the tier only after Apple
 *  confirms (verify-purchase); the app never decides it. */
function PersonalPlans() {
  const profile = useProfile();
  const rulesState = useRules().state;
  // Premium Plus is offered only while ads are live (app_rules.ads_live).
  const adsLive = useAdsLive();
  const rules = rulesState.status === 'ready' ? rulesState.rules : null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { connected, subscriptions, fetchProducts, requestPurchase, finishTransaction, restorePurchases } = useIAP({
    onError: (connectionError) => setError(t('premium.errors.connection', { message: connectionError.message })),
    onPurchaseSuccess: async (purchase) => {
      if (!PERSONAL_PREMIUM_SKUS.includes(purchase.productId) || !purchase.transactionId) return;
      setBusy(true);
      setError(null);
      const result = await verifyPurchaseOnServer(purchase.transactionId, purchase.productId);
      if (result.error || !result.data?.active) {
        // Left unfinished on purpose: StoreKit replays an unfinished
        // transaction on the next launch, so a transient verify failure
        // gets a free retry instead of silently losing the purchase.
        setBusy(false);
        setError(result.error ? await describeFunctionError(result.error) : t('premium.errors.appleVerify'));
        return;
      }
      await finishTransaction({ purchase, isConsumable: false });
      setBusy(false);
      profile.reload();
      router.back();
      // The Premium app icon, from the server's is_premium (both paid
      // plans). Last, once the purchase is finished: on Android switching
      // the icon may end the app.
      void syncPremiumIconAfterPurchase();
    },
    onPurchaseError: (purchaseError) => {
      setBusy(false);
      if (purchaseError.code === ErrorCode.UserCancelled) return;
      setError(purchaseError.message);
    },
  });

  useEffect(() => {
    if (connected) fetchProducts({ skus: PERSONAL_PREMIUM_SKUS, type: 'subs' });
  }, [connected, fetchProducts]);

  // The store's live prices (F6): a plan the store didn't return has none.
  const prices: Record<string, string | null> = Object.fromEntries(
    subscriptions.map((product) => [product.id, product.displayPrice ?? null]),
  );
  const livePremium = prices[PERSONAL_PREMIUM_SKU] ?? null;
  useEffect(() => {
    warnIfPremiumPriceDiffers(livePremium, rules?.premium_price_label);
  }, [livePremium, rules?.premium_price_label]);

  const tier = premiumTier(profile);

  async function upgrade(sku: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await requestPurchase({ request: { apple: { sku } }, type: 'subs' });
      // Outcome arrives via onPurchaseSuccess/onPurchaseError above.
    } catch (requestError) {
      setBusy(false);
      setError(requestError instanceof Error ? requestError.message : t('premium.errors.start'));
    }
  }

  async function manage() {
    try {
      await deepLinkToSubscriptions();
    } catch {
      setError(t('premium.errors.subscriptions'));
    }
  }

  return (
    <PlansView
      plans={premiumPlans({ adsLive, rules, prices, tier })}
      tier={tier}
      busy={busy}
      error={error}
      purchasable={Platform.OS === 'ios'}
      connected={connected}
      onUpgrade={upgrade}
      onManage={manage}
      onRestore={() => restorePurchases()}
      onClose={() => router.back()}
    />
  );
}
