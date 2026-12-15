// Players' phone numbers on the venue dashboard (spec 13 "Moving bookings,
// refunds until kickoff and phone numbers", section 1; spec 05 section 18).
// venue_booking_phones (Panos, #520) decides who staff may see and for how
// long; the app only shows what it returns. Numbers are read each time a
// booking is opened and held in that screen's state only: never cached here
// or written to the device.
import { useCallback, useEffect, useRef, useState } from 'react';

import { splitPhone } from '@/lib/countries';
import { supabase } from '@/lib/supabase';
import { phoneUrl } from '@/lib/venue-page';
import { normalisePhone } from '@/lib/whatsapp';

/** One row of venue_booking_phones. */
export type BookingPhone = {
  booking_id: string;
  profile_id: string;
  name: string;
  phone: string;
  /** Under 18 on the booking day, or no date of birth: Call only. */
  is_minor: boolean;
  is_booker: boolean;
};

export type BookingPhonesState =
  | { status: 'off' }
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; byProfile: Map<string, BookingPhone> };

/** The numbers staff may see for one booking at their venue. */
export async function fetchBookingPhones(venueId: string, bookingId: string): Promise<{ data: BookingPhone[] } | { error: true }> {
  try {
    const result = await supabase.rpc('venue_booking_phones', { p_venue_id: venueId, p_booking_id: bookingId });
    if (!result || result.error || !Array.isArray(result.data)) return { error: true };
    return { data: (result.data as BookingPhone[]).filter((row) => row.phone?.trim()) };
  } catch {
    return { error: true };
  }
}

const NBSP = '\u00A0';

/** A stored number as the phone's dialer writes it (bug hunt 15 December):
 *  «+357 99 000001» for a Cyprus mobile, else the country code and the
 *  number («+30 6912345678»), the spaces never breaking. A number with no
 *  country code, or one the app doesn't know, stays as it was typed. Shown
 *  only: Call and WhatsApp use the number as stored. */
export function displayPhone(stored: string): string {
  const trimmed = stored.trim();
  const { country, national } = splitPhone(trimmed);
  if (!trimmed.startsWith('+') || !trimmed.startsWith(country.dialCode)) return trimmed;
  const digits = national.replace(/\D/g, '');
  const grouped = country.iso2 === 'CY' && digits.length === 8 ? `${digits.slice(0, 2)}${NBSP}${digits.slice(2)}` : digits;
  return `${country.dialCode}${NBSP}${grouped}`;
}

/** Call: a tel: link. */
export function callUrl(phone: string): string | null {
  return phoneUrl(phone);
}

/** WhatsApp: a wa.me link with the international number as digits, or null
 *  when the number has no country code (Call only; my call, Dimitris). */
export function whatsAppUrl(phone: string): string | null {
  const international = normalisePhone(phone);
  if (!international.startsWith('+')) return null;
  const digits = international.replace(/\D/g, '');
  return digits ? `https://wa.me/${digits}` : null;
}

/** The numbers for one booking, read when the screen mounts. `on` false (a
 *  cancelled booking: the server returns none) reads nothing. */
export function useBookingPhones(venueId: string, bookingId: string, on = true) {
  const [state, setState] = useState<BookingPhonesState>(on ? { status: 'loading' } : { status: 'off' });
  const call = useRef(0);

  const reload = useCallback(async () => {
    if (!on) {
      setState({ status: 'off' });
      return;
    }
    const id = ++call.current;
    setState({ status: 'loading' });
    const loaded = await fetchBookingPhones(venueId, bookingId);
    if (id !== call.current) return;
    setState('data' in loaded ? { status: 'ready', byProfile: new Map(loaded.data.map((row) => [row.profile_id, row])) } : { status: 'error' });
  }, [venueId, bookingId, on]);

  useEffect(() => {
    void reload();
    return () => {
      call.current += 1;
    };
  }, [reload]);

  return { state, reload };
}
