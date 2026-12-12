// S20C: automatic opponent matching, the app side (server: #281,
// 20261129200000_match_s20c_opponent_matching.sql). Only side B of an
// existing half-pitch Booking v2 booking whose side A team is set. Every
// amount, level, time and rule comes from the server; the app only shows them.
// A challenge from Browse teams is the existing invite_opposition
// (lib/booking-opposition.ts), and "Post it publicly" is publish_booking.
import { describeBookingErrorMessage } from '@/lib/booking-errors';
import { fetchPublishableBookings, type PublishableBooking } from '@/lib/booking-posts';
import { formatEuros } from '@/lib/money/format';
import { supabase } from '@/lib/supabase';
import type { FormResult } from '@/lib/match/types';
import { t } from '@/lib/i18n';
import { formatDate, formatDecimal, tCount } from '@/lib/i18n/format';
import { areaLabel, formatLabel } from '@/lib/match/league-directory';

// ---- Types (the server's shapes) -------------------------------------------

export type OpponentSearchStatus = 'none' | 'searching' | 'offered' | 'exhausted' | 'matched' | 'closed';

/** opponent_request_status(), request_opponent(), widen_opponent_search(). */
export type OpponentRequest = {
  status: OpponentSearchStatus;
  booking_id: string;
  request_id?: string | null;
  level_band?: number | null;
  closed_reason?: string | null;
  offer_id?: string | null;
  offer_status?: 'open' | 'agreed' | null;
  expires_at?: string | null;
};

export type ShareKind = 'per_player' | 'losers_pay_hold' | 'captain_total';
export type OfferShare = { kind: ShareKind; amount_cents: number };

export type OfferTeam = {
  id: string;
  name: string;
  kit_colour: string | null;
  city: string | null;
  level: number | null;
  provisional: boolean;
  rank: number | null;
};

/** opponent_offer_detail(). your_share_all is side B's Pay-for-everyone
 *  amount (its hold on Losers pay), sent to side B's captain since #290;
 *  null for everyone else, and then side B sees Pay for myself only. */
export type OpponentOffer = {
  id: string;
  status: 'open' | 'agreed' | 'completed' | 'declined' | 'expired' | 'lapsed' | 'closed';
  expires_at: string;
  my_side: 'a' | 'b';
  booking_id: string;
  kickoff_at: string;
  format: string;
  losers_pay: boolean;
  venue_name: string | null;
  pitch_names: string[];
  team_a: OfferTeam;
  team_b: OfferTeam;
  other_form: FormResult[];
  other_members: { id: string; name: string }[];
  your_share: OfferShare;
  your_share_all: OfferShare | null;
  a_accepted: boolean;
  b_accepted: boolean;
  can_answer: boolean;
};

export type OpenOpponentOffer = {
  offer_id: string;
  booking_id: string;
  expires_at: string;
  my_side: 'a' | 'b';
  status: 'open' | 'agreed';
  answered: boolean;
};

export type PayMode = 'pay_all' | 'each_pays_responsible';

/** answer_opponent_offer(). Agreed for side B's captain carries his share. */
export type OfferAnswer = {
  status: 'declined' | 'waiting' | 'agreed';
  offer_id: string;
  booking_id?: string;
  share_id?: string | null;
  amount_cents?: number;
  pay_by?: string;
};

export type LookingTeam = {
  team_id: string;
  name: string;
  city: string | null;
  kit_colour: string | null;
  level: number | null;
  provisional: boolean;
  rank: number | null;
  formats: string[];
  days: number[];
  time_from: string;
  time_to: string;
};

export type BrowseFilters = {
  format?: string | null;
  city?: string | null;
  day?: number | null;
  levelMin?: number | null;
  levelMax?: number | null;
};

export type LookingForGames = {
  team_id: string;
  enabled: boolean;
  formats: string[];
  cities: string[];
  venue_ids: string[];
  days: number[];
  time_from: string;
  time_to: string;
};

export type LookingForGamesInput = {
  enabled: boolean;
  formats: string[];
  cities: string[];
  venueIds: string[];
  days: number[];
  timeFrom: string;
  timeTo: string;
};

export type Refusal = { error: string; code: string };

// ---- Words -----------------------------------------------------------------

