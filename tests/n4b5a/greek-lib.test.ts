// N4b-5a: the match words lib/ builds, on a Greek phone, and each one read
// when shown, so a language change shows without reloading. English is
// pinned word for word by each file's own test (lib/match/*.test.ts).
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-file-system', () => ({ File: jest.fn(), Paths: { cache: 'cache' } }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(() => Promise.resolve(false)), shareAsync: jest.fn() }));
jest.mock('react-native-view-shot', () => ({ captureRef: jest.fn() }));

import { forfeitCaption, scoreLineContent, statusCaption } from '@/components/match/score-line';
import { mismatchLine, waitingLine } from '@/components/match/log-score/score-status';
import { starsLabel } from '@/components/match/star-circles';
import { voteLine } from '@/components/match/vote-motm-card';
import { i18n } from '@/lib/i18n';
import { describeGameFeedbackError, GAME_FEEDBACK_ERROR_CODES } from '@/lib/match/game-feedback-errors';
import {
  assistsCounter,
  draftFrom,
  goalsCounter,
  lockedLine,
  playerName as logPlayerName,
  reviewSides,
  sideLabel,
  stepTitle,
} from '@/lib/match/log-score';
import { mockMatchLog } from '@/lib/match/log-score-mock';
import { mockPlayed, mockUpcoming, mockVoid } from '@/lib/match/mock';
import { playerName, positionLabel, sideOf } from '@/lib/match/page';
import { describeMatchPageError, MATCH_PAGE_ERROR_CODES } from '@/lib/match/page-errors';
import { describeMatchResultError, MATCH_RESULT_ERROR_CODES } from '@/lib/match/result-errors';
import { checkCountdown } from '@/lib/match/score-check';
import { scoreSpeech } from '@/lib/match/score-format';
import { sharingUnavailable, shareCardFailed, writeCardPng } from '@/lib/match/share-export';

import en from '@/lib/i18n/en.json';
import el from '@/lib/i18n/el.json';

import { ENGLISH, GREEK } from './words';

const HOUR = 60 * 60 * 1000;

beforeEach(async () => {
  await i18n.changeLanguage('el');
});
afterAll(async () => {
  await i18n.changeLanguage('en');
});

describe('the match error maps in Greek', () => {
  it.each([
    ['result', MATCH_RESULT_ERROR_CODES, describeMatchResultError],
    ['page', MATCH_PAGE_ERROR_CODES, describeMatchPageError],
    ['feedback', GAME_FEEDBACK_ERROR_CODES, describeGameFeedbackError],
  ] as const)('%s: every code has its own Greek line, and anything else the plain fallback', (_group, codes, describe) => {
    for (const code of codes) {
      const words = describe({ message: code });
      expect({ code, greek: GREEK.test(words) }).toEqual({ code, greek: true });
      expect(words).not.toMatch(ENGLISH);
      expect(words).not.toContain('_');
      expect(words).not.toContain('\n');
    }
    expect(describe({ message: 'connection reset' })).toBe('Δεν ολοκληρώθηκε. Δοκίμασε ξανά.');
  });

  it('the match rules keep their meaning (decided lines checked by Anghelo and Claude)', () => {
    expect(describeMatchResultError({ message: 'too_early' })).toBe('Μπορείς να καταχωρίσεις το σκορ μόλις τελειώσει ο αγώνας.');
    expect(describeMatchResultError({ message: 'no_opponent' })).toBe('Δεν μπήκαν άλλοι παίκτες, οπότε δεν υπάρχει σκορ για καταχώριση.');
    expect(describeMatchResultError({ message: 'shootout_required' })).toBe('Ένας ισόπαλος αγώνας νοκ άουτ χρειάζεται το σκορ στα πέναλτι.');
    expect(describeMatchResultError({ message: 'shootout_not_allowed' })).toBe('Τα πέναλτι μετράνε μόνο σε ισόπαλο αγώνα νοκ άουτ.');
    expect(describeMatchResultError({ message: 'check_in_used' })).toBe('Ψήφισε για το αστέρι του αγώνα, άρα έπαιξε.');
    expect(describeMatchResultError({ message: 'tournament_always_competitive' })).toBe('Οι αγώνες τουρνουά είναι πάντα ανταγωνιστικοί.');
    // QR check-in is gone (30 November): "played", never "checked in".
    expect(describeMatchPageError({ message: 'not_checked_in' })).toBe('Ψηφίζουν μόνο οι παίκτες που έπαιξαν.');
    expect(describeGameFeedbackError({ message: 'comment_too_long' })).toBe('Το σχόλιό σου είναι πολύ μεγάλο. Συντόμευσέ το και στείλε.');
  });

  it('follow a language change: read when shown', async () => {
    expect(describeMatchResultError({ message: 'score_locked' })).toBe('Αυτό το σκορ είναι οριστικό.');
    await i18n.changeLanguage('en');
    expect(describeMatchResultError({ message: 'score_locked' })).toBe('This score is final.');
    expect(describeMatchPageError({ message: 'voting_closed' })).toBe('Voting has closed.');
    expect(describeGameFeedbackError({ message: 'nope' })).toBe("That didn't go through. Try again.");
  });
});

