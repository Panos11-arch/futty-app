// N4b-5a: logging the score after the game on a Greek phone (S13B: Score →
// Goals → Assists → Review, the shootout, the two captains' screens), light
// and dark, at 100% and 200%. English is pinned by
// components/match/log-score/*.test.tsx.
import { fireEvent, screen } from '@testing-library/react-native';

import { LogScoreFlow } from '@/components/match/log-score/log-score-flow';
import { PitchStep } from '@/components/match/log-score/pitch-step';
import { ProgressHeader } from '@/components/match/log-score/progress-header';
import { ReviewStep } from '@/components/match/log-score/review-step';
import { ScoreMismatch, ScoreWaiting } from '@/components/match/log-score/score-status';
import { ScoreStep } from '@/components/match/log-score/score-step';
import { ShootoutStep } from '@/components/match/log-score/shootout-step';
import { i18n } from '@/lib/i18n';
import { changeAssists, changeGoals, changeOwnGoals, draftFrom, setScore } from '@/lib/match/log-score';
import { mockMatchLog, mockNamedLog } from '@/lib/match/log-score-mock';

import { CASES, expectNotCut, show } from '../r4c/scale';
import { expectGreek } from './words';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/match/log-score-api', () => ({ logMatchResult: jest.fn(), setMatchStats: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
jest.mock('@/lib/match/match-stage', () => ({ getMatchKnockout: () => Promise.resolve({ knockout: false, error: null }) }));
jest.mock('@/lib/messages', () => ({
  ...jest.requireActual('@/lib/messages'),
  fetchMatchCaptainContact: () =>
    Promise.resolve({ my_team_id: 't1', team_id: 't2', team_name: 'Paphos 5', captain_id: 'p2', captain_name: 'Marios' }),
  openMatchCaptainConversation: jest.fn(),
}));

const LONG = 'Kato Polemidia United Football Club';

beforeEach(async () => {
  await i18n.changeLanguage('el');
});
afterAll(async () => {
  await i18n.changeLanguage('en');
});

const flow = (log = mockMatchLog()) => (
  <LogScoreFlow log={log} onLogged={jest.fn()} onExit={jest.fn()} onOpenMatch={jest.fn()} onStale={jest.fn()} />
);

describe.each(CASES)('logging the score in Greek, %s, %s', (scheme, _label, slider, phone) => {
  it('the progress pills, the Score step and its buttons', async () => {
    await show(flow(), scheme, slider, phone);
    expectGreek(['Σκορ', 'Γκολ', 'Ασίστ', 'Έλεγχος', 'Πίσω', 'Συνέχεια', 'Σαλιάρες: ένα γκολ περισσότερο', 'Σαλιάρες 0']);
  });

  it('Goals: counters, the other side locked, own goals and Didn’t play', async () => {
    const log = mockNamedLog({ sides: [{ side: 'a', label: LONG, teamId: 't1' }, { side: 'b', label: 'Paphos 5', teamId: 't2' }] });
    let draft = setScore(setScore(draftFrom(log), 'a', 3), 'b', 1);
    draft = changeOwnGoals(draft, 'a', 1);
    await show(<PitchStep log={log} draft={draft} mode="goals" onChange={jest.fn()} />, scheme, slider, phone);
    expectGreek([
      `${LONG} 1 από 3`,
      'Paphos 5: κλειδωμένο',
      'Paphos 5 · 1 γκολ',
      'Καταχώριση από τον/την αρχηγό τους',
      'Αυτογκόλ 1',
      `${LONG}: ένα αυτογκόλ λιγότερο`,
      'Δεν έπαιξε',
      'Kostas: ένα γκολ περισσότερο',
    ]);
    expectNotCut(`${LONG} 1 από 3`);
  });

  it('Assists, then Review with the final score and WIN', async () => {
    const log = mockMatchLog();
    let draft = setScore(setScore(draftFrom(log), 'a', 2), 'b', 1);
    draft = changeGoals(changeGoals(draft, 'a', 'a1', 1), 'a', 'a2', 1);
    draft = changeGoals(draft, 'b', 'b1', 1);
    draft = changeAssists(draft, 'a', 'a2', 1);
    await show(<PitchStep log={log} draft={draft} mode="assists" onChange={jest.fn()} />, scheme, slider, phone);
    expectGreek(['Ασίστ', 'Σαλιάρες 1 από έως 2 · προαιρετικό', 'Γκολ: ']);
    await show(<ReviewStep log={log} draft={draft} />, scheme, slider, phone);
    expectGreek(['Έλεγχος', 'Τελικό σκορ', 'ΝΙΚΗ', '2 από 2', '1 από 2 γκολ με ασίστ']);
    await show(<ReviewStep log={mockNamedLog()} draft={setScore(draftFrom(mockNamedLog()), 'b', 4)} />, scheme, slider, phone);
    expectGreek(['4 γκολ', 'Καταχώριση από τον/την αρχηγό τους']);
  });

  it('the shootout and the Score step on their own', async () => {
    await show(<ShootoutStep log={mockMatchLog()} pens={{ a: 4, b: 3 }} onChange={jest.fn()} />, scheme, slider, phone);
    expectGreek(['Πέναλτι', 'Σαλιάρες: 4 πέναλτι', 'Χωρίς σαλιάρες: ένα πέναλτι λιγότερο']);
    await show(<ScoreStep log={mockMatchLog()} draft={draftFrom(mockMatchLog())} onChange={jest.fn()} />, scheme, slider, phone);
    expectGreek(['Σκορ', 'Χωρίς σαλιάρες: ένα γκολ λιγότερο']);
    await show(<ProgressHeader step="shootout" />, scheme, slider, phone);
    expect(screen.getByLabelText('Πέναλτι')).toBeTruthy();
  });

  it('two captains: scores differ, and waiting for the other', async () => {
    const log = mockNamedLog({ myEntry: { a: 2, b: 1 }, theirEntry: { a: 1, b: 1 }, tries: 2 });
    await show(<ScoreMismatch log={log} onChange={jest.fn()} />, scheme, slider, phone);
    expectGreek([
      'Τα σκορ διαφέρουν',
      'Το σκορ σου',
      'Ο/η αρχηγός τους',
      'Τα σκορ δεν ταιριάζουν. Μίλησε με τον/την αρχηγό τους.',
      'Απομένει 1 προσπάθεια',
      'Άλλαξε σκορ',
    ]);
    await screen.findByText('Μήνυμα: Marios');
    await show(<ScoreWaiting log={mockMatchLog({ myEntry: { a: 2, b: 1 } })} onChange={jest.fn()} onOpenMatch={jest.fn()} />, scheme, slider, phone);
    expectGreek(['Το σκορ καταχωρίστηκε', 'Ο/η αρχηγός τους δεν έχει καταχωρίσει ακόμα το σκορ.', 'Άνοιξε τον αγώνα', 'Άλλαξε σκορ']);
  });
});

describe('the last step’s button', () => {
  it('reads «Επιβεβαίωση» on Review', async () => {
    await show(flow(), 'light', 1, 1);
    // 0 : 0 needs no goals or assists: Continue walks on to Review.
    for (let i = 0; i < 4 && !screen.queryByText('Επιβεβαίωση'); i++) {
      expect(screen.getByText('Συνέχεια')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('post-match-next'));
    }
    expect(screen.getByTestId('post-match-step-review')).toBeTruthy();
    expect(screen.getByText('Επιβεβαίωση')).toBeTruthy();
  });
});