// Codes #281 raises that had no app line yet. Everything else uses the
// booking lines (opposition_found, opposition_closed, accept_losers_pay…).
// N4b-5c: their words are in the words files (stats.opponent.errors.<code>),
// read when shown.
//   offer_agreed: #290 stop_looking: side B already agreed and is paying.
//   opponent_search_open: PR 287: Play as can't change while an offer names
//   side A's team.
const CODES = [
  'no_side_a_team',
  'no_search',
  'offer_agreed',
  'opponent_search_open',
  'offer_not_found',
  'offer_closed',
  'offer_expired',
  'invalid_city',
  'invalid_venue',
  'invalid_time_window',
  'looking_for_games_incomplete',
  'too_young',
  'needs_dob',
];

export const OPPONENT_ERROR_CODES = CODES;

/** A refusal's one line. A code that isn't ours goes to the booking lines
 *  (lib/booking-errors, N4b-4's), which stay English until N4b-4. */
export function opponentErrorLine(code: string | undefined | null): string {
  if (code && CODES.includes(code)) return t(`stats.opponent.errors.${code}`);
  return describeBookingErrorMessage(code ?? 'unknown');
}

function refusal(message: string): Refusal {
  return { error: opponentErrorLine(message), code: message };
}

/** "Your share" as the server sent it: never computed here. */
export function shareText(share: OfferShare): string {
  const euros = formatEuros(share.amount_cents);
  if (share.kind === 'per_player') return t('stats.opponent.share.perPlayer', { amount: euros });
  if (share.kind === 'losers_pay_hold') return t('stats.opponent.share.hold', { amount: euros });
  return euros;
}

export function levelText(level: number | null, provisional: boolean): string {
  if (level == null) return '–';
  const shown = formatDecimal(level, 1);
  return provisional ? t('stats.opponent.levelProvisional', { level: shown }) : shown;
}

/** "Answer within N min" from the server's expires_at; null once it's past. */
export function answerWithinText(expiresAt: string, now: number): string | null {
  const ms = Date.parse(expiresAt) - now;
  if (!(ms > 0)) return null;
  return tCount('stats.opponent.answerWithin', Math.ceil(ms / 60000));
}

export type SideBWay = { mode: PayMode; title: string; amount: string; testID: string };

/** Side B's ways to pay on an offer (half pitch: card only). The server
 *  accepts both ways, Losers pay included (spec 13, example 9a), but the app
 *  only offers a way whose amount the server sent. */
export function sideBWays(offer: OpponentOffer): SideBWay[] {
  const ways: SideBWay[] = [];
  if (offer.your_share_all) {
    ways.push({ mode: 'pay_all', title: t('stats.opponent.offer.payAll'), amount: shareText(offer.your_share_all), testID: 'opponent-offer-way-pay-all' });
  }
  ways.push({
    mode: 'each_pays_responsible',
    title: t('stats.opponent.offer.payMine'),
    amount: shareText(offer.your_share),
    testID: 'opponent-offer-way-each-pays',
  });
  return ways;
}

export function sideBAcceptLabel(offer: Pick<OpponentOffer, 'losers_pay'>): string {
  return offer.losers_pay ? t('stats.opponent.offer.acceptLosersPay') : t('stats.opponent.offer.accept');
}

// ---- Server calls ----------------------------------------------------------

const num = (v: unknown): number | null => (v == null ? null : Number(v));

function team(raw: Record<string, unknown> | null | undefined): OfferTeam {
  const t = raw ?? {};
  return {
    id: String(t.id ?? ''),
    name: String(t.name ?? ''),
    kit_colour: (t.kit_colour as string | null) ?? null,
    city: (t.city as string | null) ?? null,
    level: num(t.level),
    provisional: t.provisional === true,
    rank: num(t.rank),
  };
}

export async function fetchOpponentRequestStatus(bookingId: string): Promise<OpponentRequest> {
  const { data, error } = await supabase.rpc('opponent_request_status', { p_booking_id: bookingId });
  if (error) throw new Error(opponentErrorLine(error.message));
  return data as OpponentRequest;
}

export async function requestOpponent(bookingId: string): Promise<{ request: OpponentRequest } | Refusal> {
  const { data, error } = await supabase.rpc('request_opponent', { p_booking_id: bookingId });
  if (error) return refusal(error.message);
  return { request: data as OpponentRequest };
}

