// La Rouleta quick tournaments (P4a; spec 13 "La Rouleta quick tournaments").
// Two pitches of one format at one venue for the same 2 hours, 4 Futty teams,
// every player with Premium. Everything shown comes from the server: the
// quote (la_rouleta_quote) gives the free pitch pairs, the team's amount and
// the format size; this file only puts those amounts and the server's
// refusals into words. It never adds, divides or works out an amount, and it
// sends only ids and choices (venue, day, start, format, team, pitches).
//
// Reads for P4b (the games, the table and the finals): la_rouleta_detail,
// fetchLaRouletaDetail below.
import { ensurePhone, noticePhoneRequired, PHONE_REQUIRED } from '@/lib/account-phone';
import { t } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { formatEuros } from '@/lib/money/format';
import { ruleText } from '@/lib/rules';
import { supabase } from '@/lib/supabase';

/** Two pitches free together for the 2 hours (ids and names in the same order). */
export type PitchPair = { pitch_ids: string[]; names: string[] };

/** A Futty team the caller captains. */
export type MyTeam = { team_id: string; name: string };

/** la_rouleta_quote with the slot's fields: what the booking screen shows.
 *  available false here is premium_required (amounts and pairs still come)
 *  or slot_full (no free pair: pairs is empty). */
export type LaRouletaOffer = {
  available: boolean;
  /** Why it can't be booked (premium_required still returns the amounts). */
  error: string | null;
  venue_id: string;
  day: string;
  start_time: string;
  end_time: string;
  format: string;
  pairs: PitchPair[];
  /** What each team pays (€60.00 on a €60-an-hour 5-a-side). */
  team_cents: number;
  total_cents: number;
  /** The format's size: the team's amount is split this way until 24 hours before kickoff. */
  format_players: number;
  /** The team's amount ÷ the format size: what each player pays with a full team. */
  player_cents: number;
  teams: number;
  signups_close_at: string;
  /** How long before kickoff sign-ups close (app_rules, 24). */
  signup_close_hours: number;
  my_teams: MyTeam[];
};

/** la_rouleta_quote's early refusal (no two pitches of the format here, the
 *  slot in the past, sign-ups closed...): the code and nothing else. */
export type LaRouletaQuoteRefused = { available: false; error: string };

/** la_rouleta_quote: either the slot's fields or a bare refusal. */
export type LaRouletaQuote = LaRouletaOffer | LaRouletaQuoteRefused;

/** The quote's slot fields, or null for a bare refusal. */
export function laRouletaOffer(quote: LaRouletaQuote): LaRouletaOffer | null {
  return 'pairs' in quote && Array.isArray(quote.pairs) && Array.isArray(quote.my_teams) ? quote : null;
}

/**
 * The Book tab's La Rouleta row (bug, 11 December): only where the server's
 * quote has a free pair of pitches hosting the format for the 2 hours, and
 * says it is available, or would be with Premium (the screen offers Go
 * Premium). A combination is never one of the pitches (the server's rule);
 * the app works out no pairs.
 */
export function laRouletaPossible(quote: LaRouletaQuote): boolean {
  const offer = laRouletaOffer(quote);
  if (!offer || offer.pairs.length === 0) return false;
  return offer.available || offer.error === PREMIUM_REQUIRED;
}

/** A player in a La Rouleta team, as la_rouleta_detail gives it. */
export type LaRouletaPlayer = { profile_id: string; name: string | null; status: string };

/** A team in a La Rouleta (slot 1 to 4). */
export type LaRouletaTeam = {
  slot: number;
  team_id: string;
  name: string;
  captain_id: string;
  /** Panos, 11 December: the captain's name, the places the team still
   *  takes from a post (the server counts them) and its open post. */
  captain_name?: string | null;
  missing?: number;
  open_post?: LaRouletaTeamPost | null;
  counted: boolean;
  players: LaRouletaPlayer[];
};

/** A team's open public post: how many it asked for and how many joined. */
export type LaRouletaTeamPost = { id: string; players_needed: number; joined: number };

/** la_rouleta_detail: the La Rouleta P4b reads (pitches, teams, confirmed). */
export type LaRouletaDetail = {
  booking_id: string;
  status: 'open' | 'confirmed' | 'cancelled';
  confirmed: boolean;
  pitches: { pitch_id: string; name: string; number: number }[];
  teams: LaRouletaTeam[];
  [key: string]: unknown;
};

export type Booked = { booking_id: string; share_id: string; slot: number; team_cents: number; format_players: number };

/** The refusals the server gives that need a different way forward. */
export const PREMIUM_REQUIRED = 'premium_required';

/** A server refusal in words; an unknown one is the generic line. */
export function laRouletaErrorLine(code: string | null | undefined): string {
  if (code === PHONE_REQUIRED) return t('accountPhone.ask');
  const key = `laRouleta.errors.${code ?? 'generic'}`;
  const line = t(key);
  return line === key ? t('ui.errors.tryAgain') : line;
}

