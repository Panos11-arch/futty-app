import { fireEvent, render, screen } from '@testing-library/react-native';
import { Modal } from 'react-native';

import { LaRouletaView, type LaRouletaViewProps } from '@/components/booking/la-rouleta-view';
import { loadWithFile } from '@/components/ui/test-utils';
import { i18n } from '@/lib/i18n';
import type { LaRouletaOffer } from '@/lib/la-rouleta';
import { CHANGED_RULES, primeRules, SPEC_RULES } from '@/lib/rules.fixtures';

// The invite sheet is a Modal: load it with the file, not in the first test.
loadWithFile(Modal, LaRouletaView);

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

// The server's quote for a €60-an-hour 5-a-side on Saturday 19 December.
function quote(overrides: Partial<LaRouletaOffer> = {}): LaRouletaOffer {
  return {
    available: true,
    error: null,
    venue_id: 'v1',
    day: '2026-12-19',
    start_time: '18:00:00',
    end_time: '20:00:00',
    format: '5-a-side',
    pairs: [
      { pitch_ids: ['p1', 'p2'], names: ['Pitch 1', 'Pitch 2'] },
      { pitch_ids: ['p1', 'p3'], names: ['Pitch 1', 'Pitch 3'] },
    ],
    team_cents: 6000,
    total_cents: 24000,
    format_players: 5,
    player_cents: 1200,
    teams: 4,
    signups_close_at: '2026-12-18T16:00:00Z',
    signup_close_hours: 24,
    my_teams: [{ team_id: 't1', name: 'Kato Lions' }],
    ...overrides,
  };
}

function props(overrides: Partial<LaRouletaViewProps> = {}): LaRouletaViewProps {
  return {
    state: { status: 'ready', data: quote() },
    onRetry: jest.fn(),
    searchTeams: jest.fn(async () => [
      { id: 't2', name: 'Pafos Wolves', city: 'Pafos' },
      { id: 't1', name: 'Kato Lions', city: 'Nicosia' },
    ]),
    onContinue: jest.fn(async () => null),
    onGoPremium: jest.fn(),
    onBack: jest.fn(),
    ...overrides,
  };
}

afterEach(async () => {
  primeRules(null);
  await i18n.changeLanguage('en');
});

/** The price's details sit behind "How it works" (Panos, 11 December). */
async function openHowItWorks() {
  await fireEvent.press(screen.getByTestId('la-rouleta-per-player-how'));
}

