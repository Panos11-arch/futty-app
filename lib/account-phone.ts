// Player phone numbers (docs/specs/13-payments-bookings.md "Moving bookings,
// refunds until kickoff and phone numbers", section 1; decided by Panos, 13
// December). The mobile is required: sign-up asks for it, and an existing
// player without one is asked once, before their next booking or join
// (app/account/phone.tsx). The server refuses to create or join a booking
// without one (phone_required), and that refusal opens the same ask. No SMS
// code.
import type { PostgrestError } from '@supabase/supabase-js';
import { router } from 'expo-router';

import { getPhoneNumberError, joinPhone, type Country } from '@/lib/countries';
import { t } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';

export const PHONE_REQUIRED = 'phone_required';
export const PHONE_ASK_PATH = '/account/phone';

/** The player this app session knows has a mobile: asked once, then never
 *  read again until another player signs in on this phone. */
let knownFor: string | null = null;

async function myId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

/** The server refused for want of a phone. */
export function isPhoneRequired(message: string | null | undefined): boolean {
  return !!message && message.includes(PHONE_REQUIRED);
}

/** The ask, in the app's language. */
export function phoneRequiredLine(): string {
  return t('accountPhone.ask');
}

/** Opens the ask over the screen the player is on. */
export function askForPhone(): void {
  router.push(PHONE_ASK_PATH);
}

/** After a server error: phone_required opens the ask (true); anything else
 *  is the caller's to show (false). A caller can open the ask itself (ask):
 *  the venue page closes its payment sheet first (retest 14 December). */
export function noticePhoneRequired(message: string | null | undefined, ask: () => void = askForPhone): boolean {
  if (!isPhoneRequired(message)) return false;
  knownFor = null;
  ask();
  return true;
}

/** Before a booking or a join: true to go on. A player without a mobile is
 *  asked (false: the action waits until they've added it). When the profile
 *  can't be read the server decides (phone_required). A caller can open the
 *  ask itself (ask), as for noticePhoneRequired. */
export async function ensurePhone(ask: () => void = askForPhone): Promise<boolean> {
  try {
    const id = await myId();
    if (!id) return true;
    if (knownFor === id) return true;
    const { data, error } = await supabase.from('profiles').select('phone').eq('id', id).maybeSingle();
    if (error || !data) return true;
    if (((data as { phone: string | null }).phone ?? '').trim()) {
      knownFor = id;
      return true;
    }
    ask();
    return false;
  } catch {
    return true;
  }
}

/** What an RPC wrapper returns when ensurePhone held the call back: the
 *  server's own refusal, so each screen words it as it does phone_required. */
export function phoneRefusal(): { data: null; error: PostgrestError } {
  return {
    data: null,
    error: { message: PHONE_REQUIRED, details: '', hint: '', code: PHONE_REQUIRED } as PostgrestError,
  };
}

/** Sign-up and the ask: a number is required, of the country's length. */
export function phoneEntryError(country: Country, national: string): string | null {
  if (!national.replace(/\D/g, '')) return t('accountPhone.missing');
  return getPhoneNumberError(country, national);
}

/** Saves the player's mobile. Null when saved, else the line to show. */
export async function savePhone(country: Country, national: string): Promise<string | null> {
  const entryError = phoneEntryError(country, national);
  if (entryError) return entryError;
  try {
    const id = await myId();
    if (!id) return t('ui.errors.tryAgain');
    const { error } = await supabase.from('profiles').update({ phone: joinPhone(country, national) }).eq('id', id);
    if (error) return describePhoneSaveError(error.message);
    knownFor = id;
    return null;
  } catch {
    return t('ui.errors.tryAgain');
  }
}

/** Saving a number another account uses (phone_taken), or any other failure,
 *  never in the server's own words. */
export function describePhoneSaveError(message: string | null | undefined): string {
  return message?.includes('phone_taken') ? t('accountPhone.taken') : t('ui.errors.tryAgain');
}

/** For tests, and after signing out. */
export function forgetPhone(): void {
  knownFor = null;
}
