// S10B: the Events list ("Join an event" on Home; Playtomic 06). An event is
// a tournament for now. Its card shows date | time, name, "Tournament",
// format, teams "9/16", venue (or area) and "€12 per player", all from the
// server's header; the time is the first kick-off once set (Cyprus time).
import { CYPRUS_TIME_ZONE } from '@/lib/calendar/cyprus-time';
import type { TournamentHeader } from '@/lib/match/tournament-api';
import { entryFeeLine } from '@/lib/match/tournament-api';
import { t } from '@/lib/i18n';
import { dateFormat } from '@/lib/i18n/format';
import { formatLabel } from '@/lib/match/league-directory';

export type EventType = 'tournament';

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
};

export type EventFilters = { query: string; format: string | null; day: string | null; type: EventType | null };

const dayFormat = () => dateFormat({ timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
const timeFormat = () => dateFormat({ timeZone: CYPRUS_TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** "Sun 6 Dec" for a Cyprus day (YYYY-MM-DD). */
function dayLabel(day: string): string {
  const p: Record<string, string> = {};
  for (const part of dayFormat().formatToParts(new Date(`${day}T12:00:00Z`))) p[part.type] = part.value;
  return `${p.weekday} ${p.day} ${p.month}`;
}

export function eventCard(tour: TournamentHeader): EventCard {
  const when = !tour.startDate
    ? t('leagues.events.comingSoon')
    : tour.firstKickoffAt
      ? `${dayLabel(tour.startDate)} | ${timeFormat().format(new Date(tour.firstKickoffAt))}`
      : dayLabel(tour.startDate);
  return {
    id: tour.id,
    when,
    name: tour.name,
    type: t('leagues.events.tournament'),
    format: formatLabel(tour.format),
    teams: `${tour.teamsCount}/${tour.maxTeams}`,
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
