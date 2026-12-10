// N4c-3 (Decision 6): verify-purchase returns a code in `reason`; the app shows
// its own words for it. `error` stays today's English, for app builds
// already on phones, and is shown only when the function sends no code yet.
import { FunctionsHttpError } from '@supabase/supabase-js';

import { i18n } from '@/lib/i18n';
import { describeVerifyError } from '@/lib/premium';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

function refusal(body: Record<string, unknown>) {
  return new FunctionsHttpError(new Response(JSON.stringify(body), { status: 400 }));
}

afterEach(() => i18n.changeLanguage('en'));

const CASES: [string, string, string][] = [
  ['missing_transaction', 'Missing transactionId/productId', 'Λείπει το transactionId/productId'],
  ['not_premium_plan', 'Not a Premium plan', 'Δεν είναι πρόγραμμα Premium'],
  ['apple_unverified', 'Apple could not verify this transaction', 'Η Apple δεν μπόρεσε να επιβεβαιώσει αυτή τη συναλλαγή'],
  [
    'transaction_mismatch',
    'Transaction does not match this app/product',
    'Η συναλλαγή δεν αντιστοιχεί σε αυτή την εφαρμογή/αυτό το προϊόν',
  ],
  [
    'subscription_belongs_to_another_player',
    'This subscription belongs to another Futty account',
    'Αυτή η συνδρομή ανήκει σε άλλο λογαριασμό Futty',
  ],
  ['save_failed', 'Could not save the subscription', 'Δεν ήταν δυνατή η αποθήκευση της συνδρομής'],
];

describe('describeVerifyError', () => {
  it.each(CASES)('%s: its words in English and in Greek, never the server text', async (reason, en, el) => {
    expect(await describeVerifyError(refusal({ error: 'server text', reason }))).toBe(en);
    await i18n.changeLanguage('el');
    expect(await describeVerifyError(refusal({ error: 'server text', reason }))).toBe(el);
  });

  it('an unknown code: the general line, in both languages', async () => {
    expect(await describeVerifyError(refusal({ error: 'server text', reason: 'something_new' }))).toBe('Something went wrong.');
    await i18n.changeLanguage('el');
    expect(await describeVerifyError(refusal({ error: 'server text', reason: 'something_new' }))).toBe('Κάτι πήγε στραβά.');
  });

  it('no code (a function not yet redeployed): the server text, as before', async () => {
    expect(await describeVerifyError(refusal({ error: 'Could not save the subscription' }))).toBe('Could not save the subscription');
  });
});