/** "Your team pays €60.00 for the La Rouleta, split between its players. With
 *  fewer than 5, each pays more after the match.": the server's amounts. */
export function captainLine(quote: Pick<LaRouletaOffer, 'team_cents' | 'format_players'>): string {
  return t('laRouleta.captainLine', { amount: formatEuros(quote.team_cents), players: quote.format_players });
}

/** "€12.00 each" with a full team. */
export function perPlayerLine(quote: Pick<LaRouletaOffer, 'player_cents'>): string {
  return t('laRouleta.perPlayer', { amount: formatEuros(quote.player_cents) });
}

/** "With 5 players. Your team pays €60.00." */
export function perPlayerHint(quote: Pick<LaRouletaOffer, 'format_players' | 'team_cents'>): string {
  return t('laRouleta.perPlayerHint', { players: quote.format_players, team: formatEuros(quote.team_cents) });
}

/**
 * LR-FIX: when the saved cards are held, from app_rules.rouleta_hold_lead_days
 * (the number the server holds them by). With no rules loaded, the same
 * sentence without the number (lib/rules.ts): never a guess.
 */
export function holdLine(): string {
  return ruleText(
    (r) => tCount('laRouleta.holdLine', r.rouleta_hold_lead_days, { days: r.rouleta_hold_lead_days }),
    t('laRouleta.holdLineAny'),
  );
}

/** "Pitch 1 and Pitch 2". */
export function pitchPairLabel(pair: PitchPair): string {
  return t('laRouleta.pitchPair', { a: pair.names[0] ?? '', b: pair.names[1] ?? '' });
}

/** "5 v 5" / "5x5" from the venue's format ('5-a-side'). */
export function formatLabel(format: string): string {
  const players = Number.parseInt(format, 10);
  return Number.isFinite(players) ? t('laRouleta.formatValue', { players }) : format;
}

/** "18:00–20:00". */
export function timeRangeLabel(quote: Pick<LaRouletaOffer, 'start_time' | 'end_time'>): string {
  return t('laRouleta.timeRange', { start: quote.start_time.slice(0, 5), end: quote.end_time.slice(0, 5) });
}

export async function fetchLaRouletaQuote(venueId: string, day: string, start: string, format: string): Promise<LaRouletaQuote> {
  const { data, error } = await supabase.rpc('la_rouleta_quote', {
    p_venue_id: venueId,
    p_day: day,
    p_start: start,
    p_format: format,
  });
  if (error) throw new Error(laRouletaErrorLine(error.message));
  // A refusal comes without the slot's fields: kept as a bare refusal so no
  // screen reads what isn't there.
  const quote = (data ?? {}) as Partial<LaRouletaOffer>;
  if (!Array.isArray(quote.pairs) || !Array.isArray(quote.my_teams)) {
    return { available: false, error: quote.error ?? 'generic' };
  }
  return quote as LaRouletaOffer;
}

/** Books the La Rouleta with the caller's team on the two chosen pitches. */
export async function bookLaRouleta(choice: {
  venueId: string;
  day: string;
  start: string;
  format: string;
  teamId: string;
  pitchIds: string[];
}): Promise<{ booked: Booked } | { error: string; code: string }> {
  // Spec 13, phone numbers: no booking without a mobile.
  if (!(await ensurePhone())) return { error: laRouletaErrorLine(PHONE_REQUIRED), code: PHONE_REQUIRED };
  const { data, error } = await supabase.rpc('book_la_rouleta', {
    p_venue_id: choice.venueId,
    p_day: choice.day,
    p_start: choice.start,
    p_format: choice.format,
    p_team_id: choice.teamId,
    p_pitch_ids: choice.pitchIds,
  });
  noticePhoneRequired(error?.message);
  if (error) return { error: laRouletaErrorLine(error.message), code: error.message };
  return { booked: data as Booked };
}

/** The booker makes it public: any captain can find it and join. */
export async function makeLaRouletaPublic(bookingId: string): Promise<string | null> {
  const { error } = await supabase.rpc('make_la_rouleta_public', { p_booking_id: bookingId });
  return error ? laRouletaErrorLine(error.message) : null;
}

/** The booker invites teams; their captains are told. */
export async function inviteLaRouletaTeams(bookingId: string, teamIds: string[]): Promise<string | null> {
  if (teamIds.length === 0) return null;
  const { error } = await supabase.rpc('invite_la_rouleta_teams', { p_booking_id: bookingId, p_team_ids: teamIds });
  return error ? laRouletaErrorLine(error.message) : null;
}

/** P4b's read: the La Rouleta's two pitches, its 4 teams (captains and
 *  players) and whether it is confirmed. */
export async function fetchLaRouletaDetail(bookingId: string): Promise<LaRouletaDetail> {
  const { data, error } = await supabase.rpc('la_rouleta_detail', { p_booking_id: bookingId });
  if (error) throw new Error(laRouletaErrorLine(error.message));
  return data as LaRouletaDetail;
}
