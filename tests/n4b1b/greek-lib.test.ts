// N4b-1b: the Account and Premium lib lines on a Greek phone, read when
// they're needed, never frozen when a file is imported: each is asked in
// English, then again after the language switches.
import { deleteMyAccount } from '@/lib/account';
import { i18n } from '@/lib/i18n';
import {
  PERSONAL_PREMIUM_SKU,
  personalPremiumPerks,
  personalPremiumPriceLabel,
  PREMIUM_PLUS_SKU,
  premiumPlans,
} from '@/lib/premium';
import { SPEC_RULES } from '@/lib/rules.fixtures';

const mockGetUser = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { auth: { getUser: () => mockGetUser() } } }));

afterEach(() => i18n.changeLanguage('en'));

async function bothLanguages<T>(ask: () => T | Promise<T>) {
  await i18n.changeLanguage('en');
  const en = await ask();
  await i18n.changeLanguage('el');
  return { en, el: await ask() };
}

describe('Premium', () => {
  it('the price per month: one key with the price inside', async () => {
    expect(await bothLanguages(() => personalPremiumPriceLabel(null, '€3.99'))).toEqual({ en: '€3.99/mo', el: '3,99\u00a0€/μήνα' });
    expect(await bothLanguages(() => personalPremiumPriceLabel(null, null))).toEqual({ en: '', el: '' });
  });

  it('the perks, from the rules: the days as a plural, the fee in Greek money style', async () => {
    const free = { ...SPEC_RULES, window_premium_days: 14, window_standard_days: 7, fee_premium_cents: 0 };
    expect(await bothLanguages(() => personalPremiumPerks(free))).toEqual({
      en: [
        'Play in leagues and tournaments',
        'Play La Rouleta: book one or join a team',
        'Book up to 14 days ahead, not just 7',
        'No service fee on your own spot',
      ],
      el: [
        i18n.getFixedT('el')('premiumToPlay.playLeagues'),
        'Παίξε La Rouleta: κλείσε ένα ή μπες σε ομάδα',
        'Κλείνεις έως 14 ημέρες νωρίτερα, όχι μόνο 7',
        'Χωρίς χρέωση υπηρεσίας για τη δική σου θέση',
      ],
    });
    const one = { ...SPEC_RULES, window_premium_days: 1, window_standard_days: 0, fee_premium_cents: 20, fee_each_pays_cents: 45 };
    expect(await bothLanguages(() => personalPremiumPerks(one).slice(2))).toEqual({
      en: ['Book up to 1 day ahead, not just 0', 'A €0.20 service fee on your own spot, not €0.45'],
      el: ['Κλείνεις έως 1 ημέρα νωρίτερα, όχι μόνο 0', 'Χρέωση υπηρεσίας 0,20 € για τη δική σου θέση, αντί για 0,45 €'],
    });
    expect(personalPremiumPerks(null)).toEqual([]);
  });

  it('the plans: Basic and Free in Greek, Premium and Premium Plus stay names', async () => {
    const plans = () =>
      premiumPlans({
        adsLive: true,
        rules: SPEC_RULES,
        prices: { [PERSONAL_PREMIUM_SKU]: '€3.99', [PREMIUM_PLUS_SKU]: '€5.99' },
        tier: 'basic',
      }).map((p) => [p.title, p.price, p.id === 'premium_plus' ? p.perks : null]);
    const { en, el } = await bothLanguages(plans);
    expect(en[0]).toEqual(['Basic', 'Free', null]);
    expect(el[0]).toEqual(['Βασικό', 'Δωρεάν', null]);
    expect(el[1][0]).toBe('Premium');
    const plus = el.find((row) => row[0] === 'Premium Plus');
    expect(plus).toEqual(['Premium Plus', '5,99\u00a0€/μήνα', ['Όλα όσα έχει το Premium', 'Χωρίς διαφημίσεις']]);
  });
});

describe('deleting an account', () => {
  it('the network error follows the language', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: new Error('offline') });
    expect(await bothLanguages(async () => (await deleteMyAccount())?.message)).toEqual({
      en: 'Could not reach Futty. Check your connection and try again.',
      el: 'Δεν ήταν δυνατή η σύνδεση με το Futty. Έλεγξε το δίκτυό σου και δοκίμασε ξανά.',
    });
  });
});
