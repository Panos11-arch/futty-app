// N1 test data: venue_weekly_kpis as the server returns it (sample numbers).
import type { WeeklyKpis } from '@/lib/venue-insights';
import { addDays } from '@/lib/venue-today';

export function weeklyKpis(weekStart: string, overrides: Partial<WeeklyKpis> = {}): WeeklyKpis {
  const pcts = [41, 47, null, 61, 68, 54, 38];
  return {
    week_start: weekStart,
    week_end: addDays(weekStart, 6),
    bookings: { made: 57, played: 52, cancelled: 5 },
    revenue_cents: 206000,
    revenue_sources: { app_card: 150000, app_cash: 6000, walk_in: 40000, phone: 10000 },
    app_bookings: 33,
    counter_bookings: { walk_in: 18, phone: 6 },
    no_shows: 5,
    occupancy: {
      booked_h: 52,
      open_h: 100,
      pct: 52,
      by_pitch: [
        { pitch_id: 'p1', name: 'Pitch 1', booked_h: 30, open_h: 50, pct: 60 },
        { pitch_id: 'p2', name: 'Pitch 2 with a very long name for wrapping', booked_h: 22, open_h: 50, pct: 44 },
      ],
      by_day: pcts.map((pct, i) => ({ day: addDays(weekStart, i), booked_h: 1, open_h: pct === null ? 0 : 12, pct })),
      by_hour: [
        { isodow: 1, hour: 18, booked_h: 0, open_h: 2, pct: 0 },
        { isodow: 1, hour: 19, booked_h: 1, open_h: 2, pct: 50 },
        { isodow: 2, hour: 19, booked_h: 2, open_h: 2, pct: 100 },
        { isodow: 7, hour: 23, booked_h: 1, open_h: 2, pct: 50 },
      ],
      busiest: { day: addDays(weekStart, 4), pct: 68 },
      quietest: { day: addDays(weekStart, 6), pct: 38 },
    },
    rating: { average: 4.6, count: 18 },
    ...overrides,
  };
}

/** A week with nothing in it. */
export function emptyWeek(weekStart: string): WeeklyKpis {
  return weeklyKpis(weekStart, {
    bookings: { made: 0, played: 0, cancelled: 0 },
    revenue_cents: 0,
    revenue_sources: { app_card: 0, app_cash: 0, walk_in: 0, phone: 0 },
    app_bookings: 0,
    counter_bookings: { walk_in: 0, phone: 0 },
    no_shows: 0,
    occupancy: { booked_h: 0, open_h: 84, pct: 0, by_pitch: [], by_day: [], by_hour: [], busiest: null, quietest: null },
    rating: null,
  });
}
