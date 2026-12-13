// Premium to play (Panos, 7 December): Team Premium is dropped; Basic books
// pitches, joins squads and plays EFEK; Premium plays leagues and tournaments.
import {
  defaultPlan,
  isPremiumPlayer,
  PERSONAL_PREMIUM_SKU,
  PERSONAL_PREMIUM_SKUS,
  personalPremiumPerks,
  personalPremiumPriceLabel,
  planAction,
  premiumStoreAvailable,
  priceInAppFormat,
  PREMIUM_PLUS_SKU,
  premiumPlans,
  premiumTier,
} from '@/lib/premium';
import { i18n } from '@/lib/i18n';
import { SPEC_RULES } from '@/lib/rules.fixtures';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

describe('Premium to play: the plan cards', () => {
  it('Basic: book pitches and join squads, and play in EFEK', () => {
    const basic = premiumPlans({ adsLive: false, rules: SPEC_RULES, prices: {}, tier: 'basic' })[0];
    expect(basic.perks).toEqual(['Book pitches and join squads', 'Play in EFEK']);
  });

  it('Premium: leagues and tournaments first, then La Rouleta, then the booking perks', () => {
    expect(personalPremiumPerks(SPEC_RULES)).toEqual([
      'Play in leagues and tournaments',
      'Play La Rouleta: book one or join a team',
      'Book up to 14 days ahead, not just 7',
      'No service fee on your own spot',
    ]);
  });

  it('Premium in Greek: La Rouleta right after leagues and tournaments', async () => {
    await i18n.changeLanguage('el');
    try {
      const perks = personalPremiumPerks(SPEC_RULES);
      expect(perks.slice(0, 2)).toEqual(['Παίξε σε Πρωτάθλημα και Τουρνουά', 'Παίξε La Rouleta: κλείσε ένα ή μπες σε ομάδα']);
      expect(perks).toHaveLength(4);
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('Premium: no perks until the rules have loaded, as before', () => {
    expect(personalPremiumPerks(null)).toEqual([]);
  });
});

describe('premiumPriceMismatch / warnIfPremiumPriceDiffers (F6)', () => {
  const { premiumPriceMismatch, warnIfPremiumPriceDiffers } = jest.requireActual<typeof import('@/lib/premium')>('@/lib/premium');

  it('compares the amounts, whatever the store\'s format', () => {
    expect(premiumPriceMismatch('4,99 €', '€4.99')).toBe(false);
    expect(premiumPriceMismatch('€4.99', '€4.99')).toBe(false);
    expect(premiumPriceMismatch('5,99 €', '€3.99')).toBe(true);
    expect(premiumPriceMismatch('£2.79', '€3.99')).toBe(true);
  });

  it('nothing to compare yet: no mismatch', () => {
    expect(premiumPriceMismatch(null, '€3.99')).toBe(false);
    expect(premiumPriceMismatch('5,99 €', undefined)).toBe(false);
  });

  it('warns in development builds only, and only when they differ', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    warnIfPremiumPriceDiffers('5,99 €', '€3.99', true);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('5,99 €');
    warnIfPremiumPriceDiffers('5,99 €', '€3.99', false);
    warnIfPremiumPriceDiffers('4,99 €', '€4.99', true);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});

// ---- P1: two paid plans ------------------------------------------------------

describe('P1: Premium and Premium Plus', () => {
  const rules = { ...SPEC_RULES };

  it('the two store products, in one subscription group', () => {
    expect(PERSONAL_PREMIUM_SKU).toBe('premium_monthly_v2');
    expect(PREMIUM_PLUS_SKU).toBe('premium_plus_monthly');
    expect(PERSONAL_PREMIUM_SKUS).toEqual(['premium_monthly_v2', 'premium_plus_monthly']);
  });

  it('the tier from the server: loading, Basic, Premium, Premium Plus', () => {
    expect(premiumTier({ status: 'loading' })).toBeNull();
    expect(premiumTier({ status: 'ready', profile: { is_premium: false, premium_tier: 'basic' } })).toBe('basic');
    expect(premiumTier({ status: 'ready', profile: { is_premium: true, premium_tier: 'premium' } })).toBe('premium');
    expect(premiumTier({ status: 'ready', profile: { is_premium: true, premium_tier: 'premium_plus' } })).toBe('premium_plus');
    // A server without the column yet: is_premium decides.
    expect(premiumTier({ status: 'ready', profile: { is_premium: true } })).toBe('premium');
    expect(premiumTier({ status: 'ready', profile: { is_premium: false } })).toBe('basic');
  });

  it('is_premium is Premium for both paid tiers (the Card button, the logo, every Premium rule)', () => {
    expect(isPremiumPlayer({ status: 'ready', profile: { is_premium: true, premium_tier: 'premium_plus' } })).toBe(true);
    expect(isPremiumPlayer({ status: 'ready', profile: { is_premium: true, premium_tier: 'premium' } })).toBe(true);
    expect(isPremiumPlayer({ status: 'ready', profile: { is_premium: false, premium_tier: 'basic' } })).toBe(false);
  });

  it('Basic, Premium and Premium Plus with the store’s live prices, labels only; the current plan marked', () => {
    const plans = premiumPlans({
      adsLive: true,
      rules,
      prices: { premium_monthly_v2: '£4.49', premium_plus_monthly: '£7.19' },
      tier: 'premium',
    });
    expect(plans.map((p) => [p.id, p.title, p.price, p.current])).toEqual([
      ['basic', 'Basic', 'Free', false],
      ['premium', 'Premium', '£4.49/mo', true],
      ['premium_plus', 'Premium Plus', '£7.19/mo', false],
    ]);
    expect(plans[2].perks).toEqual(['Everything in Premium', 'No ads']);
    expect(plans[1].perks).toEqual(personalPremiumPerks(rules));
    expect(plans[0].sku).toBeNull();
    expect(plans[2].sku).toBe('premium_plus_monthly');
  });

  it('no Premium Plus product from the store (not on sale yet): no Plus card at all', () => {
    const plans = premiumPlans({ adsLive: true, rules, prices: { premium_monthly_v2: '€4.99' }, tier: 'basic' });
    expect(plans.map((p) => p.id)).toEqual(['basic', 'premium']);
    expect(plans[0].current).toBe(true);
  });

  it('before the store answers, Premium shows the rules’ label; Plus waits for the store', () => {
    const plans = premiumPlans({ adsLive: true, rules, prices: {}, tier: 'basic' });
    expect(plans.map((p) => [p.id, p.price])).toEqual([
      ['basic', 'Free'],
      ['premium', '€4.99/mo'],
    ]);
  });

  // One switch for ads (app_rules.ads_live, 1 December): Premium Plus sells
  // "No ads", so it's offered only once ads are live.
  describe('ads switched off', () => {
    const prices = { premium_monthly_v2: '€4.99', premium_plus_monthly: '€7.99' };

    it.each(['basic', 'premium'] as const)('%s: no Premium Plus plan, even with the store price; Basic and Premium as before', (tier) => {
      const off = premiumPlans({ adsLive: false, rules, prices, tier });
      const on = premiumPlans({ adsLive: true, rules, prices, tier });
      expect(off.map((p) => p.id)).toEqual(['basic', 'premium']);
      expect(off).toEqual(on.slice(0, 2));
      expect(defaultPlan(off, tier)).toBe(tier);
    });

    it('a player already on Premium Plus still sees his plan, as his current one', () => {
      const plans = premiumPlans({ adsLive: false, rules, prices, tier: 'premium_plus' });
      expect(plans.map((p) => [p.id, p.current])).toEqual([
        ['basic', false],
        ['premium', false],
        ['premium_plus', true],
      ]);
      expect(plans).toEqual(premiumPlans({ adsLive: true, rules, prices, tier: 'premium_plus' }));
      expect(planAction('premium_plus', 'premium_plus')).toBe('manage');
    });

    it('his plan still waits for the store price, as before', () => {
      expect(premiumPlans({ adsLive: false, rules, prices: {}, tier: 'premium_plus' }).map((p) => p.id)).toEqual(['basic', 'premium']);
    });
  });

  it('what the button does: upgrade to a higher plan, manage the current or a lower one, nothing for Basic', () => {
    expect(planAction('premium', 'basic')).toBe('upgrade');
    expect(planAction('premium_plus', 'basic')).toBe('upgrade');
    expect(planAction('premium_plus', 'premium')).toBe('upgrade');
    expect(planAction('premium', 'premium')).toBe('manage');
    expect(planAction('premium_plus', 'premium_plus')).toBe('manage');
    expect(planAction('premium', 'premium_plus')).toBe('manage');
    expect(planAction('basic', 'premium')).toBe('manage');
    expect(planAction('basic', 'basic')).toBeNull();
  });

  // Re-check N11 (r03-premium-plan): Premium's radio was on while Basic said «Τρέχον».
  it('opens on the current plan', () => {
    const all = premiumPlans({ adsLive: true, rules, prices: { premium_monthly_v2: '€4.99', premium_plus_monthly: '€7.99' }, tier: 'basic' });
    expect(defaultPlan(all, 'basic')).toBe('basic');
    expect(defaultPlan(all, 'premium')).toBe('premium');
    expect(defaultPlan(all, 'premium_plus')).toBe('premium_plus');
    const noPlus = all.filter((p) => p.id !== 'premium_plus');
    expect(defaultPlan(noPlus, 'basic')).toBe('basic');
    expect(defaultPlan(noPlus, 'premium')).toBe('premium');
  });
});

// Bug hunt 11–12 December, bug 3: Premium on Android.
describe('the price in the app\'s money format', () => {
  afterEach(() => i18n.changeLanguage('en'));

  it('Greek: «4,99 €/μήνα», from "€4.99" or "4,99 €"', async () => {
    await i18n.changeLanguage('el');
    // The app's Greek money format keeps the euro sign on the same line (a no-break space).
    const plain = (text: string) => text.replace(/\u00a0/g, ' ');
    expect(plain(personalPremiumPriceLabel({ ...SPEC_RULES, premium_price_label: '€4.99' }))).toBe('4,99 €/μήνα');
    expect(plain(priceInAppFormat('4,99\u00a0€'))).toBe('4,99 €');
  });

  it('English: "€4.99/mo"', () => {
    expect(personalPremiumPriceLabel({ ...SPEC_RULES, premium_price_label: '4,99 €' })).toBe('€4.99/mo');
    expect(priceInAppFormat('€5')).toBe('€5.00');
  });

  it('another currency stays as the store wrote it', () => {
    expect(priceInAppFormat('£2.79')).toBe('£2.79');
    expect(priceInAppFormat('US$4.99')).toBe('US$4.99');
  });
});

describe('the store, iOS only for now', () => {
  it('iOS asks the store; Android and web never do', () => {
    expect(premiumStoreAvailable('ios')).toBe(true);
    expect(premiumStoreAvailable('android')).toBe(false);
    expect(premiumStoreAvailable('web')).toBe(false);
  });
});
