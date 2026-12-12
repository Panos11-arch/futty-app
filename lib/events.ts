// S10B: the Events list ("Join an event" on Home; Playtomic 06). An event is
// a tournament for now. Its card shows date | time, name, "Tournament",
// format, teams "9/16", venue (or area) and "€12 per player", all from the
// server's header; the time is the first kick-off once set (Cyprus time).
//
// La Rouleta (moved to Anghelo, 10 December): the public La Rouletas from
// la_rouleta_open_list are mixed in by date. Their card shows the day and
// time, "La Rouleta", the format, "{teams}/4 teams", the venue, the team's
// price (team_cents, "per team") and when sign-ups close, all from the
// server's row. A card opens the La Rouleta join page.
import { CYPRUS_TIME_ZONE } from '@/lib/calendar/cyprus-time';
import { eventTimeZone, withEventTimeLabel } from '@/lib/calendar/event-time';
import type { TournamentHeader } from '@/lib/match/tournament-api';
import { entryFeeLine } from '@/lib/match/tournament-api';
import { t } from '@/lib/i18n';
import { dateFormat, tCount } from '@/lib/i18n/format';
import { formatLabel } from '@/lib/match/league-directory';
import { gameFormatLabel } from '@/lib/i18n/game-format';
import { formatDate } from '@/lib/i18n/format';
import { formatEuros } from '@/lib/money/format';
import { supabase } from '@/lib/supabase';

export type EventType = 'tournament' | 'la_rouleta';

export type EventCard = {
  id: string;
  when: string;
  name: string;
  type: string;
  format: string;
  teams: string;
  place: string;
  /** Null when it's free. */
  price: string | null;
  /** La Rouleta only: "Sign-ups close Fri 18 Dec, 18:00". */
  deadline?: string;
};

export type EventFilters = { query: string; format: string | null; day: string | null; type: EventType | null };

