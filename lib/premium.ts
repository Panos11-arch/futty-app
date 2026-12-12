import { Platform } from 'react-native';

import { readFunctionError, wordsForReason } from '@/lib/edge-functions';
import { t } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { type AppRules, eurosText } from '@/lib/rules';
import { supabase } from '@/lib/supabase';

// Team Premium is dropped (Panos, 7 December): every player needs his own
// Premium to play in leagues and tournaments (EFEK stays free), so there is
// no team plan any more. Which league formats are open is a server rule
// (app_rules, read by leagueFormatOpen in lib/leagues.ts).

type ProfileState = { status: string; profile?: { is_premium?: boolean | null; premium_tier?: string | null } };

/** P1 (decided by Panos, 22 November): Basic (free), Premium and Premium Plus. */
export type PremiumTier = 'basic' | 'premium' | 'premium_plus';

const TIER_RANK: Record<PremiumTier, number> = { basic: 0, premium: 1, premium_plus: 2 };

/** The signed-in player's plan, from the server's profiles.premium_tier
 *  (set only by verified purchases); null until it has loaded. */
export function premiumTier(state: ProfileState): PremiumTier | null {
  if (state.status !== 'ready') return null;
  const tier = state.profile?.premium_tier;
  if (tier === 'basic' || tier === 'premium' || tier === 'premium_plus') return tier;
  return state.profile?.is_premium === true ? 'premium' : 'basic';
}

/**
 * Whether the signed-in player is on Premium, from the server's
 * profiles.is_premium (read through useProfile()): null until it has loaded.
 * The Card button, the Futty logo and the Premium screen all ask here, so a
 * new plan (Premium Plus) changes one function. Team Premium belongs to a
 * team, not the player, and doesn't count.
 */
export function isPremiumPlayer(state: ProfileState): boolean | null {
  if (state.status !== 'ready') return null;
  return state.profile?.is_premium === true;
}

// Premium's booking window, price and service fee are spec 13's rules
// (public.app_rules, P10): read them through lib/rules.ts, never copy them
// here. book_slot enforces the windows; Premium comes only from
// profiles.is_premium.

// Must match the auto-renewable subscription's Product ID created in App
// Store Connect (Features > Subscriptions — NOT the In-App Purchases
// section, that's for consumables/non-consumables only). premium_monthly
// (no suffix) was accidentally created as a Non-Consumable and is
// permanently stuck that way — premium_monthly_v2 is the real subscription.
export const PERSONAL_PREMIUM_SKU = 'premium_monthly_v2';

/** P1: Premium Plus, in the same subscription group ("Futty Premium
 *  Monthly"), ranked above Premium so upgrades and downgrades work. */
export const PREMIUM_PLUS_SKU = 'premium_plus_monthly';

/** Both personal plans, as the store is asked for them. */
export const PERSONAL_PREMIUM_SKUS = [PERSONAL_PREMIUM_SKU, PREMIUM_PLUS_SKU];

export type PremiumPlanCard = {
  id: PremiumTier;
  /** The store product; none for Basic. */
  sku: string | null;
  title: string;
  price: string;
  perks: string[];
  current: boolean;
};

/**
 * The Premium screen's plans (image 22): Basic, Premium and Premium Plus,
 * labels only. Prices are the store's live prices (F6); Premium falls back
 * to the rules' label while the store loads. Premium Plus shows only once
 * the store returns its product: it goes on sale with ads (G4), and until
 * then there is no Plus card at all, never an empty one. It's offered only
 * while ads are live (app_rules.ads_live, 1 December: it sells "No ads"); a
 * player already on it still sees his plan.
 */
