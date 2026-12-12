// Android bug hunt 12 Dec (bug 11, Panos): inside an EFEK tournament's page
// (EventTimeProvider efek), fixture rows show UK days and times with
// «ώρα Αγγλίας» / "UK time"; any other tournament stays in Cyprus time.
import { render, screen } from '@testing-library/react-native';

import { FixtureRow } from '@/components/competition/tournament/fixture-row';
import { withTheme } from '@/components/ui/test-utils';
import { EventTimeProvider } from '@/lib/calendar/event-time-context';
import { i18n } from '@/lib/i18n';
import type { TournamentFixture } from '@/lib/match/tournament-api';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const fixture: TournamentFixture = {
  fixtureId: 'f1',
  stage: 'group',
  group: 'A',
  slot: 'A-1',
  // 23:30 UTC on 6 Dec: 23:30 on 6 Dec in the UK, 01:30 on 7 Dec in Cyprus.
  kickoffAt: '2026-12-06T23:30:00Z',
  status: 'scheduled',
  homeTeamId: 'h',
  homeTeamName: 'Soton FC',
  awayTeamId: 'a',
  awayTeamName: 'Kings FC',
  homeScore: null,
  awayScore: null,
  homePens: null,
  awayPens: null,
  winnerTeamId: null,
  matchId: null,
} as TournamentFixture;

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('a fixture row in an EFEK tournament', () => {
  it('the UK day and time, labelled', async () => {
    await render(withTheme(<EventTimeProvider efek><FixtureRow fixture={fixture} /></EventTimeProvider>));
    expect(screen.getByTestId('tournament-match-f1')).toHaveTextContent(/23:30 UK time/);
    expect(screen.getByTestId('tournament-match-f1').props.accessibilityLabel).toMatch(/^06\/12\/26, 23:30 UK time, /);
  });

  it('in Greek: «ώρα Αγγλίας»', async () => {
    await i18n.changeLanguage('el');
    await render(withTheme(<EventTimeProvider efek><FixtureRow fixture={fixture} /></EventTimeProvider>));
    expect(screen.getByTestId('tournament-match-f1')).toHaveTextContent(/23:30 ώρα Αγγλίας/);
  });

  it('any other tournament: the Cyprus day and time, no label', async () => {
    await render(withTheme(<FixtureRow fixture={fixture} />));
    expect(screen.getByTestId('tournament-match-f1')).toHaveTextContent(/01:30/);
    expect(screen.getByTestId('tournament-match-f1').props.accessibilityLabel).toMatch(/^07\/12\/26, 01:30, /);
    expect(screen.getByTestId('tournament-match-f1')).not.toHaveTextContent(/UK time/);
  });
});
