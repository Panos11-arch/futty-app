import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { VenueCancellationView, type VenueCancellationViewProps } from '@/components/venue/venue-cancellation-view';
import { i18n } from '@/lib/i18n';
import type { VenueCancellationTerms } from '@/lib/venue-cancellation';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

// 17:42 on Tue 8 December in Cyprus: the example game is Thu 10 Dec at 18:00.
const now = new Date('2026-12-08T15:42:00Z');
const TERMS: VenueCancellationTerms = {
  fee_cents: 50,
  free_minutes: 60,
  refund_cutoff_hours: 12,
  refund_cutoff_choices: [6, 12, 24],
  no_credit_refunds: true,
};

function props(overrides: Partial<VenueCancellationViewProps> = {}): VenueCancellationViewProps {
  return { state: { data: TERMS }, onRetry: jest.fn(), onSave: jest.fn(async () => null), now, ...overrides };
}

const save = () => screen.getByTestId('venue-cancellation-save');
const isDisabled = () => save().props.accessibilityState?.disabled === true;

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('VenueCancellationView', () => {
  it('the venue’s current cutoff (12 hours, the default) is chosen; Save waits for a change', async () => {
    await render(<VenueCancellationView {...props()} />);
    expect(screen.getByText('When do refunds stop?')).toBeTruthy();
    expect(screen.getByTestId('venue-cancellation-12').props.accessibilityState?.selected).toBe(true);
    expect(screen.getByText('6 hours')).toBeTruthy();
    expect(screen.getByText('24 hours')).toBeTruthy();
    expect(screen.getByText('A change applies to bookings made after you save')).toBeTruthy();
    expect(isDisabled()).toBe(true);
  });

  it('"What players see": the three moments for the example game, with the venue’s fee', async () => {
    await render(<VenueCancellationView {...props()} />);
    const example = screen.getByTestId('venue-cancellation-example');
    expect(within(example).getByText('What players see')).toBeTruthy();
    expect(within(example).getByText('Example: paid now, kickoff Thu 10 Dec, 18:00')).toBeTruthy();
    expect(within(example).getByText('Free cancel until 18:42')).toBeTruthy();
    expect(within(example).getByText('€0.50 fee until Thu 10 Dec, 06:00')).toBeTruthy();
    expect(within(example).getByText('No refund after Thu 10 Dec, 06:00')).toBeTruthy();
    // An example: no amount back, which would need a price.
    expect(within(example).queryByText(/back to your card/)).toBeNull();
  });

  it('the example follows the choice before saving', async () => {
    await render(<VenueCancellationView {...props()} />);
    await fireEvent.press(screen.getByTestId('venue-cancellation-24'));
    expect(screen.getByText('€0.50 fee until Tomorrow, 18:00')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('venue-cancellation-6'));
    expect(screen.getByText('€0.50 fee until Thu 10 Dec, 12:00')).toBeTruthy();
  });

  it('Save sends the chosen hours, then says new bookings use them', async () => {
    const onSave = jest.fn(async () => null);
    await render(<VenueCancellationView {...props({ onSave })} />);
    await fireEvent.press(screen.getByTestId('venue-cancellation-24'));
    expect(isDisabled()).toBe(false);
    await fireEvent.press(save());
    expect(onSave).toHaveBeenCalledWith(24);
    expect(within(screen.getByTestId('venue-cancellation-saved')).getByText('Saved. New bookings use 24 hours.')).toBeTruthy();
    expect(isDisabled()).toBe(true);
  });

  it('a refusal is shown and nothing is saved', async () => {
    const onSave = jest.fn(async () => 'Only the venue’s staff can change this.');
    await render(<VenueCancellationView {...props({ onSave })} />);
    await fireEvent.press(screen.getByTestId('venue-cancellation-6'));
    await fireEvent.press(save());
    expect(within(screen.getByTestId('venue-cancellation-error')).getByText('Only the venue’s staff can change this.')).toBeTruthy();
    expect(isDisabled()).toBe(false);
  });

  it('loading fails: the message and Try again', async () => {
    const onRetry = jest.fn();
    await render(<VenueCancellationView {...props({ state: { error: 'Couldn’t load your cancellation policy.' }, onRetry })} />);
    expect(screen.getByText('Couldn’t load your cancellation policy.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
  });

  // Spec 13, "Moving bookings, refunds until kickoff and phone numbers",
  // section 2: the server's fourth choice, 0 hours, is "Until kickoff".
  describe('until kickoff (0 hours)', () => {
    const WITH_ZERO: VenueCancellationTerms = { ...TERMS, refund_cutoff_choices: [0, 6, 12, 24] };

    it('is offered from the server’s list, named, not "0 hours"', async () => {
      await render(<VenueCancellationView {...props({ state: { data: WITH_ZERO } })} />);
      const chip = screen.getByTestId('venue-cancellation-0');
      expect(within(chip).getByText('Until kickoff')).toBeTruthy();
      expect(screen.queryByText('0 hours')).toBeNull();
      expect(chip.props.accessibilityState?.selected).toBe(false);
    });

    it('not offered when the server doesn’t list it', async () => {
      await render(<VenueCancellationView {...props()} />);
      expect(screen.queryByTestId('venue-cancellation-0')).toBeNull();
      expect(screen.queryByText('Until kickoff')).toBeNull();
    });

    it('chosen: selected, and the example shows €0.50 per person until kickoff, no cutoff time', async () => {
      await render(<VenueCancellationView {...props({ state: { data: WITH_ZERO } })} />);
      await fireEvent.press(screen.getByTestId('venue-cancellation-0'));
      expect(screen.getByTestId('venue-cancellation-0').props.accessibilityState?.selected).toBe(true);
      const example = screen.getByTestId('venue-cancellation-example');
      expect(within(example).getByText('€0.50 per person until kickoff')).toBeTruthy();
      expect(within(example).queryByText(/No refund after/)).toBeNull();
    });

    it('Save sends 0, then says so in words', async () => {
      const onSave = jest.fn(async () => null);
      await render(<VenueCancellationView {...props({ state: { data: WITH_ZERO }, onSave })} />);
      await fireEvent.press(screen.getByTestId('venue-cancellation-0'));
      await fireEvent.press(save());
      expect(onSave).toHaveBeenCalledWith(0);
      expect(
        within(screen.getByTestId('venue-cancellation-saved')).getByText('Saved. New bookings refund until kickoff.'),
      ).toBeTruthy();
    });

    it('a venue already on it starts with it chosen', async () => {
      await render(<VenueCancellationView {...props({ state: { data: { ...WITH_ZERO, refund_cutoff_hours: 0 } } })} />);
      expect(screen.getByTestId('venue-cancellation-0').props.accessibilityState?.selected).toBe(true);
      expect(isDisabled()).toBe(true);
    });

    it('in Greek', async () => {
      await i18n.changeLanguage('el');
      const onSave = jest.fn(async () => null);
      await render(<VenueCancellationView {...props({ state: { data: WITH_ZERO }, onSave })} />);
      expect(within(screen.getByTestId('venue-cancellation-0')).getByText('Μέχρι την έναρξη')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('venue-cancellation-0'));
      expect(screen.getByText('Χρέωση 0,50 € ανά άτομο έως την έναρξη')).toBeTruthy();
      await fireEvent.press(save());
      expect(screen.getByText('Αποθηκεύτηκε. Νέες κρατήσεις: επιστροφές έως την έναρξη.')).toBeTruthy();
    });
  });

  it('in Greek', async () => {
    await i18n.changeLanguage('el');
    await render(<VenueCancellationView {...props()} />);
    expect(screen.getByText('Μέχρι πότε γίνονται επιστροφές χρημάτων;')).toBeTruthy();
    expect(screen.getByText('12 ώρες')).toBeTruthy();
    expect(screen.getByText('Τι βλέπουν οι παίκτες')).toBeTruthy();
    expect(screen.getByText('Χρέωση ακύρωσης 0,50 € έως Πέμ 10 Δεκ, 06:00')).toBeTruthy();
    expect(screen.getByText('Η αλλαγή ισχύει για κρατήσεις μετά την αποθήκευση.')).toBeTruthy();
  });
});
