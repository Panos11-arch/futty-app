// E1 decision 11: the EFEK card (night hero) and Teams signed up, in
// English and Greek, light and dark, at 100% and 200%: one fact per pill,
// Sign up while open, Open your team once in one, captains named as the
// server names them (nobody: no line), "[n] of 18" or Team completed, and no
// team or captain name ever cut.
import { fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { EfekCard } from '@/components/match/efek-card';
import { EfekTeams } from '@/components/match/efek-teams';
import { i18n } from '@/lib/i18n';
import type { EfekTeamRow, EfekTournament } from '@/lib/match/efek-api';
import { signUpLabel } from '@/lib/match/tournament-api';

import { CASES, expectNotCut, show } from '../../tests/r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../../tests/r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const LONG = 'Imperial College London Hellenic Society Football Club';
const team = (over: Partial<EfekTeamRow> = {}): EfekTeamRow => ({
  id: 'team-1',
  name: 'Soton FC',
  kitColour: 'kitRed',
  captainName: 'Panos Andreou',
  accepted: 7,
  waiting: 5,
  minPlayers: 11,
  maxPlayers: 18,
  complete: false,
  ...over,
});
const tournament = (over: Partial<EfekTournament> = {}): EfekTournament => ({
  id: 't1',
  name: 'EFEK tournament',
  status: 'registration',
  comingSoon: true,
  signUpOpen: true,
  minPlayers: 11,
  maxPlayers: 18,
  myTeamId: null,
  teams: [],
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  void i18n.changeLanguage('en');
});

describe('the EFEK card', () => {
  it.each(CASES)('%s, %s: the name, one fact per pill, Sign up your team', async (scheme, _label, slider, phone) => {
    await show(<EfekCard tournament={tournament()} signUp="open" />, scheme, slider, phone);
    expect(screen.getByText('EFEK tournament')).toBeTruthy();
    for (const fact of ['Tournament', 'Sign-up open', '11 to 18 players', 'One team per name']) expect(screen.getByLabelText(fact)).toBeTruthy();
    expect(screen.queryByText(/·/)).toBeNull();
    expectNotCut('EFEK tournament');
    await fireEvent.press(screen.getByTestId('efek-card-sign-up'));
    expect(router.push).toHaveBeenCalledWith('/leagues/efek/sign-up');
  });

  it('the numbers are the server’s', async () => {
    await show(<EfekCard tournament={tournament({ minPlayers: 7, maxPlayers: 9 })} />, 'light', 1, 1);
    expect(screen.getByText('7 to 9 players')).toBeTruthy();
  });

  // Android bug hunt 12 Dec (bug 10): Home said «Εγγραφές ανοιχτές» and this
  // card «Έρχεται σύντομα» (no dates yet) for the same tournament. The card
  // now shows the server's sign-up status, the same field as Home, and calls
  // it a tournament like Home does.
  it('the status is the server’s sign-up status, as on Home, never "Coming soon" for missing dates', async () => {
    await show(<EfekCard tournament={tournament({ comingSoon: true })} signUp="open" />, 'light', 1, 1);
    expect(screen.getByLabelText('Sign-up open')).toBeTruthy();
    expect(screen.queryByText('Coming soon')).toBeNull();
    await show(<EfekCard tournament={tournament({ signUpOpen: false })} signUp="not_open" />, 'light', 1, 1);
    expect(screen.getByLabelText(signUpLabel('not_open'))).toBeTruthy();
  });

  it('no status known yet: no status pill (never a guess)', async () => {
    await show(<EfekCard tournament={tournament()} />, 'light', 1, 1);
    expect(screen.queryByText('Coming soon')).toBeNull();
    expect(screen.queryByText('Sign-up open')).toBeNull();
    expect(screen.getByLabelText('Tournament')).toBeTruthy();
  });

  it('sign-up not open: no button', async () => {
    await show(<EfekCard tournament={tournament({ signUpOpen: false })} />, 'light', 1, 1);
    expect(screen.queryByTestId('efek-card-sign-up')).toBeNull();
    expect(screen.queryByTestId('efek-card-open-team')).toBeNull();
  });

  it('in a team: Open your team, with its id', async () => {
    await show(<EfekCard tournament={tournament({ myTeamId: 'team-9' })} />, 'light', 1, 1);
    expect(screen.queryByTestId('efek-card-sign-up')).toBeNull();
    await fireEvent.press(screen.getByTestId('efek-card-open-team'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/leagues/efek/[teamId]', params: { teamId: 'team-9' } });
  });

  it('in Greek', async () => {
    await i18n.changeLanguage('el');
    await show(<EfekCard tournament={tournament()} signUp="open" />, 'dark', 2, 1);
    for (const word of ['Τουρνουά', 'Εγγραφές ανοιχτές', '11 έως 18 παίκτες', 'Μία ομάδα ανά όνομα', 'Δήλωσε την ομάδα σου']) {
      expect(screen.getByText(word)).toBeTruthy();
    }
  });
});

describe('Teams signed up', () => {
  it.each(CASES)('%s, %s: badge, name, captain, count or Team completed; nothing cut', async (scheme, _label, slider, phone) => {
    await show(
      <EfekTeams
        teams={[team(), team({ id: 'team-2', name: LONG, captainName: 'Marios Konstantinou', accepted: 18, waiting: 0, complete: true })]}
        myTeamId={null}
      />,
      scheme,
      slider,
      phone,
    );
    expect(screen.getByText('Teams signed up')).toBeTruthy();
    expect(screen.getByText('Captain: Panos Andreou')).toBeTruthy();
    expect(screen.getByText('7 of 18')).toBeTruthy();
    expect(screen.getByText('Team completed')).toBeTruthy();
    expect(screen.getAllByTestId('team-badge')).toHaveLength(2);
    expectNotCut(LONG);
    expectNotCut('Soton FC');
    expectNotCut('Captain: Marios Konstantinou');
  });

  it('a captain nobody may see is not named', async () => {
    await show(<EfekTeams teams={[team({ captainName: null })]} myTeamId={null} />, 'light', 1, 1);
    expect(screen.queryByText(/Captain/)).toBeNull();
  });

  it('empty', async () => {
    await show(<EfekTeams teams={[]} myTeamId={null} />, 'light', 1, 1);
    expect(screen.getByText('No teams yet.')).toBeTruthy();
  });

  it('only my own team opens', async () => {
    await show(<EfekTeams teams={[team(), team({ id: 'team-2', name: 'KCL Nikes' })]} myTeamId="team-1" />, 'light', 1, 1);
    expect(screen.queryByTestId('efek-team-team-2-open')).toBeNull();
    expect(screen.getByLabelText('Open Soton FC')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('efek-team-team-1-open'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/leagues/efek/[teamId]', params: { teamId: 'team-1' } });
  });

  it('in Greek', async () => {
    await i18n.changeLanguage('el');
    await show(<EfekTeams teams={[team(), team({ id: 'b', captainName: 'Eleni D.', complete: true, accepted: 18 })]} myTeamId={null} />, 'light', 2, 1);
    expect(screen.getByText('Ομάδες που δηλώθηκαν')).toBeTruthy();
    expect(screen.getByText('Αρχηγός: Panos Andreou')).toBeTruthy();
    expect(screen.getByText('7 από 18')).toBeTruthy();
    expect(screen.getByText('Η ομάδα συμπληρώθηκε')).toBeTruthy();
  });
});