// The weekday comes from the shared helper (12 December), as every screen's.
const dayFormat = () => dateFormat({ timeZone: 'UTC', day: 'numeric', month: 'short' });
// Android bug hunt 12 Dec (bug 11): an EFEK tournament's kick-off in UK time, labelled.
const timeFormat = (efek: boolean) => dateFormat({ timeZone: eventTimeZone(efek), hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** "Sun 6 Dec" for a Cyprus day (YYYY-MM-DD). */
function dayLabel(day: string): string {
  const p: Record<string, string> = {};
  const noon = new Date(`${day}T12:00:00Z`);
  for (const part of dayFormat().formatToParts(noon)) p[part.type] = part.value;
  return `${formatDate(noon, { timeZone: 'UTC', weekday: 'short' })} ${p.day} ${p.month}`;
}

export function eventCard(tour: TournamentHeader): EventCard {
  const when = !tour.startDate
    ? t('leagues.events.comingSoon')
    : tour.firstKickoffAt
      ? `${dayLabel(tour.startDate)} | ${withEventTimeLabel(timeFormat(tour.efek === true).format(new Date(tour.firstKickoffAt)), tour.efek === true)}`
      : dayLabel(tour.startDate);
  return {
    id: tour.id,
    when,
    name: tour.name,
    type: t('leagues.events.tournament'),
    format: formatLabel(tour.format),
    // No team limit (EFEK UK): only the teams signed up, never "1/null".
    teams: tour.maxTeams === null ? tCount('leagues.tournament.teams', tour.teamsCount) : `${tour.teamsCount}/${tour.maxTeams}`,
    place: tour.venueName ?? tour.area,
    price: tour.entryFeeCents > 0 ? entryFeeLine(tour.entryFeeCents) : null,
  };
}

/** Not finished or cancelled; soonest first, those without dates last. */
export function upcomingEvents(list: TournamentHeader[]): TournamentHeader[] {
  return list
    .filter((t) => t.status !== 'finished' && t.status !== 'cancelled')
    .sort((a, b) => {
      if (!a.startDate !== !b.startDate) return a.startDate ? -1 : 1;
      return (a.startDate ?? '').localeCompare(b.startDate ?? '') || a.name.localeCompare(b.name);
    });
}

export function filterEvents(list: TournamentHeader[], f: EventFilters): TournamentHeader[] {
  const q = f.query.trim().toLowerCase();
  return list.filter((t) => {
    if (q && ![t.name, t.venueName ?? '', t.area].some((s) => s.toLowerCase().includes(q))) return false;
    if (f.format && t.format !== f.format) return false;
    if (f.day && !(t.startDate && t.startDate <= f.day && (t.endDate ?? t.startDate) >= f.day)) return false;
    // Every event is a tournament for now.
    if (f.type && f.type !== 'tournament') return false;
    return true;
  });
}

export function eventRoute(id: string) {
  return { pathname: '/leagues/tournament/[id]' as const, params: { id } };
}

// ---- La Rouleta --------------------------------------------------------------

/** A row of la_rouleta_open_list: a public La Rouleta still taking teams. */
export type OpenLaRouleta = {
  booking_id: string;
  venue_id: string;
  venue_name: string;
  /** Cyprus day, YYYY-MM-DD. */
  day: string;
  /** Cyprus time, HH:MM:SS. */
  start_time: string;
  format: string;
  /** What each team pays. */
  team_cents: number;
  /** Teams holding a place now (of 4). */
  teams: number;
  signups_close_at: string;
};

/** A La Rouleta always has 4 teams (spec 13, "La Rouleta quick tournaments"). */
export const LA_ROULETA_TEAMS = 4;

export async function listOpenLaRouletas(): Promise<{ rows: OpenLaRouleta[]; error: string | null }> {
  const { data, error } = await supabase.rpc('la_rouleta_open_list');
  if (error) return { rows: [], error: error.message };
  return { rows: (data ?? []) as OpenLaRouleta[], error: null };
}

/** One event in the list: a tournament or a La Rouleta. */
export type EventItem =
  | { kind: 'tournament'; id: string; tournament: TournamentHeader }
  | { kind: 'la_rouleta'; id: string; laRouleta: OpenLaRouleta };

/** "Fri 18 Dec, 18:00": an instant in Cyprus time, in the app's language. */
function instantLabel(iso: string): string {
  return formatDate(new Date(iso), {
    timeZone: CYPRUS_TIME_ZONE,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}

export function laRouletaCard(r: OpenLaRouleta): EventCard {
  return {
    id: r.booking_id,
    when: `${dayLabel(r.day)} | ${r.start_time.slice(0, 5)}`,
    name: t('laRouleta.title'),
    type: t('laRouleta.title'),
    format: gameFormatLabel(r.format),
    teams: t('leagues.events.laRouletaTeams', { teams: r.teams }),
    place: r.venue_name,
    price: t('leagues.events.perTeam', { price: formatEuros(r.team_cents) }),
    deadline: t('laRouleta.signupsClose', { when: instantLabel(r.signups_close_at) }),
  };
}

/** Still open: fewer than 4 teams and sign-ups not closed (the server already
 *  leaves the others out; this only keeps a stale row off the list). */
export function laRouletaOpen(r: OpenLaRouleta, now: Date = new Date()): boolean {
  return r.teams < LA_ROULETA_TEAMS && new Date(r.signups_close_at).getTime() > now.getTime();
}

/** Sort key: the Cyprus day, then the Cyprus time (an order, not words: EFEK too); '' for a tournament with no kick-off yet. */
function sortKey(item: EventItem): { day: string | null; time: string; name: string } {
  if (item.kind === 'la_rouleta') {
    return { day: item.laRouleta.day, time: item.laRouleta.start_time.slice(0, 5), name: t('laRouleta.title') };
  }
  const tour = item.tournament;
  const time = tour.firstKickoffAt ? timeFormat(false).format(new Date(tour.firstKickoffAt)) : '';
  return { day: tour.startDate, time, name: tour.name };
}

/** Tournaments (upcomingEvents) and open La Rouletas, mixed by date: soonest
 *  first, those without dates last. */
export function eventItems(tournaments: TournamentHeader[], rouletas: OpenLaRouleta[], now: Date = new Date()): EventItem[] {
  const items: EventItem[] = [
    ...upcomingEvents(tournaments).map((tournament) => ({ kind: 'tournament' as const, id: tournament.id, tournament })),
    ...rouletas.filter((r) => laRouletaOpen(r, now)).map((laRouleta) => ({ kind: 'la_rouleta' as const, id: laRouleta.booking_id, laRouleta })),
  ];
  return items
    .map((item) => ({ item, key: sortKey(item) }))
    .sort((a, b) => {
      if (!a.key.day !== !b.key.day) return a.key.day ? -1 : 1;
      return (
        (a.key.day ?? '').localeCompare(b.key.day ?? '') || a.key.time.localeCompare(b.key.time) || a.key.name.localeCompare(b.key.name)
      );
    })
    .map(({ item }) => item);
}

export function filterEventItems(list: EventItem[], f: EventFilters): EventItem[] {
  return list.filter((item) => {
    if (item.kind === 'tournament') {
      if (f.type && f.type !== 'tournament') return false;
      return filterEvents([item.tournament], { ...f, type: null }).length === 1;
    }
    const r = item.laRouleta;
    if (f.type && f.type !== 'la_rouleta') return false;
    const q = f.query.trim().toLowerCase();
    if (q && ![t('laRouleta.title'), r.venue_name].some((s) => s.toLowerCase().includes(q))) return false;
    if (f.format && r.format !== f.format) return false;
    if (f.day && r.day !== f.day) return false;
    return true;
  });
}

export function eventItemCard(item: EventItem): EventCard {
  return item.kind === 'tournament' ? eventCard(item.tournament) : laRouletaCard(item.laRouleta);
}

/** The day an event starts on, for the Day chip (null when not dated). */
export function eventItemDay(item: EventItem): string | null {
  return item.kind === 'tournament' ? item.tournament.startDate : item.laRouleta.day;
}

export function eventItemFormat(item: EventItem): string {
  return item.kind === 'tournament' ? item.tournament.format : item.laRouleta.format;
}

export function laRouletaJoinRoute(bookingId: string) {
  return { pathname: '/la-rouleta-join' as const, params: { bookingId } };
}

export function eventItemRoute(item: EventItem) {
  return item.kind === 'tournament' ? eventRoute(item.id) : laRouletaJoinRoute(item.id);
}