describe('LaRouletaView', () => {
  it('shows the facts as pills, two pitches, the 4 teams as cards and the server\'s price in one line', async () => {
    await render(<LaRouletaView {...props()} />);
    expect(screen.getAllByTestId('la-rouleta-fact').map((pill) => pill.props.accessibilityLabel)).toEqual([
      'Sat 19 Dec',
      '18:00–20:00',
      '5 v 5',
    ]);
    expect(screen.getByText('Pitch 1 and Pitch 2')).toBeTruthy();
    expect(screen.getByText('Pitch 1 and Pitch 3')).toBeTruthy();
    expect(screen.getByTestId('la-rouleta-team-t1')).toHaveTextContent(/Kato Lions/);
    for (const slot of [2, 3, 4]) expect(screen.getByTestId(`la-rouleta-free-${slot}`)).toHaveTextContent('Free place');
    expect(screen.getByTestId('la-rouleta-per-player')).toHaveTextContent('€12.00 each');
    // The details only once "How it works" is open.
    expect(screen.queryByText('With 5 players. Your team pays €60.00.')).toBeNull();
    await openHowItWorks();
    expect(screen.getByText('With 5 players. Your team pays €60.00.')).toBeTruthy();
    expect(
      screen.getByText(
        'Your team pays €60.00 for the La Rouleta, split between its players. With fewer than 5, each pays more after the match.',
      ),
    ).toBeTruthy();
    expect(screen.getByText(/Sign-ups close 24 hours before kickoff/)).toBeTruthy();
  });

  it('Continue sends only the choices: team, pitch pair, public, invited teams', async () => {
    const p = props();
    await render(<LaRouletaView {...p} />);
    await fireEvent.press(screen.getByText('Pitch 1 and Pitch 3'));
    await fireEvent.press(screen.getByTestId('la-rouleta-public'));
    await fireEvent.press(screen.getByTestId('la-rouleta-continue'));
    expect(p.onContinue).toHaveBeenCalledWith({ teamId: 't1', pitchIds: ['p1', 'p3'], isPublic: true, inviteTeamIds: [] });
  });

  it('Invite teams: search, invite, and the team fills the second card (never the booker\'s own team)', async () => {
    const p = props();
    await render(<LaRouletaView {...p} />);
    await fireEvent.press(screen.getByTestId('la-rouleta-invite'));
    await fireEvent.changeText(screen.getAllByPlaceholderText('Search teams')[0], 'wol');
    expect(screen.getByText('Pafos Wolves')).toBeTruthy();
    expect(screen.queryByText('Nicosia')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Invite' }));
    expect(screen.getByText('Invited: Pafos Wolves')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByTestId('la-rouleta-team-t2')).toHaveTextContent(/Pafos Wolves/);
    expect(screen.queryByTestId('la-rouleta-free-2')).toBeNull();
    await fireEvent.press(screen.getByTestId('la-rouleta-continue'));
    expect(p.onContinue).toHaveBeenCalledWith(expect.objectContaining({ inviteTeamIds: ['t2'] }));
  });

  it('a Basic player: the server\'s premium_required and Go Premium; Continue is off', async () => {
    const p = props({ state: { status: 'ready', data: quote({ available: false, error: 'premium_required' }) } });
    await render(<LaRouletaView {...p} />);
    expect(screen.getByText('Every La Rouleta player needs Premium.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Go Premium'));
    expect(p.onGoPremium).toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('la-rouleta-continue'));
    expect(p.onContinue).not.toHaveBeenCalled();
  });

  // Retest 14 December, item 5: Premium can't be bought on Android yet, so
  // the Go Premium button would lead to a dead end.
  it('a Basic player on Android: «Premium is coming to Android soon» in place of Go Premium', async () => {
    const p = props({
      state: { status: 'ready', data: quote({ available: false, error: 'premium_required' }) },
      premiumOnSale: false,
    });
    await render(<LaRouletaView {...p} />);
    expect(screen.getByText('Every La Rouleta player needs Premium.')).toBeTruthy();
    expect(screen.getByTestId('la-rouleta-premium-soon').props.children).toBe('Premium is coming to Android soon');
    expect(screen.queryByText('Go Premium')).toBeNull();
    await fireEvent.press(screen.getByTestId('la-rouleta-continue'));
    expect(p.onContinue).not.toHaveBeenCalled();
    expect(p.onGoPremium).not.toHaveBeenCalled();
  });

  it('in Greek on Android: «Το Premium έρχεται σύντομα στο Android»', async () => {
    await i18n.changeLanguage('el');
    try {
      await render(
        <LaRouletaView
          {...props({ state: { status: 'ready', data: quote({ available: false, error: 'premium_required' }) }, premiumOnSale: false })}
        />,
      );
      expect(screen.getByTestId('la-rouleta-premium-soon').props.children).toBe('Το Premium έρχεται σύντομα στο Android');
      expect(screen.queryByText('Γίνε Premium')).toBeNull();
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('a refusal on Continue is shown in words', async () => {
    const p = props({ onContinue: jest.fn(async () => ({ message: 'A pitch was just taken. Pick another pair.', code: 'pitch_not_free' })) });
    await render(<LaRouletaView {...p} />);
    await fireEvent.press(screen.getByTestId('la-rouleta-continue'));
    expect(screen.getByText('A pitch was just taken. Pick another pair.')).toBeTruthy();
  });

  it('no two pitches free together, or no team to book with: Continue is off', async () => {
    const p = props({ state: { status: 'ready', data: quote({ available: false, error: 'slot_full', pairs: [], my_teams: [] }) } });
    await render(<LaRouletaView {...p} />);
    expect(screen.getAllByText('No two pitches are free together then. Pick another time.').length).toBeGreaterThan(0);
    expect(screen.getByText('Captain a Futty team to book a La Rouleta.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('la-rouleta-continue'));
    expect(p.onContinue).not.toHaveBeenCalled();
  });

  // Bug, 11 December (E2E Arena, 7x7): the only 7-a-side is a combination,
  // so the server refuses with no slot fields. The screen used to crash.
  it('a refusal with only {available: false, error}: its words and Back, no crash', async () => {
    const p = props({ state: { status: 'ready', data: { available: false, error: 'invalid_format' } } });
    await render(<LaRouletaView {...p} />);
    expect(screen.getByText('This venue has no two pitches for this format.')).toBeTruthy();
    expect(screen.queryByTestId('la-rouleta-continue')).toBeNull();
    expect(screen.queryByTestId('la-rouleta-per-player')).toBeNull();
    await fireEvent.press(screen.getByText('Back'));
    expect(p.onBack).toHaveBeenCalled();
  });

  it('a refusal the app has no words for: the generic line, still Back', async () => {
    const p = props({ state: { status: 'ready', data: { available: false, error: 'something_new' } } });
    await render(<LaRouletaView {...p} />);
    expect(screen.getByText('Something went wrong. Try again.')).toBeTruthy();
    expect(screen.getByText('Back')).toBeTruthy();
  });

  it('the refusal in Greek', async () => {
    await i18n.changeLanguage('el');
    await render(<LaRouletaView {...props({ state: { status: 'ready', data: { available: false, error: 'invalid_format' } } })} />);
    expect(screen.getByText('Εδώ δεν υπάρχουν δύο γήπεδα για αυτή τη μορφή.')).toBeTruthy();
    expect(screen.getByText('Πίσω')).toBeTruthy();
  });

  it('in Greek: 5x5, the price, the cards and the captain\'s line', async () => {
    await i18n.changeLanguage('el');
    await render(<LaRouletaView {...props()} />);
    expect(screen.getByText('5x5')).toBeTruthy();
    expect(screen.getByText('12,00 € ανά άτομο')).toBeTruthy();
    expect(screen.getAllByText('Ελεύθερη θέση')).toHaveLength(3);
    await fireEvent.press(screen.getByText('Πώς λειτουργεί'));
    expect(screen.getByText(/Η ομάδα σου πληρώνει 60,00\s€ για το La Rouleta/)).toBeTruthy();
    expect(screen.getByText('Συνέχεια')).toBeTruthy();
  });

  // LR-FIX: the hold line is app_rules.rouleta_hold_lead_days, not a fixed 7.
  it('the hold line follows the rules: 7 days, then 3 days, and no number before they load', async () => {
    primeRules(SPEC_RULES);
    await render(<LaRouletaView {...props()} />);
    await openHowItWorks();
    expect(screen.getByText('Your card is saved now, held 7 days before kickoff.')).toBeTruthy();
    await screen.unmount();
    primeRules(CHANGED_RULES);
    await render(<LaRouletaView {...props()} />);
    await openHowItWorks();
    expect(screen.getByText('Your card is saved now, held 3 days before kickoff.')).toBeTruthy();
    await screen.unmount();
    primeRules(null);
    await render(<LaRouletaView {...props()} />);
    await openHowItWorks();
    expect(screen.getByText('Your card is saved now, held before kickoff.')).toBeTruthy();
  });

  it('loading and a load error with Try again', async () => {
    const p = props({ state: { status: 'error', message: 'Something went wrong. Try again.' } });
    await render(<LaRouletaView {...p} />);
    await fireEvent.press(screen.getByText('Try again'));
    expect(p.onRetry).toHaveBeenCalled();
    await render(<LaRouletaView {...props({ state: { status: 'loading' } })} />);
    expect(screen.getByTestId('la-rouleta-loading')).toBeTruthy();
  });
});
