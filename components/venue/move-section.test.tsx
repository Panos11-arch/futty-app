import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { MoveSection, type MoveSectionProps } from '@/components/venue/move-section';
import { i18n } from '@/lib/i18n';
import type { MoveHistoryRow } from '@/lib/venue-move';
import { formatWait } from '@/lib/venue-move.fixtures';
import { PITCH_1, PITCH_2 } from '@/lib/venue-today.fixtures';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

// On a booking in the dashboard (spec 13, "Moving bookings, refunds until
// kickoff and phone numbers", section 3): Move (one tap, and the
// screen-reader path for every move) and the booking's moves: who, when,
// from and to, newest first.

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../../tests/r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

function move(overrides: Partial<MoveHistoryRow> = {}): MoveHistoryRow {
  return {
    id: 'm1',
    seq: 1,
    moved_by: 'owner',
    moved_at: '2026-12-13T08:00:00Z',
    from_day: '2026-12-20',
    from_start_time: '18:00:00',
    from_end_time: '19:00:00',
    from_pitch_ids: ['p1'],
    to_day: '2026-12-20',
    to_start_time: '19:00:00',
    to_end_time: '20:00:00',
    to_pitch_ids: ['p2'],
    ...overrides,
  };
}

function props(overrides: Partial<MoveSectionProps> = {}): MoveSectionProps {
  return {
    bookingId: 'b1',
    canMove: true,
    pitches: [PITCH_1, PITCH_2],
    me: { id: 'owner', name: 'Eleni Christou' },
    now: new Date('2026-12-13T10:00:00Z'),
    onMove: jest.fn(),
    loadHistory: jest.fn(async () => ({ data: [] as MoveHistoryRow[] })),
    ...overrides,
  };
}

async function draw(p = props()) {
  await render(<MoveSection {...p} />);
  await act(async () => {});
  return p;
}

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('MoveSection', () => {
  it('Move opens the Move sheet in one tap, with a label for screen readers', async () => {
    const p = await draw();
    const button = screen.getByTestId('booking-move');
    expect(button).toHaveTextContent('Move');
    expect(button.props.accessibilityLabel).toBe('Move this booking');
    expect(button.props.accessibilityRole).toBe('button');
    await fireEvent.press(button);
    expect(p.onMove).toHaveBeenCalled();
  });

  it('no Move on a booking that can’t move (cancelled)', async () => {
    await draw(props({ canMove: false }));
    expect(screen.queryByTestId('booking-move')).toBeNull();
  });

  it('no moves yet: no history heading', async () => {
    const p = await draw();
    expect(p.loadHistory).toHaveBeenCalledWith('b1');
    expect(screen.queryByTestId('booking-move-history')).toBeNull();
  });

  it('the moves, newest first by seq, with who, when, from and to', async () => {
    const rows = [
      move({ id: 'm2', seq: 2, from_start_time: '19:00:00', from_pitch_ids: ['p2'], to_start_time: '20:30:00', to_pitch_ids: ['p1'] }),
      move({ id: 'm1', seq: 1 }),
    ];
    await draw(props({ loadHistory: jest.fn(async () => ({ data: rows })) }));
    const history = screen.getByTestId('booking-move-history');
    expect(within(history).getByText('Moves')).toBeTruthy();
    const first = screen.getByTestId('booking-move-m2');
    const second = screen.getByTestId('booking-move-m1');
    expect(first).toHaveTextContent(/Sun 20 Dec, 19:00, Pitch 2 → Sun 20 Dec, 20:30, Pitch 1/);
    expect(second).toHaveTextContent(/Sun 20 Dec, 18:00, Pitch 1 → Sun 20 Dec, 19:00, Pitch 2/);
    expect(first).toHaveTextContent(/Moved by Eleni Christou, 10:00/);
    // Newest first on screen.
    const ids = within(history)
      .getAllByTestId(/^booking-move-m/)
      .map((n) => n.props.testID);
    expect(ids).toEqual(['booking-move-m2', 'booking-move-m1']);
  });

  it('a move by anyone but the viewer says venue staff', async () => {
    await draw(props({ loadHistory: jest.fn(async () => ({ data: [move({ moved_by: 'other' })] })) }));
    expect(screen.getByTestId('booking-move-m1')).toHaveTextContent(/Moved by Venue staff, 10:00/);
  });

  it('a failed history read shows nothing rather than an error', async () => {
    await draw(props({ loadHistory: jest.fn(async () => ({ error: 'x' })) }));
    expect(screen.queryByTestId('booking-move-history')).toBeNull();
    expect(screen.getByTestId('booking-move')).toBeTruthy();
  });

  it('reads the history again when the booking moves (reloadKey)', async () => {
    const loadHistory = jest.fn(async () => ({ data: [] as MoveHistoryRow[] }));
    const p = props({ loadHistory });
    const view = await render(<MoveSection {...p} />);
    await act(async () => {});
    await view.rerender(<MoveSection {...p} reloadKey={1} />);
    await act(async () => {});
    expect(loadHistory).toHaveBeenCalledTimes(2);
  });

  it('in Greek', async () => {
    await i18n.changeLanguage('el');
    await draw(props({ loadHistory: jest.fn(async () => ({ data: [move()] })) }));
    expect(screen.getByTestId('booking-move')).toHaveTextContent('Μετακίνηση');
    expect(screen.getByText('Μετακινήσεις')).toBeTruthy();
    expect(screen.getByText('Κυρ 20 Δεκ, 18:00, Pitch 1 → Κυρ 20 Δεκ, 19:00, Pitch 2')).toBeTruthy();
    expect(screen.getByText('Μετακίνηση από Eleni Christou, 10:00')).toBeTruthy();
  });
});