export function premiumPlans({
  adsLive,
  rules,
  prices,
  tier,
}: {
  /** app_rules.ads_live, from the server (lib/ads.ts useAdsLive). */
  adsLive: boolean;
  rules: AppRules | null;
  /** The store's display price per product it returned. */
  prices: Partial<Record<string, string | null>>;
  tier: PremiumTier | null;
}): PremiumPlanCard[] {
  const plans: PremiumPlanCard[] = [
    {
      id: 'basic',
      sku: null,
      title: t('premium.plan.basic'),
      price: t('premium.plan.free'),
      // Premium to play (Panos, 7 December): leagues and tournaments need Premium; EFEK is free.
      perks: [t('premiumToPlay.basicBook'), t('premiumToPlay.basicEfek')],
      current: tier === 'basic',
    },
    {
      id: 'premium',
      sku: PERSONAL_PREMIUM_SKU,
      title: t('premium.plan.premium'),
      price: personalPremiumPriceLabel(rules, prices[PERSONAL_PREMIUM_SKU] ?? null),
      perks: personalPremiumPerks(rules),
      current: tier === 'premium',
    },
  ];
  const plusPrice = prices[PREMIUM_PLUS_SKU];
  if (plusPrice && (adsLive || tier === 'premium_plus')) {
    plans.push({
      id: 'premium_plus',
      sku: PREMIUM_PLUS_SKU,
      title: t('premium.plan.plus'),
      price: t('premium.perMonth', { price: priceInAppFormat(plusPrice) }),
      // "No ads" is the plan's label only: there are no ads yet (G4), so nothing more is promised.
      perks: [t('premium.plan.everything'), t('premium.plan.noAds')],
      current: tier === 'premium_plus',
    });
  }
  return plans;
}

/** What the button does for the plan picked: buy a higher plan (Upgrade),
 *  or open the store's subscription settings for the current or a lower
 *  plan (Manage: a downgrade starts at the next renewal). Nothing on Basic
 *  for a Basic player. */
export function planAction(selected: PremiumTier, tier: PremiumTier): 'upgrade' | 'manage' | null {
  if (selected === 'basic' && tier === 'basic') return null;
  return TIER_RANK[selected] > TIER_RANK[tier] ? 'upgrade' : 'manage';
}

/** The plan picked when the screen opens: the player's own (re-check N11). */
export function defaultPlan(plans: PremiumPlanCard[], tier: PremiumTier): PremiumTier {
  // Re-check N11: the current plan is the one selected, next to its
  // «Τρέχον» tag; the player picks another to change.
  return plans.some((p) => p.id === tier) ? tier : (plans[0]?.id ?? tier);
}

/** Bug hunt bug 3: Premium can be bought on iOS only for now. Elsewhere
 *  the app never asks the store for anything (no products, no connection),
 *  so no raw store error can show. */
export function premiumStoreAvailable(os: string = Platform.OS): boolean {
  return os === 'ios';
}

const EURO_BEFORE = /^\s*€\s*(\d{1,4})(?:[.,](\d{2}))?\s*$/;
const EURO_AFTER = /^\s*(\d{1,4})(?:[.,](\d{2}))?\s*€\s*$/;

/** Bug hunt bug 3: a euro price in the app's money format («4,99 €» in
 *  Greek, "€4.99" in English), whether it came as "€4.99" or "4,99 €".
 *  Only the look changes: the amount is the label's own. Any other currency
 *  (an App Store elsewhere) is shown as the store wrote it. */
export function priceInAppFormat(price: string): string {
  const match = EURO_BEFORE.exec(price) ?? EURO_AFTER.exec(price);
  if (!match) return price;
  return eurosText(Number(match[1]) * 100 + Number(match[2] ?? 0));
}

/** "€4.99/mo": the store's live price once it has loaded, otherwise the
 *  label in the rules; empty (a placeholder) when neither is there yet.
 *  In the app's money format (bug hunt bug 3). */
export function personalPremiumPriceLabel(rules: AppRules | null, livePrice?: string | null): string {
  const price = livePrice ?? rules?.premium_price_label;
  return price ? t('premium.perMonth', { price: priceInAppFormat(price) }) : '';
}

