import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Linking, Modal } from 'react-native';

import { loadWithFile, withTheme } from '@/components/ui/test-utils';
import {
  describeTrainingError,
  TrainingSlotsSection,
  type TrainingPitch,
  type TrainingSeries,
} from '@/components/venue/training-slots-section';
import { appClash, counterClash } from '@/lib/venue-today.fixtures';

// Recurring training slots (spec 05 section 12, item 4; V1, decided by Panos
// 6 December): a series blocks exactly the pitches picked, through the
// server's functions only. The list, the dates and every clash and amount
// are the server's; no table is written from the app, and every refusal is
// one line in words, never a database message.

loadWithFile(Modal, TrainingSlotsSection);

type Reply = { data: unknown; error: { message: string } | null };
const mockRpc = jest.fn<Promise<Reply>, [string, Record<string, unknown>]>();
const mockFrom = jest.fn();

jest.mock('@/lib/supabase', () => ({
  supabase: { rpc: (name: string, args: Record<string, unknown>) => mockRpc(name, args), from: (t: string) => mockFrom(t) },
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success', Error: 'error' },
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const venue = { id: 'v1', name: 'Nuevo Campo', base_pitches: 3 };
const TODAY = '2026-12-07'; // a Monday in Cyprus

const PITCHES: TrainingPitch[] = [
  { id: 'p1', name: 'Pitch 1' },
  { id: 'p2', name: 'Pitch 2' },
  { id: 'p3', name: 'E2E Pitch iOS Indoor Number Three' },
];

function series(overrides: Partial<TrainingSeries> = {}): TrainingSeries {
  return {
    id: 's1',
    old: false,
    weekday: 1,
    start_time: '18:00:00',
    end_time: '19:30:00',
    pitch_names: ['Pitch 1', 'Pitch 2'],
    note: 'U14 academy training',
    dates_left: 4,
    booking_ids: [],
    ...overrides,
  };
}

const ok = (data: unknown): Reply => ({ data, error: null });
const refused = (message: string): Reply => ({ data: null, error: { message } });

let replies: Record<string, Reply[]>;
function reply(name: string, ...r: Reply[]) {
  replies[name] = [...(replies[name] ?? []), ...r];
}

beforeEach(() => {
  mockRpc.mockReset();
  mockFrom.mockReset();
  replies = {};
  mockRpc.mockImplementation(async (name) => {
    const queue = replies[name] ?? [];
    if (queue.length > 1) return queue.shift()!;
    return queue[0] ?? ok({ series: [], pitches: PITCHES });
  });
});

const calls = (name: string) => mockRpc.mock.calls.filter(([n]) => n === name).map(([, args]) => args);

async function draw(list: { series?: TrainingSeries[]; pitches?: TrainingPitch[] } = {}, settings = {}) {
  reply('venue_training_series', ok({ series: list.series ?? [], pitches: list.pitches ?? PITCHES }));
  const onChanged = jest.fn();
  await render(
    withTheme(<TrainingSlotsSection venue={venue} userId="staff1" today={TODAY} onChanged={onChanged} />, settings),
  );
  await screen.findByText('Pitch 1');
  return { onChanged };
}

async function press(label: string | RegExp) {
  await act(async () => {
    fireEvent.press(screen.getByText(label));
  });
}

async function pressId(id: string) {
  await act(async () => {
    fireEvent.press(screen.getByTestId(id));
  });
}

describe('TrainingSlotsSection', () => {
  it('reads the list from venue_training_series, never a table', async () => {
    await draw({ series: [series()] });
    expect(calls('venue_training_series')).toEqual([{ p_venue_id: 'v1' }]);
    expect(mockFrom).not.toHaveBeenCalled();
    expect(screen.getByText('Tuesdays, 18:00–19:30')).toBeTruthy();
    expect(screen.getByText('Pitch 1, Pitch 2')).toBeTruthy();
    expect(screen.getByText('4 upcoming · U14 academy training')).toBeTruthy();
  });

  it('says so when there is no series', async () => {
    await draw();
    expect(screen.getByText('No recurring slots set up yet.')).toBeTruthy();
  });

  it('lists an old series (from before pitches were picked) too', async () => {
    await draw({ series: [series({ id: null, old: true, pitch_names: [], booking_ids: ['b1', 'b2'], note: null, dates_left: 2 })] });
    expect(screen.getByText('Tuesdays, 18:00–19:30')).toBeTruthy();
    expect(screen.getByText('2 upcoming')).toBeTruthy();
  });

  it('a list that fails to load says so in words, and tries again', async () => {
    reply('venue_training_series', refused('permission denied for function venue_training_series'));
    await render(<TrainingSlotsSection venue={venue} userId="staff1" today={TODAY} onChanged={jest.fn()} />);
    await screen.findByText('Couldn’t load training slots. Try again.');
    expect(screen.queryByText(/permission denied/)).toBeNull();
    replies.venue_training_series = [ok({ series: [series()], pitches: PITCHES })];
    await press('Try again');
    expect(await screen.findByText('Tuesdays, 18:00–19:30')).toBeTruthy();
  });

  it('the venue’s pitches are chips to pick, and the summary has one fact per pill', async () => {
    await draw();
    const summary = () => within(screen.getByTestId('training-summary'));
    for (const fact of ['Mondays', '18:00', '1h', '8 weeks']) expect(summary().getByLabelText(fact)).toBeTruthy();
    expect(summary().queryByLabelText('Pitch 2')).toBeNull();

    await pressId('training-pitch-p2');
    await pressId('training-pitch-p1');
    // The venue's order, whatever order they were picked in.
    expect(summary().getAllByText(/^Pitch/).map((t) => t.props.children)).toEqual(['Pitch 1', 'Pitch 2']);
    expect(screen.getByTestId('training-pitch-p1-check')).toBeTruthy();

    await pressId('training-pitch-p2');
    expect(summary().queryByLabelText('Pitch 2')).toBeNull();
  });

  it('at least one pitch: nothing is sent without one', async () => {
    await draw();
    await press('Create recurring slots');
    expect(screen.getByText('Pick at least one pitch.')).toBeTruthy();
    expect(calls('training_series_clashes')).toEqual([]);
    expect(calls('create_training_series')).toEqual([]);
  });

  it('creates the series with the clash list’s quote when nothing clashes', async () => {
    const { onChanged } = await draw();
    reply('training_series_clashes', ok({ dates: ['2026-12-08'], clashes: [], venue_stripe_fee_cents: 0, quote: 'q1' }));
    reply('create_training_series', ok({ series_id: 's9', dates: Array(8).fill('2026-12-08'), cancelled: 0, call_them: [] }));
    reply('venue_training_series', ok({ series: [series({ id: 's9' })], pitches: PITCHES }));

    await press('Tue');
    await press('20:00');
    await press('1h 30');
    await press('12 weeks');
    await pressId('training-pitch-p3');
    await pressId('training-pitch-p1');
    await act(async () => {
      fireEvent.changeText(screen.getByPlaceholderText('e.g. U14 academy training'), '  U12 squad ');
    });
    await press('Create recurring slots');

    const args = { p_venue_id: 'v1', p_weekday: 1, p_start: '20:00:00', p_minutes: 90, p_weeks: 12, p_pitch_ids: ['p1', 'p3'] };
    expect(calls('training_series_clashes')).toEqual([args]);
    expect(calls('create_training_series')).toEqual([{ ...args, p_note: 'U12 squad', p_expected_quote: 'q1' }]);
    expect(await screen.findByText('Created 8 training slots.')).toBeTruthy();
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(calls('venue_training_series')).toHaveLength(2);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it('a clash shows each game with its date, the server’s fee line, and confirming saves with that quote', async () => {
    const { onChanged } = await draw();
    reply(
      'training_series_clashes',
      ok({
        dates: ['2026-12-08'],
        clashes: [{ ...appClash(), moves: undefined, day: '2026-12-08' }, { ...counterClash(), day: '2026-12-15' }],
        venue_stripe_fee_cents: 245,
        quote: 'q-clash',
      }),
    );
    reply(
      'create_training_series',
      ok({
        series_id: 's9',
        dates: ['2026-12-08', '2026-12-15'],
        cancelled: 2,
        call_them: [{ booking_id: 'b-phone', source: 'phone', contact_name: 'Maria', phone: '+35799000002', day: '2026-12-15', start_time: '19:00:00', refund_cents: 4500 }],
      }),
    );
    await pressId('training-pitch-p1');
    await press('Create recurring slots');

    expect(screen.getByTestId('training-clash-sheet')).toBeTruthy();
    expect(screen.getByText('Tomorrow · 18:00–19:00 · Nikos Georgiou')).toBeTruthy();
    expect(screen.getByText('7 of 10 in · 1 unpaid · Each pays')).toBeTruthy();
    expect(screen.getByText('Tue 15 Dec · 19:00–20:00 · Maria')).toBeTruthy();
    expect(screen.getByTestId('training-clash-fee')).toHaveTextContent("Stripe's fees on these payments: €2.45");
    expect(screen.queryByText('Move pitch')).toBeNull();
    expect(calls('create_training_series')).toEqual([]);

    await pressId('training-clash-confirm');
    expect(calls('create_training_series')[0]).toMatchObject({ p_expected_quote: 'q-clash', p_pitch_ids: ['p1'] });
    expect(screen.getByTestId('training-clash-call')).toBeTruthy();
    expect(screen.getByText('They paid €45.00 at the counter — refund it.')).toBeTruthy();
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Call Maria'));
    });
    expect(open).toHaveBeenCalledWith('tel:+35799000002');
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Created 2 training slots.')).toBeTruthy();
  });

  it('an older booking in the list must be moved first: confirming is off', async () => {
    await draw();
    reply('training_series_clashes', ok({ dates: [], clashes: [{ ...appClash({ legacy: true }), day: TODAY }], venue_stripe_fee_cents: 0, quote: 'q' }));
    await pressId('training-pitch-p1');
    await press('Create recurring slots');
    expect(screen.getByText('Move or cancel it first.')).toBeTruthy();
    await pressId('training-clash-confirm');
    expect(calls('create_training_series')).toEqual([]);
  });

  it('when the games changed meanwhile, the new list shows with the dashboard’s line', async () => {
    await draw();
    const first = { dates: [], clashes: [{ ...appClash(), day: TODAY }], venue_stripe_fee_cents: 245, quote: 'q-old' };
    const second = { dates: [], clashes: [{ ...appClash({ id: 'b-new', booker_name: 'Eleni' }), day: TODAY }], venue_stripe_fee_cents: 245, quote: 'q-new' };
    reply('training_series_clashes', ok(first), ok(second));
    reply('create_training_series', refused('clashes_changed'));
    await pressId('training-pitch-p1');
    await press('Create recurring slots');
    await pressId('training-clash-confirm');
    expect(screen.getByText('The games changed. Check the list again.')).toBeTruthy();
    expect(screen.getByText('Today · 18:00–19:00 · Eleni')).toBeTruthy();
  });

  it('cancels a series by its id, and an old one by its rows', async () => {
    const { onChanged } = await draw({
      series: [series(), series({ id: null, old: true, weekday: 3, pitch_names: [], booking_ids: ['b1', 'b2'] })],
    });
    reply('cancel_training_series', ok({ removed: 4 }));
    await pressId('training-series-cancel-s1');
    await pressId('training-series-cancel-b1,b2');
    expect(calls('cancel_training_series')).toEqual([
      { p_venue_id: 'v1', p_series_id: 's1', p_booking_ids: null },
      { p_venue_id: 'v1', p_series_id: null, p_booking_ids: ['b1', 'b2'] },
    ]);
    expect(onChanged).toHaveBeenCalledTimes(2);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it('a refused cancel says so in words', async () => {
    await draw({ series: [series()] });
    reply('cancel_training_series', refused('series_not_found'));
    await pressId('training-series-cancel-s1');
    expect(screen.getByText('This series is already cancelled.')).toBeTruthy();
  });

  it.each([
    ['no_pitches', 'Pick at least one pitch.'],
    ['invalid_pitches', 'A pitch is closed now. Pick again.'],
    ['invalid_weeks', 'Pick 4, 8, 12 or 26 weeks.'],
    ['invalid_weekday', 'Pick a day of the week.'],
    ['invalid_training_time', 'Pick a start and length ending by midnight.'],
    ['not_venue_staff', "You're not staff at this venue."],
    ['legacy_booking', 'Move or cancel the older booking first.'],
    ['clashes_changed', 'The games changed. Check the list again.'],
    ['duplicate key value violates unique constraint "venue_bookings_active_slot_per_user"', 'Something went wrong. Try again.'],
  ])('a refusal %s is one line in words', (code, words) => {
    const text = describeTrainingError(code);
    expect(text).toBe(words);
    expect(text.split(/\s+/).length).toBeLessThanOrEqual(10);
    expect(text).not.toMatch(/duplicate|constraint|violates/);
  });

  it('a refused list is shown in words, never the server’s message', async () => {
    await draw();
    reply('training_series_clashes', refused('invalid_pitches'));
    await pressId('training-pitch-p1');
    await press('Create recurring slots');
    expect(screen.getByText('A pitch is closed now. Pick again.')).toBeTruthy();
    expect(calls('create_training_series')).toEqual([]);
  });

  it('a database message never reaches the screen', async () => {
    await draw();
    reply('training_series_clashes', refused('duplicate key value violates unique constraint "venue_bookings_active_slot_per_user"'));
    await pressId('training-pitch-p1');
    await press('Create recurring slots');
    expect(screen.getByText('Something went wrong. Try again.')).toBeTruthy();
    expect(screen.queryByText(/duplicate key/)).toBeNull();
  });

  it.each([
    ['100%, light', { textScale: 1, appearance: 'light' }],
    ['200%, light', { textScale: 2, appearance: 'light' }],
    ['100%, dark', { textScale: 1, appearance: 'dark' }],
    ['200%, dark', { textScale: 2, appearance: 'dark' }],
  ])('at %s every name is shown whole', async (_, settings) => {
    await draw({ series: [series({ pitch_names: ['E2E Pitch iOS Indoor Number Three'] })] }, settings);
    const chip = screen.getAllByText('E2E Pitch iOS Indoor Number Three');
    for (const el of chip) expect(el.props.numberOfLines).toBeUndefined();
    await pressId('training-pitch-p3');
    expect(within(screen.getByTestId('training-summary')).getByLabelText('E2E Pitch iOS Indoor Number Three')).toBeTruthy();
    expect(screen.getByText('Tuesdays, 18:00–19:30').props.numberOfLines).toBeUndefined();
    expect(screen.getByText('Create recurring slots')).toBeTruthy();
  });
});
