// N4c-3 (Decision 6): an Edge Function's refusal carries a code in `reason`
// beside its English `error` (kept for app builds already on phones).
import { FunctionsHttpError } from '@supabase/supabase-js';

import { readFunctionError, wordsForReason } from '@/lib/edge-functions';
import { i18n } from '@/lib/i18n';

const refusal = (body: string) => new FunctionsHttpError(new Response(body, { status: 409 }));

afterEach(() => i18n.changeLanguage('en'));

describe('readFunctionError', () => {
  it('reads the code beside the message and the body', async () => {
    const body = { error: 'Could not save the subscription', reason: 'save_failed' };
    expect(await readFunctionError(refusal(JSON.stringify(body)))).toEqual({
      message: 'Could not save the subscription',
      body,
      reason: 'save_failed',
    });
  });

  it('no code, or a code that is not text: reason null', async () => {
    expect((await readFunctionError(refusal(JSON.stringify({ error: 'x' })))).reason).toBeNull();
    expect((await readFunctionError(refusal(JSON.stringify({ error: 'x', reason: 7 })))).reason).toBeNull();
  });

  it('a plain-text body: its text, no code', async () => {
    expect(await readFunctionError(refusal('Unauthorized'))).toEqual({ message: 'Unauthorized', body: null, reason: null });
  });
});

describe('wordsForReason', () => {
  const KEYS = { save_failed: 'premium.errors.verify.saveFailed' };

  it('a known code: its words, in the app’s language', async () => {
    expect(wordsForReason('save_failed', 'server text', KEYS)).toBe('Could not save the subscription');
    await i18n.changeLanguage('el');
    expect(wordsForReason('save_failed', 'server text', KEYS)).toBe('Δεν ήταν δυνατή η αποθήκευση της συνδρομής');
  });

  it('an unknown code: the general line, in both languages', async () => {
    expect(wordsForReason('something_new', 'server text', KEYS)).toBe('Something went wrong.');
    await i18n.changeLanguage('el');
    expect(wordsForReason('something_new', 'server text', KEYS)).toBe('Κάτι πήγε στραβά.');
  });

  it('no code (a function not yet redeployed): the server text, as before', () => {
    expect(wordsForReason(null, 'server text', KEYS)).toBe('server text');
  });
});
