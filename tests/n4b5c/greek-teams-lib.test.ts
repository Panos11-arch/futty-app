// N4b-5c: the teams, levels, form and tier words from lib/ on a Greek phone,
// read when shown, so they follow a live language change. English is pinned
// word for word by lib/teams.test.ts, lib/match/levels.test.ts,
// lib/match/level-errors.test.ts, lib/xp-tier.test.ts and
// components/match/form-chips.test.tsx.
import { formLabel, spokenForm } from '@/components/match/form-chips';
import { i18n } from '@/lib/i18n';
import glossary from '@/lib/i18n/greek-glossary.json';
import { describeLevelError, selfRatingRangeLine } from '@/lib/match/level-errors';
import { STARTING_QUESTIONS } from '@/lib/match/levels';
import { describeTeamError, teamNameTaken } from '@/lib/teams';
import { TIER_NAMES, tierLabel, XP_TIERS, xpTier } from '@/lib/xp-tier';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const GREEK = /[Ͱ-Ͽ]/;

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('on a Greek phone', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('el');
  });

  it('a refused team action says what happened in Greek', () => {
    expect(describeTeamError({ message: 'not_captain' })).toBe('Μόνο ο/η αρχηγός μπορεί να το κάνει αυτό.');
    expect(describeTeamError({ message: 'use_leave' })).toBe('Πάτησε καλύτερα «Αποχώρηση από ομάδα».');
    expect(describeTeamError({ message: 'blocked' })).toBe('Δεν μπορείς να προσθέσεις αυτό το άτομο.');
    expect(describeTeamError({ message: 'age_pair_refused' })).toBe('Δεν μπορείς να προσθέσεις αυτό το άτομο.');
    expect(describeTeamError({ message: 'team_name_taken' })).toBe('Αυτό το όνομα ομάδας υπάρχει ήδη.');
    expect(describeTeamError({ message: 'something_new' })).toBe('Κάτι πήγε στραβά. Δοκίμασε ξανά.');
    expect(describeTeamError(null)).toBe('Κάτι πήγε στραβά. Δοκίμασε ξανά.');
    expect(teamNameTaken()).toBe('Αυτό το όνομα ομάδας υπάρχει ήδη.');
  });

  it('a refused level action and the range line are Greek', () => {
    expect(describeLevelError({ message: 'not_booker' })).toBe(
      'Μόνο το άτομο που έκανε την κράτηση μπορεί να ισορροπήσει τις ομάδες.',
    );
    expect(describeLevelError({ message: 'nope' })).toBe('Δεν ολοκληρώθηκε. Δοκίμασε ξανά.');
    expect(selfRatingRangeLine({ low: 3, high: 5 })).toBe('Με βάση τις απαντήσεις σου, διάλεξε από 3 έως 5.');
  });

  it('the five starting questions and their answers are Greek, the values unchanged', () => {
    expect(STARTING_QUESTIONS.map((q) => q.key)).toEqual(['years', 'highest', 'frequency', 'position', 'selfRating']);
    for (const q of STARTING_QUESTIONS) {
      expect(q.question).toMatch(GREEK);
      if (q.key !== 'selfRating') for (const o of q.options) expect({ o: o.label, greek: GREEK.test(o.label) }).toEqual({ o: o.label, greek: true });
    }
    expect(STARTING_QUESTIONS[4].question).toBe('Πώς θα βαθμολογούσες τον εαυτό σου, από 1 έως 8;');
    expect(STARTING_QUESTIONS[3].options.map((o) => [o.value, o.label])).toEqual([
      ['gk', 'Τέρμα'],
      ['def', 'Άμυνα'],
      ['mid', 'Κέντρο'],
      ['fwd', 'Επίθεση'],
    ]);
    expect(STARTING_QUESTIONS[4].options.map((o) => o.label)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
  });

  it('every tier is shown by its glossary name, and the tier values stay as they are', () => {
    const terms = (glossary as { terms: { en: string[]; el: string }[] }).terms;
    expect(TIER_NAMES).toEqual(['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Champion']);
    for (const tier of TIER_NAMES) {
      const term = terms.find((x) => x.en.includes(tier));
      expect({ tier, label: tierLabel(tier) }).toEqual({ tier, label: term?.el });
    }
    expect(XP_TIERS).toEqual(['Bronze', 'Silver', 'Gold', 'Platinum']);
    expect(xpTier(300)).toBe('Gold');
    expect(tierLabel(xpTier(300))).toBe('Χρυσό');
  });

  it('form letters are Ν Ι Η, and VoiceOver reads the full words', () => {
    expect((['W', 'D', 'L', 'L_forfeit'] as const).map(formLabel)).toEqual(['Ν', 'Ι', 'Η', 'Η (άνευ αγώνα)']);
    expect((['W', 'D', 'L', 'L_forfeit'] as const).map(spokenForm)).toEqual(['νίκη', 'ισοπαλία', 'ήττα', 'ήττα άνευ αγώνα']);
  });
});

it('follows a live language switch: each word is read when it is shown', async () => {
  expect(describeTeamError({ message: 'team_deleted' })).toBe('This team was deleted.');
  expect(STARTING_QUESTIONS[0].question).toBe('How long have you played football?');
  expect(tierLabel('Platinum')).toBe('Platinum');
  expect(formLabel('W')).toBe('W');
  await i18n.changeLanguage('el');
  expect(describeTeamError({ message: 'team_deleted' })).toBe('Αυτή η ομάδα διαγράφηκε.');
  expect(STARTING_QUESTIONS[0].question).toBe('Πόσο καιρό παίζεις ποδόσφαιρο;');
  expect(tierLabel('Platinum')).toBe('Πλατινένιο');
  expect(formLabel('W')).toBe('Ν');
  await i18n.changeLanguage('en');
  expect(teamNameTaken()).toBe('This team name already exists.');
  expect(tierLabel('Something else')).toBe('Something else');
});
