// S20B: the next game on the lock screen (decided by Panos, 22 and 29
// November). On iPhone a Live Activity ("NextGame", lib/next-game-activity),
// started by the server's push (live-activity-pushes) or by the app; on
// Android an ongoing notification the app shows itself.
//
// The window: from 8 hours before the END of the booking (Apple ends a Live
// Activity 8 hours after it starts), or from when the player joined, if
// later, until the end of the booking. "8/10 paid" is paid spots of the
// spots held, as the venue roster counts them. Every time is Cyprus time.
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Href } from 'expo-router';

import { CYPRUS_TIME_ZONE, cyprusWallTime } from '@/lib/calendar/cyprus-time';
import { cyprusDateKey } from '@/lib/days';
import type { BookingDetail, RosterState } from '@/lib/booking-search';
import { supabase } from '@/lib/supabase';
import { t } from '@/lib/i18n';
import { dateFormat, relativeDayLabel } from '@/lib/i18n/format';

/** The activity's name: the server's pushes use the same (live-activity-pushes/payload.ts). */
export const NEXT_GAME_ACTIVITY = 'NextGame';
/** Where tapping it goes: app/next-game.tsx opens the player's next booking. */
export const NEXT_GAME_URL = 'futtyapp://next-game';
/** Settings → Notifications → "Next game on the lock screen". */
export const NEXT_GAME_SETTING = 'next_game_lock_screen';

const WINDOW_MS = 8 * 60 * 60 * 1000;

/** What the activity shows: the server's live_activity_props, field for field. */
export type NextGameProps = {
  bookingId: string;
  venue: string | null;
  pitch: string | null;
  format: string;
  kickoffAt: string;
  endsAt: string;
  /** Kick-off, '20:00' in Cyprus. */
  time: string;
  paid: number;
  spots: number;
  /** Apple's condition code for the kick-off hour, when known. */
  weather: string | null;
  status: 'upcoming' | 'playing';
};

/** A game the player holds a spot in. */
export type NextGameBooking = { bookingId: string; kickoffAt: string; endsAt: string; joinedAt: string };

export function windowStart(game: NextGameBooking): Date {
  return new Date(Math.max(Date.parse(game.endsAt) - WINDOW_MS, Date.parse(game.joinedAt)));
}

/** The game whose window is open now (the earliest one), or null. */
export function gameInWindow(games: NextGameBooking[], now: Date): NextGameBooking | null {
  const t = now.getTime();
  return (
    [...games]
      .sort((a, b) => Date.parse(a.kickoffAt) - Date.parse(b.kickoffAt))
      .find((g) => windowStart(g).getTime() <= t && t < Date.parse(g.endsAt)) ?? null
  );
}

export function paidLine(paid: number, spots: number): string {
  return t('booking.nextGame.paid', { paid, spots });
}

const timeFormat = () => dateFormat({ timeZone: CYPRUS_TIME_ZONE, hour: '2-digit', minute: '2-digit', hour12: false });
const weekdayFormat = () => dateFormat({ timeZone: CYPRUS_TIME_ZONE, weekday: 'short' });

/** "Today 20:00", "Tomorrow 20:00", else "Wed 20:00" (Cyprus days). */
export function dayTimeLabel(kickoffAt: string, now: Date): string {
  const kickoff = new Date(kickoffAt);
  const day = cyprusDateKey(kickoff);
  const time = timeFormat().format(kickoff);
  const today = cyprusDateKey(now);
  const relative = day >= today ? relativeDayLabel(day, today) : null;
  return `${relative ?? weekdayFormat().format(kickoff)} ${time}`;
}

/** Spots the venue roster counts as paid: in the app, held (a card held in
 *  its free hour too, bug 4), cash received, covered. */
const PAID_STATES = new Set<RosterState>(['in_app', 'card_held', 'held', 'cash_paid', 'covered']);

/** Props from the booking the server sent (booking_detail), for an activity the app starts. */
export function propsFromDetail(detail: BookingDetail, now: Date): NextGameProps {
  const kickoff = new Date(detail.booking.kickoff_at);
  return {
    bookingId: detail.booking.id,
    venue: detail.venue?.name ?? null,
    pitch: null,
    format: detail.booking.format,
    kickoffAt: kickoff.toISOString(),
    endsAt: new Date(detail.booking.ends_at).toISOString(),
    time: timeFormat().format(kickoff),
    paid: detail.roster.filter((r) => PAID_STATES.has(r.state)).length,
    spots: detail.roster.length,
    weather: null,
    status: now.getTime() >= kickoff.getTime() ? 'playing' : 'upcoming',
  };
}