export async function widenOpponentSearch(bookingId: string): Promise<{ request: OpponentRequest } | Refusal> {
  const { data, error } = await supabase.rpc('widen_opponent_search', { p_booking_id: bookingId });
  if (error) return refusal(error.message);
  return { request: data as OpponentRequest };
}

/** #290: side A's captain stops the open search (searching, offered or
 *  exhausted); an open offer closes too. Refused once an offer is agreed. */
export async function stopLooking(bookingId: string): Promise<{ request: OpponentRequest } | Refusal> {
  const { data, error } = await supabase.rpc('stop_looking', { p_booking_id: bookingId });
  if (error) return refusal(error.message);
  return { request: data as OpponentRequest };
}

/** PR 287: side A's captain sets the team he plays as (Play as) without
 *  inviting a team, so Find me an opponent can start. */
export async function setMySideATeam(bookingId: string, teamId: string): Promise<{ ok: true } | Refusal> {
  const { error } = await supabase.rpc('set_my_side_a_team', { p_booking_id: bookingId, p_team_id: teamId });
  if (error) return refusal(error.message);
  return { ok: true };
}

export async function fetchOpponentOffer(offerId: string): Promise<OpponentOffer> {
  const { data, error } = await supabase.rpc('opponent_offer_detail', { p_offer_id: offerId });
  if (error) throw new Error(opponentErrorLine(error.message));
  const row = data as Record<string, unknown>;
  return {
    ...(row as unknown as OpponentOffer),
    pitch_names: (row.pitch_names as string[] | null) ?? [],
    other_form: (row.other_form as FormResult[] | null) ?? [],
    other_members: (row.other_members as OpponentOffer['other_members'] | null) ?? [],
    team_a: team(row.team_a as Record<string, unknown>),
    team_b: team(row.team_b as Record<string, unknown>),
    your_share_all: (row.your_share_all as OfferShare | null | undefined) ?? null,
  };
}

export async function answerOpponentOffer(
  offerId: string,
  answer: { accept: boolean; mode?: PayMode; losersPay?: boolean },
): Promise<{ answer: OfferAnswer } | Refusal> {
  const args: Record<string, unknown> = { p_offer_id: offerId, p_accept: answer.accept };
  if (answer.mode) args.p_mode = answer.mode;
  if (answer.losersPay) args.p_losers_pay = true;
  const { data, error } = await supabase.rpc('answer_opponent_offer', args);
  if (error) return refusal(error.message);
  return { answer: data as OfferAnswer };
}

export async function fetchMyOpenOpponentOffers(): Promise<OpenOpponentOffer[]> {
  const { data, error } = await supabase.rpc('my_open_opponent_offers');
  if (error) throw new Error(opponentErrorLine(error.message));
  return (data ?? []) as OpenOpponentOffer[];
}

export async function browseLookingTeams(filters: BrowseFilters): Promise<LookingTeam[]> {
  const { data, error } = await supabase.rpc('browse_looking_teams', {
    p_format: filters.format ?? null,
    p_city: filters.city ?? null,
    p_day: filters.day ?? null,
    p_level_min: filters.levelMin ?? null,
    p_level_max: filters.levelMax ?? null,
  });
  if (error) throw new Error(opponentErrorLine(error.message));
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({ ...(r as unknown as LookingTeam), level: num(r.level), rank: num(r.rank) }));
}

export async function fetchTeamLevel(teamId: string, format: string): Promise<{ level: number | null; provisional: boolean } | null> {
  const { data, error } = await supabase.rpc('team_level', { p_team_id: teamId, p_format: format });
  if (error) throw new Error(opponentErrorLine(error.message));
  const row = ((data ?? []) as { level: unknown; provisional: boolean }[])[0];
  return row ? { level: num(row.level), provisional: row.provisional === true } : null;
}

/** The format a team has played most (re-check, 12 December), or null when it has played no games. */
export async function fetchTeamLevelFormat(teamId: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('team_level_format', { p_team_id: teamId });
  if (error) throw new Error(opponentErrorLine(error.message));
  return typeof data === 'string' && data ? data : null;
}

export async function fetchLookingForGames(teamId: string): Promise<LookingForGames | null> {
  const { data, error } = await supabase
    .from('team_looking_for_games')
    .select('team_id, enabled, formats, cities, venue_ids, days, time_from, time_to')
    .eq('team_id', teamId)
    .maybeSingle();
  if (error) throw new Error(opponentErrorLine(error.message));
  return (data as LookingForGames | null) ?? null;
}