describe('Man of the match is «αστέρι του αγώνα» (Anghelo, N4b-5a)', () => {
  it('everywhere it is named in Greek', () => {
    const greek = JSON.stringify(el.match);
    expect(el.match.motm.title).toBe('Αστέρι του αγώνα');
    expect(greek).not.toMatch(/παίκτης του αγώνα|πολυτιμότερος|MVP/i);
    expect(en.match.motm.title).toBe('Man of the match');
  });
});

describe('Greek for players never assumes a man (Panos, 8 December)', () => {
  it('no masculine singular for a person in the match words', () => {
    const lines = Object.values(JSON.stringify(el.match).match(/"[^"]*"/g) ?? []);
    const masculine = /(οποιοσδήποτε|\bένας παίκτης|\bέναν παίκτη|\bο παίκτης|\bτον παίκτη|\bκάθε παίκτης|\bάλλος παίκτης|\bο αρχηγός\b(?!\/)|\bτον αρχηγό\b(?!\/)|ενημερωμένος(?!\/))/;
    expect(lines.filter((l) => masculine.test(l))).toEqual([]);
  });
});

describe('Bibs and Non-bibs: the app’s own fallback words', () => {
  // Android bug hunt 12 Dec (bug 18): the stored defaults "Bibs" / "Non-bibs"
  // stay data, but read in Greek (sideName); any other stored label as stored.
  it('a side with no row, and the stored defaults, read «Σαλιάρες» / «Χωρίς σαλιάρες»; another label as stored', async () => {
    const log = mockMatchLog({ sides: [] });
    expect(sideLabel(log, 'a')).toBe('Σαλιάρες');
    expect(sideLabel(log, 'b')).toBe('Χωρίς σαλιάρες');
    expect(sideOf({ sides: [] }, 'b').label).toBe('Χωρίς σαλιάρες');
    expect(sideLabel(mockMatchLog(), 'a')).toBe('Σαλιάρες');
    expect(sideOf({ sides: [{ side: 'a', label: 'Kato FC', teamId: 't', score: 1 }] }, 'a').label).toBe('Kato FC');
    await i18n.changeLanguage('en');
    expect(sideLabel(log, 'a')).toBe('Bibs');
    expect(sideOf({ sides: [] }, 'b').label).toBe('Non-bibs');
  });

  it('scoreSpeech still takes the names as values, so Community keeps reading them', () => {
    expect(scoreSpeech('Σαλιάρες', 5, 3, 'Χωρίς σαλιάρες')).toBe('Σαλιάρες 5, Χωρίς σαλιάρες 3');
    expect(scoreSpeech('Bibs', 5, 3, 'Non-bibs')).toBe('Bibs 5, Non-bibs 3');
  });
});

describe('the log-score words', () => {
  it('step titles, the locked line, counters, own goal and fallback names', async () => {
    expect(['score', 'shootout', 'goals', 'assists', 'review'].map((s) => stepTitle(s as 'score'))).toEqual([
      'Σκορ',
      'Πέναλτι',
      'Γκολ',
      'Ασίστ',
      'Έλεγχος',
    ]);
    expect(lockedLine()).toBe('Καταχώριση από τον/την αρχηγό τους');
    const log = mockMatchLog();
    const draft = { ...draftFrom(log), score: { a: 3, b: 1 } };
    expect(goalsCounter(draft, 'a')).toBe('0 από 3');
    expect(assistsCounter(draft, 'a')).toBe('0 από έως 3 · προαιρετικό');
    expect(logPlayerName({ name: null, guestName: null })).toBe('Μέλος');
    expect(playerName(null)).toBe('Αυτογκόλ');
    const withOwnGoal = { ...draft, ownGoals: { a: 1, b: 0 } };
    expect(reviewSides(log, withOwnGoal)[0].goals.map((g) => g.name)).toContain('Αυτογκόλ');
    expect(mismatchLine()).toBe('Τα σκορ δεν ταιριάζουν. Μίλησε με τον/την αρχηγό τους.');
    expect(waitingLine()).toBe('Ο/η αρχηγός τους δεν έχει καταχωρίσει ακόμα το σκορ.');
    await i18n.changeLanguage('en');
    expect(stepTitle('review')).toBe('Review');
    expect(lockedLine()).toBe('Logged by their captain');
    expect(goalsCounter(draft, 'a')).toBe('0 of 3');
    expect(assistsCounter(draft, 'a')).toBe('0 of up to 3 · optional');
    expect(mismatchLine()).toBe("Scores don't match. Check with their captain.");
  });

  it('positions use the agreed words: Τέρμα, Άμυνα, Κέντρο, Επίθεση', async () => {
    expect(['gk', 'd2', 'm1', 'f3'].map(positionLabel)).toEqual(['Τέρμα', 'Άμυνα 2', 'Κέντρο 1', 'Επίθεση 3']);
    await i18n.changeLanguage('en');
    expect(positionLabel('d2')).toBe('Defender 2');
  });
});

describe('the score check countdown', () => {
  const until = (ms: number) => new Date(Date.parse('2026-11-17T10:00:00Z') + ms).toISOString();
  const now = Date.parse('2026-11-17T10:00:00Z');

  it('Greek plurals, in Cyprus-independent hours left', async () => {
    expect(checkCountdown(until(HOUR / 2), now)).toBe('Απομένει λιγότερο από μία ώρα. Αν δεν απαντήσεις, μετράει ως αποδοχή.');
    expect(checkCountdown(until(HOUR), now)).toBe('Απομένει 1 ώρα. Αν δεν απαντήσεις, μετράει ως αποδοχή.');
    expect(checkCountdown(until(5 * HOUR), now)).toBe('Απομένουν 5 ώρες. Αν δεν απαντήσεις, μετράει ως αποδοχή.');
    await i18n.changeLanguage('en');
    expect(checkCountdown(until(5 * HOUR), now)).toBe('5 hours left. No answer counts as accepted.');
    expect(checkCountdown(until(HOUR), now)).toBe('1 hour left. No answer counts as accepted.');
  });
});

describe('a match row’s words', () => {
  it('status captions, forfeits and what VoiceOver reads', async () => {
    expect(statusCaption('void')).toBe('Ακυρώθηκε');
    expect(statusCaption('disputed')).toBe('Αμφισβητείται · εκτός στατιστικών');
    expect(statusCaption('confirmed')).toBeNull();
    expect(forfeitCaption('Lions', 'no_show')).toBe('Lions: δεν εμφανίστηκε');
    expect(forfeitCaption('Lions', 'withdrew')).toBe('Lions: αποσύρθηκε');
    expect(scoreLineContent(mockUpcoming).spoken).toMatch(/^.+ - .+, έναρξη στις \d\d:\d\d$/);
    expect(scoreLineContent(mockPlayed).spoken).toBe('Bibs - Non-bibs. Αναμονή για το αποτέλεσμα');
    expect(scoreLineContent(mockVoid).spoken).toMatch(/^Bibs - Non-bibs, \d\d:\d\d\. Ακυρώθηκε$/);
    await i18n.changeLanguage('en');
    expect(statusCaption('void')).toBe('Cancelled');
    expect(scoreLineContent(mockUpcoming).spoken).toMatch(/^.+ v .+, kicks off at \d\d:\d\d$/);
    expect(scoreLineContent(mockPlayed).spoken).toBe('Bibs v Non-bibs. Waiting for the result');
  });

  it('the vote line and the stars', async () => {
    expect(voteLine({ labelA: 'Bibs', labelB: 'Non-bibs', kickoffAt: '2026-11-29T17:00:00Z' })).toMatch(/^Σαλιάρες - Χωρίς σαλιάρες · /);
    expect([1, 2, 5].map(starsLabel)).toEqual(['1 αστέρι', '2 αστέρια', '5 αστέρια']);
    await i18n.changeLanguage('en');
    expect([1, 2].map(starsLabel)).toEqual(['1 star', '2 stars']);
  });
});

describe('sharing a card', () => {
  it('its two failures, read when shown', async () => {
    expect(shareCardFailed()).toBe('Δεν ήταν δυνατή η κοινοποίηση της κάρτας. Δοκίμασε ξανά.');
    expect(await writeCardPng(null, 'x.png')).toEqual({
      status: 'error',
      message: 'Η κοινοποίηση δεν είναι διαθέσιμη σε αυτό το κινητό.',
    });
    await i18n.changeLanguage('en');
    expect(sharingUnavailable()).toBe("Sharing isn't available on this phone.");
    expect(shareCardFailed()).toBe("The card couldn't be shared. Try again.");
  });
});