describe('MoveSection while a format change waits (spec 13 section 4)', () => {
  // Example E waiting: €41.80, until 18:15 Cyprus time (16:15 UTC).
  const now = new Date('2026-12-13T16:00:00Z');

  it('«Awaiting payment» with the deadline, the server’s amount and where it goes', async () => {
    await draw(props({ now, wait: formatWait() }));
    const card = screen.getByTestId('booking-move-wait');
    expect(within(card).getByText('Awaiting payment')).toBeTruthy();
    expect(within(card).getByText('Pay by 18:15')).toBeTruthy();
    expect(within(card).getByText('€41.80')).toBeTruthy();
    expect(within(card).getByText('7-a-side')).toBeTruthy();
    expect(within(card).getByText('Sun 20 Dec, 19:00, Pitch 1 + Pitch 2')).toBeTruthy();
  });

  it('nothing waiting: no card', async () => {
    await draw(props({ wait: null }));
    expect(screen.queryByTestId('booking-move-wait')).toBeNull();
  });

  it('in Greek', async () => {
    await i18n.changeLanguage('el');
    await draw(props({ now, wait: formatWait() }));
    const card = screen.getByTestId('booking-move-wait');
    expect(within(card).getByText('Αναμονή πληρωμής')).toBeTruthy();
    expect(within(card).getByText('Πληρωμή έως 18:15')).toBeTruthy();
    expect(within(card).getByText('41,80\u00a0€')).toBeTruthy();
    expect(within(card).getByText('7x7')).toBeTruthy();
  });
});

describe.each(CASES)('MoveSection %s, %s', (scheme, _label, slider, phone) => {
  it.each(['en', 'el'] as const)('%s: the waiting card’s deadline and amount are never cut', async (lang) => {
    await i18n.changeLanguage(lang);
    const now = new Date('2026-12-13T16:00:00Z');
    await show(<MoveSection {...props({ now, wait: formatWait() })} />, scheme, slider, phone);
    await act(async () => {});
    expectNotCut(lang === 'el' ? 'Πληρωμή έως 18:15' : 'Pay by 18:15');
    expectNotCut(lang === 'el' ? '41,80\u00a0€' : '€41.80');
    expectNotCut(lang === 'el' ? 'Αναμονή πληρωμής' : 'Awaiting payment');
  });

  it.each(['en', 'el'] as const)('%s: a move’s line is never cut', async (lang) => {
    await i18n.changeLanguage(lang);
    await show(<MoveSection {...props({ loadHistory: jest.fn(async () => ({ data: [move()] })) })} />, scheme, slider, phone);
    await act(async () => {});
    expectNotCut(
      lang === 'el'
        ? 'Κυρ 20 Δεκ, 18:00, Pitch 1 → Κυρ 20 Δεκ, 19:00, Pitch 2'
        : 'Sun 20 Dec, 18:00, Pitch 1 → Sun 20 Dec, 19:00, Pitch 2',
    );
    expectNotCut(lang === 'el' ? 'Μετακίνηση από Eleni Christou, 10:00' : 'Moved by Eleni Christou, 10:00');
  });
});

// iPhone retest, 14 December: on the booking sheet Move sits beside «Πρότεινε
// άτομο» and the moves fold under «Moves (N)».
describe('MoveSection on the booking sheet (collapsed, no button)', () => {
  const rows = [move({ id: 'm2', seq: 2 }), move({ id: 'm1', seq: 1 })];

  it('shows no Move of its own and folds the moves until tapped', async () => {
    await draw(props({ showButton: false, collapsed: true, loadHistory: jest.fn(async () => ({ data: rows })) }));
    expect(screen.queryByTestId('booking-move')).toBeNull();
    const toggle = screen.getByTestId('booking-move-history-toggle');
    expect(toggle).toHaveTextContent('Moves (2)');
    expect(toggle.props.accessibilityState).toMatchObject({ expanded: false });
    expect(screen.queryByTestId('booking-move-m1')).toBeNull();
    await fireEvent.press(toggle);
    expect(screen.getByTestId('booking-move-m2')).toBeTruthy();
    expect(screen.getByTestId('booking-move-m1')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('booking-move-history-toggle'));
    expect(screen.queryByTestId('booking-move-m1')).toBeNull();
  });

  it('no moves: no fold at all', async () => {
    await draw(props({ showButton: false, collapsed: true, loadHistory: jest.fn(async () => ({ data: [] })) }));
    expect(screen.queryByTestId('booking-move-history-toggle')).toBeNull();
  });

  it('in Greek: «Μετακινήσεις (N)»', async () => {
    await i18n.changeLanguage('el');
    try {
      await draw(props({ showButton: false, collapsed: true, loadHistory: jest.fn(async () => ({ data: rows })) }));
      expect(screen.getByTestId('booking-move-history-toggle')).toHaveTextContent('Μετακινήσεις (2)');
    } finally {
      await act(async () => {
        await i18n.changeLanguage('en');
      });
    }
  });
});
