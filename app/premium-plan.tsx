import { deepLinkToSubscriptions, ErrorCode, useIAP } from 'expo-iap';
import { router, useNavigation } from 'expo-router';
import { useEffect, useRef, useState, type MutableRefObject } from 'react';

import { PlansView } from '@/components/premium/plans-view';
import { useAdsLive } from '@/lib/ads';
import { t } from '@/lib/i18n';
import { syncPremiumIconAfterPurchase } from '@/lib/premium-icon';
import {
  describeVerifyError,
  PERSONAL_PREMIUM_SKU,
  PERSONAL_PREMIUM_SKUS,
  premiumPlans,
  premiumStoreAvailable,
  premiumTier,
  verifyPurchaseOnServer,
  warnIfPremiumPriceDiffers,
} from '@/lib/premium';
import { holdStore, noteStorePrices, startStore, STORE_START_FALLBACK_MS, storeEnded } from '@/lib/premium-store';
import { useRules } from '@/lib/use-rules';
import { useProfile } from '@/lib/use-profile';

/** The Premium screen: Basic, Premium and Premium Plus (P1, image 22). Team
 *  Premium is dropped (Panos, 7 December), so every link opens these plans;
 *  an old ?plan=team-… link does too. */
export default function PremiumPlanScreen() {
  return <PersonalPlans />;
}

type StoreStart = 'waiting' | 'connected' | 'unavailable' | 'failed';

/** What the store part of the screen hands up to the plans: data only. */
type StoreSessionState = {
  connected: boolean;
  /** The store's display price per product it returned. */
  prices: Record<string, string | null>;
  /** The store has answered for the prices (with them or without). */
  pricesSettled: boolean;
};

/** useIAP's purchase and restore, read when the player taps (a ref, so a
 *  new function from useIAP never re-renders the plans). */
type StoreActions = Pick<ReturnType<typeof useIAP>, 'requestPurchase' | 'restorePurchases'>;

/** Premium and Premium Plus: one subscription group, so buying the higher
 *  plan upgrades at once and a lower one (from the store's settings) takes
 *  effect at the next renewal. The server sets the tier only after Apple
 *  confirms (verify-purchase); the app never decides it.
 *
 *  The screen opens at once with its plans; the store starts only after the
 *  opening slide (10 December: connecting while it opened froze the app). */
