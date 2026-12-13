// Players' phone numbers on the venue dashboard (spec 13 "Moving bookings,
// refunds until kickoff and phone numbers", section 1; spec 05 section 18).
// venue_booking_phones (Panos, #520) decides who staff may see and for how
// long; the app only shows what it returns. Numbers are read each time a
// booking is opened and held in that screen's state only: never cached here
// or written to the device.
import { useCallback, useEffect, useRef, useState } from 'react';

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
