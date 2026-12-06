// A venue's phone, website (S5), Google review link (N3) and contact email
// (N1: where the Monday report goes), set by its own staff from the
// dashboard. The server checks the caller and every value (set_venue_contact,
// supabase/migrations/20261206172715_pay_venue_weekly_report.sql). The email
// and the weekly email switch are read from venue_weekly_email_settings,
// never from the public venue page.
import { SERVER_ERROR_FALLBACK } from '@/lib/booking-errors';
import { supabase } from '@/lib/supabase';

export type VenueContact = {
  phone: string | null;
  website: string | null;
  google_review_url: string | null;
  email: string | null;
};

export type WeeklyEmailSettings = { email: string | null; weekly_report_on: boolean };

const ERRORS: Record<string, string> = {
  invalid_phone: 'Check the phone number and try again.',
  invalid_website: 'Check the website address and try again.',
  // N3 (Panos, 5 December): only a Google review link (google.com, g.page, maps.app.goo.gl).
  invalid_review_link: 'Only Google review links work. Copy yours from Google Maps.',
  invalid_email: 'Check the email address and try again.',
  not_venue_staff: 'Only this venue’s staff can change this.',
};

/** A refusal in words: what happened and what to do. */
export function contactError(message: string): string {
  const code = Object.keys(ERRORS).find((c) => message.includes(c));
  return code ? ERRORS[code] : SERVER_ERROR_FALLBACK;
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
  return data as WeeklyEmailSettings;
}

/** N1 (decision 5): turn the Monday email on or off. Returns the refusal in words, or null. */
export async function setWeeklyReport(venueId: string, on: boolean): Promise<string | null> {
  const { error } = await supabase.rpc('set_venue_weekly_report', { p_venue_id: venueId, p_on: on });
  return error ? contactError(error.message) : null;
}
