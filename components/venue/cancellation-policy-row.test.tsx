import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { CancellationPolicyRow } from '@/components/venue/cancellation-policy-row';
import { i18n } from '@/lib/i18n';

// The dashboard's "Cancellation policy" row: the venue's own cutoff from the
// server, and "until kickoff" in words for the 0-hour choice (spec 13,
// "Moving bookings, refunds until kickoff and phone numbers", section 2).

const mockFetch = jest.fn();
jest.mock('@/lib/venue-cancellation', () => ({
  ...jest.requireActual('@/lib/venue-cancellation'),
  fetchVenueCancellationTerms: (id: string) => mockFetch(id),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return { useFocusEffect: (effect: () => void) => React.useEffect(effect, [effect]) };
});
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

function terms(hours: number) {
  return { data: { fee_cents: 50, free_minutes: 60, refund_cutoff_hours: hours, refund_cutoff_choices: [0, 6, 12, 24] } };
}

async function draw() {
  const onOpen = jest.fn();
  await render(<CancellationPolicyRow venueId="v1" onOpen={onOpen} />);
  await act(async () => {});
  return onOpen;
}

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('CancellationPolicyRow', () => {
  it('says the venue’s cutoff in hours', async () => {
    mockFetch.mockResolvedValue(terms(12));
    await draw();
    expect(screen.getByText('Refunds stop 12 hours before kickoff')).toBeTruthy();
  });

  it('0 hours: refunds until kickoff, never "0 hours"', async () => {
    mockFetch.mockResolvedValue(terms(0));
    await draw();
    expect(screen.getByText('Refunds until kickoff')).toBeTruthy();
    expect(screen.queryByText(/0 hours/)).toBeNull();
  });

  it('0 hours in Greek', async () => {
    await i18n.changeLanguage('el');
    mockFetch.mockResolvedValue(terms(0));
    await draw();
    expect(screen.getByText('Επιστροφές χρημάτων έως την έναρξη')).toBeTruthy();
  });

  it('no subtitle when loading fails; one tap opens the policy', async () => {
    mockFetch.mockResolvedValue({ error: 'x' });
    const onOpen = await draw();
    expect(screen.queryByText(/Refunds/)).toBeNull();
    await fireEvent.press(screen.getByTestId('cancellation-policy-row'));
    expect(onOpen).toHaveBeenCalled();
  });
});
