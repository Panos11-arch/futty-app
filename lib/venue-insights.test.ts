import { emptyWeek, weeklyKpis } from './venue-insights.fixtures';
import {
  byDayLabel,
  byHourLabel,
  dayName,
  countChange,
  fetchLastWeeks,
  fetchThisWeek,
  fetchWeeklyKpis,
  insightsError,
  isEmpty,
  moneyChange,
  percent,
  pointsChange,
  spokenChange,
  weekLabel,
  weekStartOf,
  weekStarts,
} from './venue-insights';

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }));

beforeEach(() => mockRpc.mockReset());

describe('the weeks (Monday to Sunday, Cyprus dates)', () => {
  it('finds the Monday of any day, Sunday included', () => {
    expect(weekStartOf('2026-12-07')).toBe('2026-12-07'); // Monday
    expect(weekStartOf('2026-12-13')).toBe('2026-12-07'); // Sunday
    expect(weekStartOf('2027-01-01')).toBe('2026-12-28'); // across the year
  });

  it('this week first, then the weeks before', () => {
    expect(weekStarts(4, '2026-12-09')).toEqual(['2026-12-07', '2026-11-30', '2026-11-23', '2026-11-16', '2026-11-09']);
  });

  it('names a week in words', () => {
    expect(weekLabel('2026-11-23', '2026-11-29')).toBe('23 to 29 November');
    expect(weekLabel('2026-12-28', '2027-01-03')).toBe('28 December to 3 January');
  });
});

describe('fetching', () => {
  it('asks venue_weekly_kpis for one week', async () => {
    mockRpc.mockResolvedValue({ data: weeklyKpis('2026-11-30'), error: null });
    expect((await fetchWeeklyKpis('v1', '2026-11-30')).week_start).toBe('2026-11-30');
    expect(mockRpc).toHaveBeenCalledWith('venue_weekly_kpis', { p_venue_id: 'v1', p_week_start: '2026-11-30' });
  });

  it('the card: this week and last week', async () => {
    mockRpc.mockImplementation((_fn: string, args: { p_week_start: string }) =>
      Promise.resolve({ data: weeklyKpis(args.p_week_start), error: null }),
    );
    const { now, before } = await fetchThisWeek('v1', '2026-12-09');
    expect([now.week_start, before.week_start]).toEqual(['2026-12-07', '2026-11-30']);
  });

  it('the screen: the last 4 weeks that are over, newest first', async () => {
    mockRpc.mockImplementation((_fn: string, args: { p_week_start: string }) =>
      Promise.resolve({ data: weeklyKpis(args.p_week_start), error: null }),
    );
    const weeks = await fetchLastWeeks('v1', '2026-12-09');
    expect(weeks.map((w) => w.week_start)).toEqual(['2026-11-30', '2026-11-23', '2026-11-16', '2026-11-09']);
  });

  it('a refusal comes back in words', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'not_found' } });
    await expect(fetchWeeklyKpis('v1', '2026-11-30')).rejects.toThrow('This venue isn’t linked to your account.');
    expect(insightsError('anything')).toBe('Something went wrong. Try again.');
  });
});

describe('empty', () => {
  it('only when nothing happened in any of the weeks', () => {
    expect(isEmpty([emptyWeek('2026-11-30'), emptyWeek('2026-11-23')])).toBe(true);
    expect(isEmpty([emptyWeek('2026-11-30'), weeklyKpis('2026-11-23')])).toBe(false);
  });
});

describe('change pills (my call)', () => {
  it('counts: the difference, good or bad by which way is better', () => {
    expect(countChange(57, 53)).toEqual({ label: '+4', tone: 'positive' });
    expect(countChange(5, 4, 'down')).toEqual({ label: '+1', tone: 'danger' });
    expect(countChange(5, 6, 'down')).toEqual({ label: '−1', tone: 'positive' });
    expect(countChange(18, 20, 'either')).toEqual({ label: '−2', tone: 'neutral' });
    expect(countChange(3, 3)).toEqual({ label: '0', tone: 'neutral' });
  });

  it('money: a whole percentage; none when the week before had none', () => {
    expect(moneyChange(206000, 193000)).toEqual({ label: '+7%', tone: 'positive' });
    expect(moneyChange(0, 100)).toEqual({ label: '−100%', tone: 'danger' });
    expect(moneyChange(100, 0)).toBeNull();
  });

  it('how full: points; none without open hours', () => {
    expect(pointsChange(52, 49)).toEqual({ label: '+3 pts', tone: 'positive' });
    expect(pointsChange(null, 49)).toBeNull();
  });

  it('read aloud', () => {
    expect(spokenChange({ label: '+4', tone: 'positive' })).toBe('up 4');
    expect(spokenChange({ label: '−7%', tone: 'danger' })).toBe('down 7%');
    expect(spokenChange({ label: '+3 pts', tone: 'positive' })).toBe('up 3 points');
    expect(spokenChange({ label: '0', tone: 'neutral' })).toBe('no change');
    expect(spokenChange(null)).toBe('no change shown');
  });
});

describe('the charts read aloud: one label each', () => {
  const week = weeklyKpis('2026-11-23');

  it('by day: each day and its % full', () => {
    expect(byDayLabel(week.occupancy.by_day)).toBe(
      'How full, by day: Monday 41%, Tuesday 47%, Wednesday closed, Thursday 61%, Friday 68%, Saturday 54%, Sunday 38%',
    );
  });

  it('by hour: each open day, each of its hours and its % full', () => {
    expect(byHourLabel(week.occupancy.by_hour)).toBe(
      'By hour: Monday: 18:00 0%, 19:00 50%; Tuesday: 19:00 100%; Sunday: 23:00 50%',
    );
    expect(byHourLabel([])).toBe('By hour: no open hours');
  });

  it('a day by name', () => {
    expect(dayName('2026-11-27')).toBe('Friday');
    expect(dayName('2026-11-23')).toBe('Monday');
  });

  it('a percentage or a dash', () => {
    expect(percent(52)).toBe('52%');
    expect(percent(null)).toBe('–');
  });
});