/** Whether the store's live price and the rules' label are different
 *  amounts. Only the digits are compared, so "4,99 €" and "€4.99" match. */
export function premiumPriceMismatch(livePrice: string | null | undefined, rulesLabel: string | null | undefined): boolean {
  if (!livePrice || !rulesLabel) return false;
  const digits = (price: string) => price.replace(/\D/g, '');
  return digits(livePrice) !== digits(rulesLabel);
}

/** In development builds only: a console warning when App Store Connect's
 *  price and app_rules.premium_price_label disagree (they did: €3.99 vs
 *  5,99 €), so the founders fix one of them. Players always see the store's
 *  price once it loads (personalPremiumPriceLabel). */
export function warnIfPremiumPriceDiffers(
  livePrice: string | null | undefined,
  rulesLabel: string | null | undefined,
  isDev: boolean = __DEV__
): void {
  if (isDev && premiumPriceMismatch(livePrice, rulesLabel)) {
    console.warn(
      `Personal Premium: the store's price (${livePrice}) differs from app_rules.premium_price_label (${rulesLabel}). Fix App Store Connect or the rule.`
    );
  }
}

/** What Personal Premium gives, from the rules: playing in leagues and
 *  tournaments (Panos, 7 December), La Rouleta (the captain books it,
 *  pay_la_rouleta; joining a team's post needs Premium,
 *  pay_rouleta_team_posts), the booking window and the service fee on the
 *  player's own spot (spec 13), and nothing else. Without rules yet,
 *  none, as before: the booking perks carry a number from the rules. */
export function personalPremiumPerks(rules: AppRules | null): string[] {
  // Only perks that exist: nothing "coming soon" is sold with the subscription (App Review 3.1.2, 2.3.1).
  return rules
    ? [
        t('premiumToPlay.playLeagues'),
        t('premiumToPlay.playRouleta'),
        tCount('premium.perks.bookAhead', rules.window_premium_days, { standard: rules.window_standard_days }),
        rules.fee_premium_cents === 0
          ? t('premium.perks.noFee')
          : t('premium.perks.fee', {
              fee: eurosText(rules.fee_premium_cents),
              usual: eurosText(rules.fee_each_pays_cents),
            }),
      ]
    : [];
}

// There is deliberately no client-side setPremium() here anymore.
// profiles.is_premium is now locked down (supabase/legacy/premium-payments.sql
// revokes client UPDATE access to that column) and can only be set by the
// verify-purchase / apple-server-notifications Edge Functions after
// confirming a real purchase directly with Apple — this just calls that
// function. supabase.functions.invoke attaches the caller's session token
// automatically, which is what verify-purchase uses to identify who to grant
// Premium to (see supabase/functions/verify-purchase/index.ts).
/** verify-purchase's `reason` codes and their words (N4c-3). */
const VERIFY_ERROR_KEYS: Record<string, string> = {
  missing_transaction: 'premium.errors.verify.missingTransaction',
  not_premium_plan: 'premium.errors.verify.notPremiumPlan',
  apple_unverified: 'premium.errors.verify.appleUnverified',
  transaction_mismatch: 'premium.errors.verify.transactionMismatch',
  subscription_belongs_to_another_player: 'premium.errors.verify.subscriptionTaken',
  save_failed: 'premium.errors.verify.saveFailed',
};

/** The words for a failed verify-purchase call, in the app's language: the
 *  words for its `reason`, the general line for an unknown code, or the
 *  server's own text from a function not yet redeployed with codes. */
export async function describeVerifyError(error: unknown): Promise<string> {
  const { message, reason } = await readFunctionError(error);
  return wordsForReason(reason, message, VERIFY_ERROR_KEYS);
}

export async function verifyPurchaseOnServer(transactionId: string, productId: string) {
  return supabase.functions.invoke<{ active: boolean }>('verify-purchase', {
    body: { transactionId, productId },
  });
}
