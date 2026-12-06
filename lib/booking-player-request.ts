// N2: the booker asks the venue for a player (spec 13 "Booking modes": "ask
// the venue for a player"; "Venue-offered players"). The server decides
// whether he can and how many (booking_venue_player_request); the app sends
// only the booking id and the number he picked, and moves no money.
import { describeBookingErrorMessage } from '@/lib/booking-errors';
import { supabase } from '@/lib/supabase';

export type PlayerRequestStatus = 'open' | 'answered' | 'cancelled' | 'lapsed';

export type PlayerRequest = {
  id: string;
  players: number;
  players_added: number;
  status: PlayerRequestStatus;
  created_at: string;
};

export type PlayerRequestState = {
  can_request: boolean;
  max_players: number;
  request: PlayerRequest | null;
};

/** The booker's request state, or null when there's nothing to show him
 *  (not the booker, or the read failed): the pill then stays hidden. */
export async function fetchPlayerRequest(bookingId: string): Promise<PlayerRequestState | null> {
  try {
    const { data, error } = await supabase.rpc('booking_venue_player_request', { p_booking_id: bookingId });
    if (error || !data) return null;
    return data as PlayerRequestState;
  } catch {
    return null;
  }
}

/** The open request, if there is one. */
export function playerRequestOpen(state: PlayerRequestState | null): PlayerRequest | null {
  return state?.request?.status === 'open' ? state.request : null;
}

/** Asks for `players` players; null when done, or the refusal in words. */
export async function requestVenuePlayer(bookingId: string, players: number): Promise<string | null> {
  const { error } = await supabase.rpc('request_venue_player', { p_booking_id: bookingId, p_players: players });
  return error ? describePlayerRequestError(error.message) : null;
}

/** Cancels the open request; null when done. */
export async function cancelVenuePlayerRequest(requestId: string): Promise<string | null> {
  const { error } = await supabase.rpc('cancel_venue_player_request', { p_request_id: requestId });
  return error ? describePlayerRequestError(error.message) : null;
}

/** request_venue_player's and cancel_venue_player_request's refusals. */
export function describePlayerRequestError(code: string): string {
  switch (code) {
    case 'venue_not_offering_players':
      return 'This venue doesn’t offer players.';
    case 'invalid_players':
      return 'Pick fewer players. Spots have filled.';
    case 'no_empty_spot':
      return 'Every spot is taken.';
    case 'request_already_open':
      return 'You already asked. Cancel that request first.';
    case 'request_not_open':
      return 'This request has already closed.';
    case 'request_not_found':
      return 'This request is no longer there.';
    case 'booking_started':
      return 'This game has already started.';
    case 'booking_cancelled':
      return 'This booking was cancelled.';
    case 'half_pitch':
      return 'Not available on a half pitch.';
    default:
      return describeBookingErrorMessage(code);
  }
}