function PersonalPlans() {
  const profile = useProfile();
  const rulesState = useRules().state;
  // Premium Plus is offered only while ads are live (app_rules.ads_live).
  const adsLive = useAdsLive();
  const rules = rulesState.status === 'ready' ? rulesState.rules : null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const opened = useOpened();
  const [start, setStart] = useState<StoreStart>('waiting');
  const [session, setSession] = useState<StoreSessionState | null>(null);
  const actions = useRef<StoreActions | null>(null);

  // Bug hunt bug 3: purchases are iOS only for now. Elsewhere the store is
  // never asked for anything: the plans and perks show, with the rules' price.
  const purchasable = premiumStoreAvailable();

  // This screen uses the store connection while it is open.
  useEffect(() => (purchasable ? holdStore() : undefined), [purchasable]);

  useEffect(() => {
    if (!purchasable) {
      setStart('unavailable');
      return;
    }
    if (!opened) return;
    let live = true;
    startStore().then(
      (connected) => {
        if (live) setStart(connected ? 'connected' : 'unavailable');
      },
      () => {
        if (!live) return;
        setStart('failed');
        // Plain words, never the store's own text (bug hunt bug 3).
        setError(t('premium.errors.connection'));
      },
    );
    return () => {
      live = false;
    };
  }, [opened, purchasable]);

  const connected = session?.connected ?? false;
  // The store's live prices (F6): a plan the store didn't return has none.
  const prices = session?.prices ?? {};
  const pricesLoading = start === 'waiting' || (start === 'connected' && !session?.pricesSettled);
  const livePremium = prices[PERSONAL_PREMIUM_SKU] ?? null;
  useEffect(() => {
    warnIfPremiumPriceDiffers(livePremium, rules?.premium_price_label);
  }, [livePremium, rules?.premium_price_label]);

  const tier = premiumTier(profile);

  async function upgrade(sku: string) {
    const store = actions.current;
    if (busy || !store) return;
    setBusy(true);
    setError(null);
    try {
      await store.requestPurchase({ request: { apple: { sku } }, type: 'subs' });
      // Outcome arrives via onPurchaseSuccess/onPurchaseError in StoreSession.
    } catch {
      setBusy(false);
      setError(t('premium.errors.start'));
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
    <>
      {start === 'connected' ? (
        <StoreSession onState={setSession} actions={actions} setBusy={setBusy} setError={setError} reloadProfile={profile.reload} />
      ) : null}
      <PlansView
        plans={premiumPlans({ adsLive, rules, prices, tier })}
        tier={tier}
        busy={busy}
        error={error}
        purchasable={purchasable}
        connected={connected}
        pricesLoading={pricesLoading}
        onUpgrade={upgrade}
        onManage={manage}
        onRestore={() => actions.current?.restorePurchases()}
        onClose={() => router.back()}
      />
    </>
  );
}

/** True once the screen's opening slide has ended (or after
 *  STORE_START_FALLBACK_MS, whichever comes first). */
function useOpened(): boolean {
  const navigation = useNavigation() as unknown as {
    addListener: (type: 'transitionEnd', listener: (event: { data?: { closing?: boolean } }) => void) => () => void;
  };
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (opened) return;
    const timer = setTimeout(() => setOpened(true), STORE_START_FALLBACK_MS);
    const unsubscribe = navigation.addListener('transitionEnd', (event) => {
      if (!event.data?.closing) setOpened(true);
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [navigation, opened]);
  return opened;
}

/** The store's purchase flow, mounted once the shared connection is up
 *  (lib/premium-store.ts). Renders nothing; hands its state up. */
function StoreSession({
  onState,
  actions,
  setBusy,
  setError,
  reloadProfile,
}: {
  onState: (state: StoreSessionState) => void;
  actions: MutableRefObject<StoreActions | null>;
  setBusy: (busy: boolean) => void;
  setError: (error: string | null) => void;
  reloadProfile: () => void;
}) {
  const [settled, setSettled] = useState(false);
  const { connected, subscriptions, fetchProducts, requestPurchase, finishTransaction, restorePurchases } = useIAP({
    onError: () => {
      setSettled(true);
      setError(t('premium.errors.connection'));
    },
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
        setError(result.error ? await describeVerifyError(result.error) : t('premium.errors.appleVerify'));
        return;
      }
      await finishTransaction({ purchase, isConsumable: false });
      setBusy(false);
      reloadProfile();
      router.back();
      // The Premium app icon, from the server's is_premium (both paid
      // plans). Last, once the purchase is finished: on Android switching
      // the icon may end the app.
      void syncPremiumIconAfterPurchase();
    },
    onPurchaseError: (purchaseError) => {
      setBusy(false);
      if (purchaseError.code === ErrorCode.UserCancelled) return;
      // Plain words, never the store's own text (bug hunt bug 3).
      setError(t('premium.errors.purchase'));
    },
  });

  useEffect(() => {
    if (!connected) return;
    let live = true;
    Promise.resolve(fetchProducts({ skus: PERSONAL_PREMIUM_SKUS, type: 'subs' }))
      .catch(() => {
        // No prices: the rules' label stands in.
      })
      .finally(() => {
        if (live) setSettled(true);
      });
    return () => {
      live = false;
    };
  }, [connected, fetchProducts]);

  // useIAP ends the store connection when this unmounts: the next screen
  // that needs the store connects again.
  useEffect(() => () => storeEnded(), []);

  // The prices by content, not by array: a new array with the same prices
  // must not hand the same state up again (that would re-render forever).
  const priceKey = JSON.stringify(subscriptions.map((product) => [product.id, product.displayPrice ?? null]));

  actions.current = { requestPurchase, restorePurchases };
  useEffect(
    () => () => {
      actions.current = null;
    },
    [actions],
  );

  useEffect(() => {
    const entries = JSON.parse(priceKey) as [string, string | null][];
    noteStorePrices(entries.map(([id, displayPrice]) => ({ id, displayPrice })));
    onState({ connected, prices: Object.fromEntries(entries), pricesSettled: settled });
  }, [connected, priceKey, settled, onState]);

  return null;
}