export async function fetchCityCentres(): Promise<string[]> {
  const { data, error } = await supabase.from('city_centres').select('city').order('city');
  if (error) throw new Error(opponentErrorLine(error.message));
  return ((data ?? []) as { city: string }[]).map((r) => r.city);
}

export async function setLookingForGames(teamId: string, input: LookingForGamesInput): Promise<{ ok: true } | Refusal> {
  const { error } = await supabase.rpc('set_looking_for_games', {
    p_team_id: teamId,
    p_enabled: input.enabled,
    p_formats: input.formats,
    p_cities: input.cities,
    p_venue_ids: input.venueIds,
    p_days: input.days,
    p_time_from: input.timeFrom,
    p_time_to: input.timeTo,
  });
  if (error) return refusal(error.message);
  return { ok: true };
}

/** My half-pitch bookings where I'm side A's captain and the opposition is
 *  still open with no side B (my_publishable_bookings' can_publish_opposition). */
export async function fetchEligibleOpponentBookings(): Promise<PublishableBooking[]> {
  const rows = await fetchPublishableBookings();
  return rows.filter((b) => b.kind === 'half' && b.side === 'a' && b.can_publish_opposition);
}

/** Personal levels run 1 to 10 (player_levels' check), so team levels do too. */
export const LEVEL_MIN = 1;
export const LEVEL_MAX = 10;

// ---- Days and times (ISO weekdays; times are Cyprus local, as stored) ----

/** The ISO weekdays, Monday first. N4b-5c: each label is read when shown
 *  (a getter), in the language shown then. */
export const ISO_DAYS: { day: number; readonly label: string }[] = [1, 2, 3, 4, 5, 6, 7].map((day) => ({
  day,
  get label() {
    return isoDayLabel(day);
  },
}));

/** "Mon" for 1 … "Sun" for 7, in the app's language, from the shared
 *  helper (12 December): 1 to 7 June 2026 run Monday to Sunday. */
export function isoDayLabel(day: number): string {
  return formatDate(new Date(Date.UTC(2026, 5, day, 12)), { timeZone: 'UTC', weekday: 'short' });
}

/** "Mon, Wed" in week order; every day is "Any day". */
export function daysText(days: number[]): string {
  if (days.length === 0 || days.length === 7) return t('leagues.events.anyDay');
  return ISO_DAYS.filter((d) => days.includes(d.day))
    .map((d) => d.label)
    .join(', ');
}

/** '18:00:00' → '18:00'. */
export function hhmm(time: string): string {
  return time.slice(0, 5);
}

/** A Browse teams row's second line: city, level, formats. */
export function lookingTeamLine(team: LookingTeam): string {
  return [
    team.city ? areaLabel(team.city) : null,
    team.level == null ? null : t('profile.level', { level: levelText(team.level, team.provisional) }),
    team.formats.map(formatLabel).join(', '),
  ]
    .filter(Boolean)
    .join(' · ');
}

/** The filter chip: "5-a-side | Limassol | Mon | Level 4–6", or "Any team". */
export function browseFiltersLabel(f: BrowseFilters): string {
  const parts: string[] = [];
  if (f.format) parts.push(formatLabel(f.format));
  if (f.city) parts.push(areaLabel(f.city));
  if (f.day) parts.push(isoDayLabel(f.day));
  if (f.levelMin != null || f.levelMax != null) {
    parts.push(t('stats.opponent.levelRange', { from: f.levelMin ?? LEVEL_MIN, to: f.levelMax ?? LEVEL_MAX }));
  }
  return parts.length > 0 ? parts.join(' | ') : t('stats.opponent.anyTeam');
}

/** The saved settings in one line: "5-a-side · Mon, Wed · 18:00–24:00". */
export function lookingSummary(row: Pick<LookingForGames, 'formats' | 'days' | 'time_from' | 'time_to'>): string {
  return [row.formats.map(formatLabel).join(', '), daysText(row.days), `${hhmm(row.time_from)}–${hhmm(row.time_to)}`].filter(Boolean).join(' · ');
}

/** Saved settings that the server would accept switched on. */
export function lookingComplete(row: Pick<LookingForGames, 'formats' | 'days'> | null): boolean {
  return row !== null && row.formats.length > 0 && row.days.length > 0;
}
