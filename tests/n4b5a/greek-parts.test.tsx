// N4b-5a: the match page's parts, the score cards and the fixture forms on a
// Greek phone, light and dark, at 100% and 200% (slider and phone). Every
// word this step moved is Greek, the selected nominee is filled and
// announced, and no name or score is cut. English is pinned word for word by
// each component's own test (components/match/*.test.tsx).
import { act, fireEvent, screen } from '@testing-library/react-native';

import { BookingResultForm } from '@/components/booking-result-form';
import { FixtureConfirmedCard } from '@/components/fixture-confirmed-card';
import { FixtureScoreForm } from '@/components/fixture-score-form';
import { CheckScoreCard } from '@/components/match/check-score-card';
import { FixtureGroupCard } from '@/components/match/fixture-group-card';
import { LogScoreCard } from '@/components/match/log-score-card';
import { MatchCompetitive } from '@/components/match/match-competitive';
import { MatchLineup } from '@/components/match/match-lineup';
import { MatchMotm } from '@/components/match/match-motm';
import { MatchRatingsList } from '@/components/match/match-ratings';
import { MatchRow } from '@/components/match/match-row';
import { MatchScorers } from '@/components/match/match-scorers';
import { StarCircles } from '@/components/match/star-circles';
import { VoteMotmCard } from '@/components/match/vote-motm-card';
import { flatStyle } from '@/components/ui/test-utils';
import { controlSize, space, type as typeScale } from '@/constants/futty-theme';
import { i18n } from '@/lib/i18n';
import type { Fixture } from '@/lib/fixtures';
import type { FixtureGroup } from '@/lib/match/day-fixtures';
import {
  mockDraw,
  mockForfeitNoShow,
  mockMatchPage,
  mockPagePlayer,
  mockResultMatch,
  mockRoster,
  mockVoid,
  PAGE_CLOSED,
  PAGE_OPEN,
  RESULT_BEFORE_KICKOFF,
} from '@/lib/match/mock';

import { textWidth } from '../font-metrics';
import { CASES, expectNotCut, palette, show } from '../r4c/scale';
import { expectGreek, words } from './words';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) } }));
jest.mock('@/lib/match/page-api', () => ({ castMotmVote: jest.fn(), setMatchLineup: jest.fn() }));
jest.mock('@/lib/match/levels-api', () => ({ setMatchCompetitive: jest.fn() }));
jest.mock('@/lib/match/score-check-api', () => ({ respondToMatchScore: jest.fn() }));
jest.mock('@/lib/fixtures', () => ({ ...jest.requireActual('@/lib/fixtures'), submitFixtureScore: jest.fn() }));
jest.mock('@/lib/booking-actions', () => ({ logBookingResult: jest.fn(), cancelBooking: jest.fn() }));

const LONG_A = 'Kato Polemidia United Football Club';
const LONG_B = 'Agios Athanasios Athletic';

beforeEach(async () => {
  mockPush.mockReset();
  await i18n.changeLanguage('el');
});
afterAll(async () => {
  await i18n.changeLanguage('en');
});

const motm = (over: Partial<Parameters<typeof MatchMotm>[0]> = {}) => (
  <MatchMotm
    page={mockMatchPage()}
    roster={{ status: 'ready', roster: mockRoster() }}
    onRetryRoster={jest.fn()}
    viewerId="me"
    onVoted={jest.fn()}
    now={PAGE_OPEN}
    {...over}
  />
);

const lineup = (page = mockMatchPage({ status: 'scheduled' })) => (
  <MatchLineup
    page={page}
    roster={{ status: 'ready', roster: mockRoster() }}
    onRetryRoster={jest.fn()}
    writable={['a', 'b']}
    presets={{ status: 'ready', formations: ['1-2-1', '2-2'] }}
    onRetryPresets={jest.fn()}
    onSaved={jest.fn()}
    now={RESULT_BEFORE_KICKOFF}
  />
);

const group: FixtureGroup = {
  key: 'g1',
  scope: 'city',
  format: '5-a-side',
  name: 'Limassol Winter League',
  area: 'Limassol',
  pinned: false,
  mine: false,
  fixtures: [
    {
      id: 'fx1',
      league_id: 'L1',
      scheduled_day: '2026-11-20',
      scheduled_time: '19:00:00',
      status: 'agreed',
      home_score: null,
      away_score: null,
      forfeit_result: null,
      home_team: { id: 'ta', name: LONG_A },
      away_team: null,
      league: null,
    },
  ],
};

