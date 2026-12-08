// P1b: the dashboard's "Cancellation policy" row and "Cash to hand back" list.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { CancellationPolicyRow } from '@/components/venue/cancellation-policy-row';
import { CashHandBackSection } from '@/components/venue/cash-hand-back-section';
import { i18n } from '@/lib/i18n';
import type { CashHandBack } from '@/lib/venue-cancellation';

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (fn: string, args: unknown) => mockRpc(fn, args) } }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return { router: { push: jest.fn() }, useFocusEffect: (cb: () => void) => useEffect(() => cb(), [cb]) };
});
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const now = new Date('2026-12-08T15:00:00Z');
const ROWS: CashHandBack[] = [
  {
    id: 'h1',
    booking_id: 'b1',
    share_id: 's1',
    profile_id: 'p1',
    player_name: 'Marios',
    amount_cents: 595,
    reason: 'cancelled',
    created_at: '2026-12-08T10:00:00Z',
    booking_day: '2026-12-09',
    start_time: '18:00:00',
  },
  {
    id: 'h2',
    booking_id: 'b2',
    share_id: 's2',
    profile_id: 'p2',
    player_name: 'Eleni',
    amount_cents: 100,
    reason: 'format_switch',
    created_at: '2026-12-08T11:00:00Z',
    booking_day: '2026-12-08',
    start_time: '20:00:00',
  },
];

beforeEach(() => mockRpc.mockReset());
afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('CancellationPolicyRow', () => {
  it('shows the venue’s own cutoff from the server and opens the policy screen', async () => {
    mockRpc.mockResolvedValue({ data: { fee_cents: 50, free_minutes: 60, refund_cutoff_hours: 24, refund_cutoff_choices: [6, 12, 24] }, error: null });
    const onOpen = jest.fn();
    await render(<CancellationPolicyRow venueId="v1" onOpen={onOpen} />);
    expect(screen.getByText('Cancellation policy')).toBeTruthy();
    expect(await screen.findByText('Refunds stop 24 hours before kickoff')).toBeTruthy();
    expect(mockRpc).toHaveBeenCalledWith('cancellation_terms', { p_venue_id: 'v1' });
    await fireEvent.press(screen.getByTestId('cancellation-policy-row'));
    expect(onOpen).toHaveBeenCalled();
  });

  it('in Greek', async () => {
    await i18n.changeLanguage('el');
    mockRpc.mockResolvedValue({ data: { fee_cents: 50, free_minutes: 60, refund_cutoff_hours: 12 }, error: null });
    await render(<CancellationPolicyRow venueId="v1" onOpen={jest.fn()} />);
    expect(screen.getByText('Πολιτική ακύρωσης')).toBeTruthy();
    expect(await screen.findByText('Επιστροφές χρημάτων έως 12 ώρες πριν από την έναρξη')).toBeTruthy();
  });
});

describe('CashHandBackSection', () => {
  it('nothing to hand back: nothing shows', async () => {
    mockRpc.mockResolvedValue({ data: [], error: null });
    await render(<CashHandBackSection venueId="v1" now={now} />);
    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith('venue_cash_to_hand_back', { p_venue_id: 'v1' }));
    expect(screen.queryByTestId('cash-hand-back')).toBeNull();
  });

  it('each player: name, "Hand back €X.XX in cash" and why, from the server', async () => {
    mockRpc.mockResolvedValue({ data: ROWS, error: null });
    await render(<CashHandBackSection venueId="v1" now={now} />);
    expect(await screen.findByText('Cash to hand back')).toBeTruthy();
    const first = screen.getByTestId('cash-hand-back-h1');
    expect(within(first).getByText('Marios')).toBeTruthy();
    expect(within(first).getByText('Hand back €5.95 in cash · Cancelled · Tomorrow, 18:00')).toBeTruthy();
    expect(within(screen.getByTestId('cash-hand-back-h2')).getByText('Hand back €1.00 in cash · Format switched · 20:00')).toBeTruthy();
  });

  it('"Handed back" calls mark_cash_handed_back for that row, and the list loads again', async () => {
    mockRpc.mockImplementation(async (fn: string) =>
      fn === 'mark_cash_handed_back' ? { data: true, error: null } : { data: ROWS, error: null },
    );
    await render(<CashHandBackSection venueId="v1" now={now} />);
    await screen.findByTestId('cash-hand-back-h1');
    mockRpc.mockImplementation(async (fn: string) =>
      fn === 'mark_cash_handed_back' ? { data: true, error: null } : { data: [ROWS[1]], error: null },
    );
    await fireEvent.press(screen.getByTestId('cash-hand-back-h1-done'));
    expect(mockRpc).toHaveBeenCalledWith('mark_cash_handed_back', { p_hand_back_id: 'h1' });
    await waitFor(() => expect(screen.queryByTestId('cash-hand-back-h1')).toBeNull());
    expect(screen.getByTestId('cash-hand-back-h2')).toBeTruthy();
  });

  it('a refusal shows under its row', async () => {
    mockRpc.mockImplementation(async (fn: string) =>
      fn === 'mark_cash_handed_back' ? { data: null, error: { message: 'boom' } } : { data: ROWS, error: null },
    );
    await render(<CashHandBackSection venueId="v1" now={now} />);
    await screen.findByTestId('cash-hand-back-h1');
    await fireEvent.press(screen.getByTestId('cash-hand-back-h1-done'));
    expect(await screen.findByText('Couldn’t mark it. Try again.')).toBeTruthy();
  });

  it('in Greek', async () => {
    await i18n.changeLanguage('el');
    mockRpc.mockResolvedValue({ data: [ROWS[0]], error: null });
    await render(<CashHandBackSection venueId="v1" now={now} />);
    expect(await screen.findByText('Μετρητά για επιστροφή')).toBeTruthy();
    expect(screen.getByText('Επέστρεψε 5,95 € σε μετρητά · Ακύρωση · Αύριο, 18:00')).toBeTruthy();
    expect(screen.getByText('Επιστράφηκε')).toBeTruthy();
  });
});