/** Android's ongoing notification. */
export function androidNextGameContent(props: NextGameProps, now: Date): { title: string; body: string } {
  const parts = [props.venue, props.pitch, dayTimeLabel(props.kickoffAt, now), paidLine(props.paid, props.spots)];
  return {
    title: props.status === 'playing' ? t('booking.nextGame.playingNow') : t('booking.nextGame.next'),
    body: parts.filter((p): p is string => !!p).join(' · '),
  };
}

/** futtyapp://next-game: the game in its window, else the next one, else My Bookings. */
export function nextGameRoute(games: NextGameBooking[], now: Date): Href {
  const game =
    gameInWindow(games, now) ??
    [...games].sort((a, b) => Date.parse(a.kickoffAt) - Date.parse(b.kickoffAt)).find((g) => Date.parse(g.endsAt) > now.getTime());
  return game ? { pathname: '/booking/[id]', params: { id: game.bookingId } } : '/my-bookings';
}

// ---- The server -------------------------------------------------------------

type ShareRow = {
  created_at: string;
  venue_bookings: { id: string; booking_day: string; start_time: string; end_time: string } | null;
};

/** The confirmed app bookings the player holds a spot in that haven't ended, by kick-off. */
export async function fetchMyNextGames(profileId: string, now: Date): Promise<NextGameBooking[]> {
  const { data, error } = await supabase
    .from('booking_payment_shares')
    .select('created_at, venue_bookings!inner(id, booking_day, start_time, end_time)')
    .eq('profile_id', profileId)
    .in('status', ['pending', 'authorized', 'paid', 'covered'])
    .eq('venue_bookings.status', 'confirmed')
    .eq('venue_bookings.booking_type', 'user_booking')
    .gte('venue_bookings.booking_day', cyprusDateKey(now));
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as ShareRow[])
    .filter((row): row is ShareRow & { venue_bookings: NonNullable<ShareRow['venue_bookings']> } => !!row.venue_bookings)
    .map((row) => ({
      bookingId: row.venue_bookings.id,
      kickoffAt: cyprusWallTime(row.venue_bookings.booking_day, row.venue_bookings.start_time.slice(0, 5)).toISOString(),
      endsAt: cyprusWallTime(row.venue_bookings.booking_day, row.venue_bookings.end_time.slice(0, 5)).toISOString(),
      joinedAt: row.created_at,
    }))
    .filter((g) => Date.parse(g.endsAt) > now.getTime())
    .sort((a, b) => Date.parse(a.kickoffAt) - Date.parse(b.kickoffAt));
}

/** Is "Next game on the lock screen" on? On unless switched off; null when
 *  it can't be read (no signal), so nothing is changed on a guess. */
export async function nextGameWanted(profileId: string): Promise<boolean | null> {
  const { data, error } = await supabase
    .from('notification_settings')
    .select('enabled')
    .eq('profile_id', profileId)
    .eq('type', NEXT_GAME_SETTING)
    .maybeSingle();
  if (error) return null;
  return (data as { enabled: boolean } | null)?.enabled ?? true;
}

/** What to show for a booking, from the server; null when it can't be read. */
export async function fetchNextGameProps(bookingId: string, now: Date): Promise<NextGameProps | null> {
  const { data, error } = await supabase.rpc('booking_detail', { p_booking_id: bookingId });
  if (error || !data) return null;
  return propsFromDetail(data as BookingDetail, now);
}

/** Where this phone remembers the push-to-start token it last sent, so
 *  sign-out can take it off the player who leaves (decided by Panos, 30
 *  November). Kept across launches: iOS may not hand the token over again. */
export const START_TOKEN_KEY = 'futty.live_activity_start_token';

/** The iPhone's push-to-start token; the error, or null. Remembered even
 *  when sending fails: the server may still hold it from an earlier launch. */
export async function registerStartToken(token: string): Promise<string | null> {
  await AsyncStorage.setItem(START_TOKEN_KEY, token).catch(() => undefined);
  const { error } = await supabase.rpc('register_live_activity_start_token', { p_token: token });
  return error?.message ?? null;
}

/** Sign-out: takes the push-to-start token this phone last sent off the
 *  signed-in player (the server leaves anyone else's alone). Nothing is sent
 *  when none was remembered. Forgotten once removed; the error, or null. */
export async function unregisterStartToken(): Promise<string | null> {
  const token = await AsyncStorage.getItem(START_TOKEN_KEY).catch(() => null);
  if (!token) return null;
  const { error } = await supabase.rpc('unregister_live_activity_start_token', { p_token: token });
  if (error) return error.message;
  await AsyncStorage.removeItem(START_TOKEN_KEY).catch(() => undefined);
  return null;
}

/** A running activity's update token, for its booking; the error, or null. */
export async function registerActivityToken(bookingId: string, token: string): Promise<string | null> {
  const { error } = await supabase.rpc('register_live_activity_token', { p_booking_id: bookingId, p_token: token });
  return error?.message ?? null;
}