const fixture: Fixture = {
  id: 'f1',
  league_id: 'L1',
  division_name: null,
  home_team_id: 'ta',
  away_team_id: 'tb',
  venue_id: null,
  scheduled_day: null,
  scheduled_time: null,
  status: 'agreed',
  score_attempts: 0,
  score_locked: false,
  created_at: '2026-11-01T10:00:00Z',
  home_score: null,
  away_score: null,
  home_team: { id: 'ta', name: LONG_A },
  away_team: null,
  venue: null,
};

describe.each(CASES)('match parts in Greek, %s, %s', (scheme, _label, slider, phone) => {
  it('Man of the match: the vote, the picked nominee filled and announced, and the button', async () => {
    await show(motm(), scheme, slider, phone);
    expectGreek(['Μία ψήφος, έως', 'Κάνε επιλογή']);
    await fireEvent.press(screen.getByTestId('nominee-p-booker'));
    expectGreek(['Επιλέχθηκε', 'Ψήφισε: Andreas Booker', 'Andreas Booker, επιλέχθηκε']);
    expect(screen.getByTestId('nominee-p-booker').props.accessibilityState).toMatchObject({ selected: true });
    expect(flatStyle(screen.getByTestId('nominee-p-booker')).backgroundColor).toBe(palette(scheme).selectedFill);
    expectNotCut('Andreas Booker');
  });

  it('Man of the match: voted, open to others, closed with a shared result, and no votes', async () => {
    await show(motm({ page: mockMatchPage({ myVote: 'p-booker' }) }), scheme, slider, phone);
    expectGreek(['Ψήφισες: Andreas Booker', 'Το αστέρι του αγώνα φαίνεται όταν κλείσει η ψηφοφορία']);
    await show(motm({ viewerId: 'stranger' }), scheme, slider, phone);
    expectGreek(['Οι παίκτες που έπαιξαν ψηφίζουν έως']);
    const tied = [
      { ...mockPagePlayer('p-booker'), votes: 2 },
      { ...mockPagePlayer('p-nikos'), votes: 2 },
    ];
    await show(motm({ page: mockMatchPage({ motm: tied }), now: PAGE_CLOSED }), scheme, slider, phone);
    expectGreek(['Μοιράζεται ανάμεσα σε 2 άτομα', '2 ψήφοι', 'Andreas Booker, 2 ψήφοι']);
    await show(motm({ now: PAGE_CLOSED }), scheme, slider, phone);
    expectGreek(['Δεν δόθηκαν ψήφοι.']);
    await show(motm({ roster: { status: 'error', message: 'x' } }), scheme, slider, phone);
    expectGreek(['Δεν ήταν δυνατή η φόρτωση των παικτών.']);
  });

  it('Lineups: empty, the editor and its two pills', async () => {
    await show(lineup(), scheme, slider, phone);
    expectGreek(['Δεν έχει οριστεί σύνθεση ακόμα.', 'Όρισε σύνθεση', 'Οι συνθέσεις κλειδώνουν στην έναρξη.', 'Σύνθεση ποιας ομάδας']);
    await fireEvent.press(screen.getByTestId('edit-lineup'));
    expectGreek(['Πάτησε ένα όνομα και μετά μια θέση.', 'Αποθήκευσε σύνθεση', 'Άκυρο']);
    await fireEvent.press(screen.getByTestId('squad-p-booker'));
    expectGreek(['Τώρα πάτησε μια θέση για Andreas Booker.']);
    await show(
      lineup(mockMatchPage({ status: 'scheduled', lineups: [{ side: 'a', formation: '2-2', positions: [{ ...mockPagePlayer('p-booker'), key: 'gk' }] }] })),
      scheme,
      slider,
      phone,
    );
    expectGreek(['Σύστημα 2-2', 'Άλλαξε σύνθεση']);
  });

  it('Game type, scorers and ratings', async () => {
    await show(
      <MatchCompetitive match={mockResultMatch({ status: 'scheduled' })} captainSide="a" onChanged={jest.fn()} now={RESULT_BEFORE_KICKOFF} />,
      scheme,
      slider,
      phone,
    );
    expectGreek(['Ανταγωνιστικό', 'Φιλικό', 'Μετράει στα επίπεδα των παικτών.', 'Ανταγωνιστικό ή Φιλικό']);
    await show(<MatchScorers page={mockMatchPage()} />, scheme, slider, phone);
    expectGreek(['Δεν υπάρχουν σκόρερ ακόμα']);
    const goals = [{ side: 'a' as const, scorer: mockPagePlayer('p-me'), assist: mockPagePlayer('p-booker') }];
    const assists = [{ ...mockPagePlayer('p-booker'), side: 'a' as const, assists: 1 }];
    await show(<MatchScorers page={mockMatchPage({ goals, assists })} />, scheme, slider, phone);
    expectGreek(['Ασίστ']);
    await show(<MatchRatingsList page={{ ratings: [], sides: mockMatchPage().sides }} />, scheme, slider, phone);
    expectGreek(['Δεν υπάρχουν βαθμολογίες']);
    await show(
      <MatchRatingsList page={{ ratings: [{ ...mockPagePlayer('p-me'), side: 'a', rating: 8.2 }], sides: mockMatchPage().sides }} />,
      scheme,
      slider,
      phone,
    );
    expectGreek(['Me Player, Σαλιάρες, βαθμολογία 8,2']);
  });

  it('a match row: cancelled, a draw, a forfeit, each spoken in Greek', async () => {
    await show(<MatchRow item={mockVoid} />, scheme, slider, phone);
    expectGreek(['Ακυρώθηκε', 'Bibs - Non-bibs']);
    await show(<MatchRow item={mockDraw} />, scheme, slider, phone);
    expectGreek(['Ισοπαλία']);
    await show(<MatchRow item={mockForfeitNoShow} />, scheme, slider, phone);
    // The result circle's own words are components/match/result-circle's
    // and form-chips' (not this step's files): they stay English for now.
    expectGreek(['Άνευ αγώνα', 'δεν εμφανίστηκε'], ['L (forfeit)', 'lost by forfeit']);
  });

  it('Home’s cards: check the score, vote, log the score; names never cut', async () => {
    const score = {
      matchId: 'm1',
      kickoffAt: '2026-11-25T18:00:00.000Z',
      labelA: LONG_A,
      labelB: LONG_B,
      sideAScore: 2,
      sideBScore: 1,
      checkUntil: '2026-11-26T20:00:00.000Z',
    };
    await show(<CheckScoreCard score={score} onAnswered={jest.fn()} now={Date.parse('2026-11-26T15:00:00.000Z')} />, scheme, slider, phone);
    expectGreek(['Έλεγξε το σκορ', 'Αποδοχή', 'Απόρριψη', 'Απομένουν 5 ώρες. Αν δεν απαντήσεις, μετράει ως αποδοχή.']);
    await show(<VoteMotmCard matchId="m1" line="Bibs - Non-bibs · Σαβ 14 Νοε · 19:00" testID="vote" />, scheme, slider, phone);
    expectGreek(['Ψήφισε το αστέρι του αγώνα', 'Ψήφισε']);
    await show(
      <LogScoreCard match={{ matchId: 'm1', state: 'mismatch', labelA: LONG_A, labelB: LONG_B, kickoffAt: '2026-11-25T18:00:00.000Z' } as never} />,
      scheme,
      slider,
      phone,
    );
    expectGreek(['Τα σκορ διαφέρουν', 'Καταχώρισε', `${LONG_A} - ${LONG_B}`]);
  });

  it('Home’s Log and Vote cards: the teams line wraps, never cut; from 120% the pill goes under the text', async () => {
    const large = slider * phone >= 1.2;
    const fallback = { matchId: 'm2', state: 'log', labelA: 'Σαλιάρες', labelB: 'Χωρίς σαλιάρες', kickoffAt: '2026-11-25T18:00:00.000Z' };
    await show(<LogScoreCard match={fallback as never} />, scheme, slider, phone);
    const teams = screen.getByTestId('log-score-card-teams-m2');
    expect(teams.props.numberOfLines ?? 0).toBe(0);
    expect(teams.props.ellipsizeMode).toBeUndefined();
    // The last two words stay together: «Χωρίς σαλιάρες» never leaves one word alone.
    expect(teams.props.children).toBe('Σαλιάρες - Χωρίς\u00a0σαλιάρες');
    expect(flatStyle(screen.getByTestId('log-score-card-row-m2')).flexDirection).toBe(large ? 'column' : 'row');
    await show(<VoteMotmCard matchId="m2" line="Σαλιάρες - Χωρίς σαλιάρες · Σαβ 14 Νοε · 19:00" testID="vote" />, scheme, slider, phone);
    expect(screen.getByTestId('vote-line').props.numberOfLines ?? 0).toBe(0);
    expect(flatStyle(screen.getByTestId('vote-row')).flexDirection).toBe(large ? 'column' : 'row');
  });

  it('the stars: a radio group whose circles say how many stars', async () => {
    await show(<StarCircles value={2} onChange={jest.fn()} testID="st" />, scheme, slider, phone);
    expect(screen.getByLabelText('Αστέρια')).toBeTruthy();
    expect(screen.getByLabelText('1 αστέρι')).toBeTruthy();
    expect(screen.getByLabelText('2 αστέρια').props.accessibilityState).toMatchObject({ selected: true });
  });

  it('a competition’s fixtures: a team to be decided, pin and open', async () => {
    await show(
      <FixtureGroupCard group={group} myTeamIds={new Set()} onTogglePin={jest.fn()} onOpenFixture={jest.fn()} onOpenTeam={jest.fn()} />,
      scheme,
      slider,
      phone,
    );
    expectGreek(['Θα οριστεί', 'Καρφίτσωσε: Limassol Winter League', `Άνοιξε: ${LONG_A}`]);
    expect(words().some((w) => w.includes(`${LONG_A} - Θα οριστεί`))).toBe(true);
  });

  it('the fixture and booking score forms, and Match found’s card', async () => {
    await show(<FixtureScoreForm fixture={fixture} onSubmitted={jest.fn()} />, scheme, slider, phone);
    expectGreek([`${LONG_A} - Ομάδα`, `${LONG_A}: σκορ`, 'Καταχώρισε σκορ']);
    const booking = { id: 'b1', venue_id: 'v1', booking_day: '2026-11-10', start_time: '19:00:00', end_time: '20:00:00', pitches: 1, capacity: 10, format: '5-a-side' };
    await show(<BookingResultForm booking={booking as never} venueName="Arena" onSubmitted={jest.fn()} />, scheme, slider, phone);
    expectGreek(['Τα γκολ σου', 'Τα γκολ τους', 'Καταχώρισε αποτέλεσμα', 'Ακύρωσε την κράτηση']);
    await show(<FixtureConfirmedCard teamAName={LONG_A} teamBName={LONG_B} />, scheme, slider, phone);
    expect(screen.getByLabelText('εναντίον')).toBeTruthy();
    await show(<FixtureConfirmedCard teamAName={null} teamBName={null} bookingFormat="5-a-side" />, scheme, slider, phone);
    expectGreek(['Το γήπεδο κλείστηκε']);
  });
});

describe('Home’s Log card at 100%: «Καταχώρισε» fits beside the wrapped teams line', () => {
  it('the text column still holds «Χωρίς σαλιάρες» on one line next to the pill', () => {
    const callout = typeScale.callout as { fontFamily: string; fontSize: number };
    // A 375 pt phone: Home's gutters, the card's padding, the circle, two gaps, the sm pill.
    const pill = textWidth('Καταχώρισε', callout.fontFamily, callout.fontSize) + 2 * space.md;
    const column = 375 - 2 * space.lg - 2 * space.lg - controlSize.circle.md - 2 * space.md - pill;
    expect(textWidth('Χωρίς\u00a0σαλιάρες', callout.fontFamily, callout.fontSize)).toBeLessThanOrEqual(column);
  });
});

describe('the parts follow a language change without reloading', () => {
  it('Man of the match switches back to English in place', async () => {
    await show(motm(), 'light', 1, 1);
    expect(screen.getByText('Κάνε επιλογή')).toBeTruthy();
    await act(async () => {
      await i18n.changeLanguage('en');
    });
    expect(screen.getByText('Pick a player')).toBeTruthy();
    expect(screen.getByText(/^One vote, until /)).toBeTruthy();
  });
});
