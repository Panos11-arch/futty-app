// A venue's phone, website (S5), Google review link (N3) and contact email
// (N1: where the Monday report goes), set by its own staff from the
// dashboard. The server checks the caller and every value (set_venue_contact,
// supabase/migrations/20261206194053_pay_venue_weekly_report.sql). The email
// and the weekly email switch are read from venue_weekly_email_settings,
// never from the public venue page. N4c-2a: so is the weekly email's
// language (decision 4, Panos, 8 December: Greek by default), set on tap
// through set_venue_email_language (20261209133023_pay_venue_email_language).
import { t } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';

export type VenueContact = {
  phone: string | null;
  website: string | null;
  google_review_url: string | null;
  email: string | null;
};

/** The Monday email's language: Greek or English. */
export type EmailLanguage = 'el' | 'en';

export type WeeklyEmailSettings = { email: string | null; weekly_report_on: boolean; email_language: EmailLanguage };

// N4b-6c: each refusal is a key under venueSetup.contact.errors.
export const CONTACT_ERRORS: Record<string, string> = {
  invalid_phone: 'invalidPhone',
  invalid_website: 'invalidWebsite',
  // N3 (Panos, 5 December): only a Google review link (google.com, g.page, maps.app.goo.gl).
  invalid_review_link: 'invalidReviewLink',
  invalid_email: 'invalidEmail',
  not_venue_staff: 'notVenueStaff',
};

/** A refusal in words: what happened and what to do. */
export function contactError(message: string): string {
  const code = Object.keys(CONTACT_ERRORS).find((c) => message.includes(c));
  return code ? t(`venueSetup.contact.errors.${CONTACT_ERRORS[code]}`) : t('venueToday.errors.generic');
}

export async function saveVenueContact(
  venueId: string,
  phone: string,
  website: string,
  googleReviewUrl: string,
  email: string,
): Promise<{ saved: VenueContact | null; error: string | null; field?: 'google_review_url' | 'email' }> {
  const { data, error } = await supabase.rpc('set_venue_contact', {
    p_venue_id: venueId,
    p_phone: phone,
    p_website: website,
    p_google_review_url: googleReviewUrl,
    p_email: email,
  });
  if (error) {
    // A link that isn't Google's is shown under its own field.
    if (error.message.includes('invalid_review_link')) {
      return { saved: null, error: contactError(error.message), field: 'google_review_url' };
    }
    if (error.message.includes('invalid_email')) {
      return { saved: null, error: contactError(error.message), field: 'email' };
    }
    return { saved: null, error: contactError(error.message) };
  }
  return { saved: data as VenueContact, error: null };
}

/** N1: the contact email and whether the weekly email is on (staff only). */
export async function fetchWeeklyEmailSettings(venueId: string): Promise<WeeklyEmailSettings> {
  const { data, error } = await supabase.rpc('venue_weekly_email_settings', { p_venue_id: venueId });
  if (error || !data) throw new Error(contactError(error?.message ?? ''));
  const settings = data as WeeklyEmailSettings;
  // A server from before N4c-2a has no language: Greek, as its default.
  return { ...settings, email_language: settings.email_language === 'en' ? 'en' : 'el' };
}

/** N4c-2a: the Monday email's language. Returns the refusal in words, or null. */
export async function setEmailLanguage(venueId: string, language: EmailLanguage): Promise<string | null> {
  const { error } = await supabase.rpc('set_venue_email_language', { p_venue_id: venueId, p_language: language });
  return error ? contactError(error.message) : null;
}

/** N1 (decision 5): turn the Monday email on or off. Returns the refusal in words, or null. */
export async function setWeeklyReport(venueId: string, on: boolean): Promise<string | null> {
  const { error } = await supabase.rpc('set_venue_weekly_report', { p_venue_id: venueId, p_on: on });
  return error ? contactError(error.message) : null;
}
