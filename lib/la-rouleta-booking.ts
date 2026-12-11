// The booking page of a La Rouleta (Panos, 11 December; spec 13 "La Rouleta
// quick tournaments"): its teams and their players (la_rouleta_detail) in
// place of "who's playing", its team invites in place of the ordinary
// invites, and each captain's public post for his own team. Whether a booking
// is a La Rouleta is read first through RLS (la_rouleta_bookings), so any
// other booking costs one small read and nothing more. Display only: every
// count and amount is the server's.
import { useCallback, useEffect, useRef, useState } from 'react';

import type { JoinDetail } from '@/lib/la-rouleta-join';
import { laRouletaErrorLine } from '@/lib/la-rouleta';
import { supabase } from '@/lib/supabase';

/** null: not a La Rouleta (or not readable). */
export async function fetchBookingLaRouleta(bookingId: string): Promise<JoinDetail | null> {
  const { data: row, error: rowError } = await supabase
    .from('la_rouleta_bookings')
    .select('booking_id')
    .eq('booking_id', bookingId)
    .maybeSingle();
  if (rowError) throw new Error(laRouletaErrorLine(rowError.message));
  if (!row) return null;
  const { data, error } = await supabase.rpc('la_rouleta_detail', { p_booking_id: bookingId });
  if (error) throw new Error(laRouletaErrorLine(error.message));
  return data as JoinDetail;
}

/** Whether the La Rouleta is confirmed: a whole-team cancel is then refused
 *  (team_cancel_closed), so the page hides it and says so. */
export function teamCancelClosed(detail: Pick<JoinDetail, 'confirmed'>): boolean {
  return detail.confirmed;
}

/** The team the caller captains in it, if any. */
export function captainedTeam(detail: Pick<JoinDetail, 'teams'>, userId: string | null) {
  if (!userId) return null;
  return detail.teams.find((team) => team.captain_id === userId) ?? null;
}

export type BookingLaRouleta = { detail: JoinDetail | null; reload: () => Promise<void> };

/** The booking's La Rouleta, or null for any other booking and on an error
 *  (the page then shows what it showed before). */
export function useBookingLaRouleta(bookingId: string | null | undefined): BookingLaRouleta {
  const [detail, setDetail] = useState<JoinDetail | null>(null);
  const current = useRef(bookingId);
  current.current = bookingId;

  const reload = useCallback(async () => {
    const id = bookingId;
    if (!id) {
      setDetail(null);
      return;
    }
    let next: JoinDetail | null;
    try {
      next = await fetchBookingLaRouleta(id);
    } catch {
      // A failed refresh keeps what the page shows.
      return;
    }
    if (current.current === id) setDetail(next);
  }, [bookingId]);

  useEffect(() => {
    setDetail(null);
    void reload();
  }, [reload]);

  return { detail, reload };
}
