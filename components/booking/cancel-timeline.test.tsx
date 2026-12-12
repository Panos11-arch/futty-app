import { render, screen, within } from '@testing-library/react-native';

import { CancelTimeline } from '@/components/booking/cancel-timeline';
import { cancelTimeline, type MomentsData } from '@/lib/cancel-moments';
import { i18n } from '@/lib/i18n';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

// Worked example 1: €6.45 by card, 12-hour cutoff, game tomorrow at 18:00.
const KICKOFF = '2026-12-09T16:00:00Z';
const MOMENTS: MomentsData = {
  free_until: '2026-12-08T16:42:00Z',
  fee_until: '2026-12-09T04:00:00Z',
  fee_cents: 50,
  card_back_cents: 595,
  credit_back_cents: 0,
};

afterEach(async () => {
  await i18n.changeLanguage('en');
});

function show(now: string, momentsOverride: Partial<MomentsData> = {}) {
  const rows = cancelTimeline({ ...MOMENTS, ...momentsOverride }, KICKOFF, new Date(now));
  return render(<CancelTimeline title="Cancelling" rows={rows} />);
}

describe('CancelTimeline', () => {
  it('free hour now: "Now" and the time left on the free line', async () => {
    await show('2026-12-08T15:42:00Z');
    expect(screen.getByText('Cancelling')).toBeTruthy();
    const free = screen.getByTestId('cancel-timeline-free');
    expect(within(free).getByText('Free cancel until 18:42')).toBeTruthy();
    expect(within(free).getByText('Now')).toBeTruthy();
    expect(within(free).getByText('1 hour left')).toBeTruthy();
    const fee = screen.getByTestId('cancel-timeline-fee');
    expect(within(fee).getByText('€0.50 fee until Tomorrow, 06:00')).toBeTruthy();
    expect(within(fee).getByText('€5.95 back to your card')).toBeTruthy();
    expect(within(fee).queryByText('Now')).toBeNull();
    expect(screen.getByText('No refund after Tomorrow, 06:00')).toBeTruthy();
    expect(screen.getByText('Kickoff Tomorrow, 18:00')).toBeTruthy();
    expect(screen.getAllByTestId('cancel-timeline-now')).toHaveLength(1);
  });

  it('window 2: "Now" on the fee line', async () => {
    await show('2026-12-08T20:00:00Z');
    expect(screen.queryByTestId('cancel-timeline-free')).toBeNull();
    expect(within(screen.getByTestId('cancel-timeline-fee')).getByText('Now')).toBeTruthy();
    expect(screen.getByText('8 hours left')).toBeTruthy();
  });

  it('no refund: "Now" on the no-refund line', async () => {
    await show('2026-12-09T05:00:00Z');
    expect(screen.queryByTestId('cancel-timeline-fee')).toBeNull();
    expect(within(screen.getByTestId('cancel-timeline-none')).getByText('Now')).toBeTruthy();
    expect(screen.getByText('No refund after 06:00')).toBeTruthy();
  });

  it('no free hour: only the lines that apply', async () => {
    await show('2026-12-08T20:00:00Z', { free_until: null });
    expect(screen.queryByTestId('cancel-timeline-free')).toBeNull();
    expect(screen.getByTestId('cancel-timeline-fee')).toBeTruthy();
  });

  it('in Greek', async () => {
    await i18n.changeLanguage('el');
    await show('2026-12-08T15:42:00Z');
    expect(screen.getByText('Δωρεάν ακύρωση έως 18:42')).toBeTruthy();
    expect(screen.getByText('Τώρα')).toBeTruthy();
    expect(screen.getByText('Επιστροφή 5,95 € στην κάρτα σου')).toBeTruthy();
  });
});
