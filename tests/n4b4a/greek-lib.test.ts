// N4b-4a: the finding-a-game and booking libraries on a Greek phone. Every
// refusal, label, day heading, level, price line, post need and invite line
// reads in Greek; every key a library builds from a list exists in both
// words files; money keeps the server's cents and only changes its look; and
// English stays word for word (each library's own tests in lib/ pin the
// English too).
import type { PostgrestError } from '@supabase/supabase-js';
import { Share } from 'react-native';

import {
  placeLabel,
  requestVenue,
  rosterName,
  setFavourite,
  TIME_PRESETS,
  timeChipLabel,
} from '@/lib/booking-search';
import { capsTitle, dayTitle, fetchMatches, emptyFilters, filtersChipLabel, levelText, priceText } from '@/lib/find-match';
import { gameFormatLabel } from '@/lib/i18n/game-format';
import { i18n } from '@/lib/i18n';
import { shareTeamInvite } from '@/lib/invite';
import { answerInvite, describeInviteError, payByLine } from '@/lib/invites';
import { describeSquadError } from '@/lib/squad-errors';
import {
  describeBlockNotice,
  describeOppositionPostNeed,
  describePaymentMode,
  describePlayerPostNeed,
  POSITIONS_NEEDED,
  SKILL_LEVELS,
  skillLevelLabel,
  tierLabel,
} from '@/lib/squads';
import { XP_TIERS } from '@/lib/xp-tier';

import el from '@/lib/i18n/el.json';
import en from '@/lib/i18n/en.json';

const mockFail = { message: 'boom', code: 'XX000' };
jest.mock('@/lib/supabase', () => ({
  supabase: {
    // Declining fails on the network; everything else is refused.
    rpc: (fn: string) =>
      fn === 'decline_invite' ? Promise.reject(new Error('network')) : Promise.resolve({ data: null, error: mockFail }),
    from: (table: string) => ({
      insert: () =>
        Promise.resolve({ error: table === 'venue_requests' ? { message: 'venue_request_limit' } : mockFail }),
      delete: () => ({ eq: () => Promise.resolve({ error: mockFail }) }),
    }),
    functions: { invoke: () => Promise.resolve({}) },
  },
}));
let mockLanguage: 'en' | 'el' = 'el';
jest.mock('@/lib/language', () => ({ ...jest.requireActual('@/lib/language'), deviceLanguage: () => mockLanguage }));

type Tree = { [key: string]: string | Tree };
const flat = (tree: Tree, prefix = ''): Record<string, string> =>
  Object.entries(tree).reduce<Record<string, string>>((all, [key, value]) => {
    const full = prefix ? `${prefix}.${key}` : key;
    return typeof value === 'string' ? { ...all, [full]: value } : { ...all, ...flat(value, full) };
  }, {});
const EN = flat(en as Tree);
const EL = flat(el as Tree);

const NBSP = ' ';
/** Latin words left in a Greek line, once the names and codes it may hold are taken out. */
const latin = (text: string | null, allowed: string[] = []) =>
  allowed.reduce((rest, piece) => rest.split(piece).join(' '), text ?? '').match(/[A-Za-z]{2,}/g) ?? [];
/** The server's refusal, as supabase-js hands it over. */
const refusal = (message: string) => ({ message, details: '', hint: '', code: 'P0001' }) as PostgrestError;

const SQUAD_CODES = [
  'not_authenticated',
  'team_required',
  'not_captain',
  'players_needed_required',
  'invalid_post_type',
  'post_not_found',
  'not_a_players_post',
  'not_an_opposition_post',
  'post_closed',
  'squad_full',
  'already_joined',
  'cannot_offer_own_post',
  'not_joined',
  'not_your_post',
  'not_matched',
  'too_late_to_cancel',
  'invalid_payment_mode',
  'not_venue_owner',
  'not_your_venue',
  'not_linked_to_booking',
  'name_required',
  'venue_not_live',
  'not_your_booking',
  'booking_mismatch',
  'booking_cancelled',
  'already_in_booking',
  'cannot_rejoin',
  'use_gipedo_pull_out',
];
const INVITE_CODES = [
  'not_captain',
  'already_on_team',
  'already_invited',
  'team_full',
  'player_not_found',
  'not_your_invite',
  'invite_not_pending',
  'booking_cancelled',
  'slot_in_past',
  'venue_not_live',
  'blocked',
  'age_pair_refused',
  'team_deleted',
  'booking_full',
  'invite_expired',
  'cash_whole_pitch_only',
  'player_in_debt',
];

beforeEach(async () => {
  mockLanguage = 'el';
  await i18n.changeLanguage('el');
});
afterEach(async () => {
  mockLanguage = 'en';
  await i18n.changeLanguage('en');
});

describe('every key a library builds from a list exists in both languages', () => {
  it('skill levels, tiers, positions wanted, formats and the calendar letters', () => {
    const keys = [
      ...SKILL_LEVELS.map((level) => `bookSearch.skillLevels.${level}`),
      ...POSITIONS_NEEDED.map((position) => `push.codes.position.${position}`),
      ...['5', '6', '7', '9', '11'].map((size) => `ui.formats.${size}`),
      ...['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((day) => `bookSearch.days.weekdays.${day}`),
    ];
    expect(keys.filter((key) => !(key in EN) || !(key in EL))).toEqual([]);
  });

  it('every squad and invite refusal has its own Greek line', () => {
    for (const code of SQUAD_CODES) {
      expect(describeSquadError(refusal(code))).not.toBe(code);
      expect(latin(describeSquadError(refusal(code)), ['Futty'])).toEqual([]);
    }
    for (const code of INVITE_CODES) {
      expect(describeInviteError(refusal(code))).not.toBe(code);
      expect(latin(describeInviteError(refusal(code)), ['Futty'])).toEqual([]);
    }
  });
});

describe('refusals in Greek', () => {
  it('squad refusals, a captain as «ο/η αρχηγός»', () => {
    expect(describeSquadError(refusal('not_captain'))).toBe('Μόνο ο/η αρχηγός μιας ομάδας μπορεί να το κάνει αυτό.');
    expect(describeSquadError(refusal('venue_not_live'))).toBe('Αυτό το γήπεδο δεν δέχεται κρατήσεις στο Futty αυτή τη στιγμή.');
    expect(describeSquadError(refusal('use_gipedo_pull_out'))).toBe(
      'Η κάρτα έχει ήδη δεσμευτεί. Για να φύγεις, αποσύρσου από την κράτηση.',
    );
    // A code the app doesn't know shows as the server sent it (N4c).
    expect(describeSquadError(refusal('something_new'))).toBe('something_new');
  });

  it('invite refusals and the money lines keep their meaning', () => {
    expect(describeInviteError(refusal('not_captain'))).toBe('Μόνο ο/η αρχηγός της ομάδας μπορεί να καλέσει άτομα.');
    expect(describeInviteError(refusal('cash_whole_pitch_only'))).toBe(
      'Τα μετρητά ισχύουν μόνο για ολόκληρο γήπεδο. Πλήρωσε με κάρτα.',
    );
    expect(describeInviteError(refusal('player_in_debt'))).toBe('Τακτοποίησε πρώτα ό,τι χρωστάς.');
    expect(describeInviteError(refusal('blocked'))).toBe(describeInviteError(refusal('age_pair_refused')));
  });

  it('too late to cancel, and the lines Dimitris set on 10 December', () => {
    expect(describeSquadError(refusal('too_late_to_cancel'))).toBe('Είναι πολύ κοντά στην έναρξη του αγώνα για να ακυρώσεις τώρα.');
    expect(i18n.t('bookSearch.posts.them')).toBe('Αντίπαλη ομάδα');
    // N4b-4b: Anghelo's fixes of 10 December.
    expect(i18n.t('bookSearch.findMatch.findOpponent')).toBe('Βρες αντίπαλη ομάδα');
    expect(i18n.t('bookSearch.posts.full')).toBe('Γεμάτη');
    expect(describeSquadError(refusal('squad_full'))).toBe('Αυτός ο αγώνας είναι ήδη γεμάτος.');
    expect(describeSquadError(refusal('already_joined'))).toBe('Είσαι ήδη σε αυτόν τον αγώνα.');
    expect(describeSquadError(refusal('not_joined'))).toBe('Δεν είσαι σε αυτόν τον αγώνα.');
    expect(i18n.t('bookSearch.join.captainPaid')).toBe('Ο/Η αρχηγός σου πλήρωσε για όλη την ομάδα: δεν έχεις κάτι να πληρώσεις.');
    // ui.perPlayer is shared (Home, Events, a tournament's entry fee): «ανά άτομο», not the masculine «ανά παίκτη».
    expect(i18n.t('ui.perPlayer', { price: '12 €' })).toBe('12 € ανά άτομο');
  });

  it('a pay-by time is Cyprus time, 24-hour', () => {
    expect(payByLine('2026-12-12T17:15:00Z')).toBe('Πλήρωσε έως τις 19:15, αλλιώς η θέση σου ελευθερώνεται.');
    expect(payByLine(null)).toBeNull();
  });

  it('an answer that could not be sent', async () => {
    expect(await answerInvite('i1', 'decline')).toEqual({ error: 'Δεν ήταν δυνατή η αποστολή της απάντησής σου. Δοκίμασε ξανά.' });
  });
});

describe('Find a match in Greek', () => {
  it('day headings: Today, Tomorrow, then the date, in capitals without accents', () => {
    expect(dayTitle('2026-12-09', '2026-12-09')).toBe('Σήμερα');
    expect(dayTitle('2026-12-10', '2026-12-09')).toBe('Αύριο');
    expect(latin(dayTitle('2026-12-12', '2026-12-09'))).toEqual([]);
    expect(dayTitle('2026-12-12', '2026-12-09')).toMatch(/^Σάββατο 12 Δεκ/);
    expect(capsTitle('Σήμερα')).toBe('ΣΗΜΕΡΑ');
    expect(capsTitle('Αύριο')).toBe('ΑΥΡΙΟ');
  });

  it('level, with a decimal comma, and the price per player from the server', () => {
    expect(levelText(6.1, 6.1)).toBe('Επίπεδο 6,1');
    expect(levelText('4.2', '6.0')).toBe('Επίπεδο 4,2–6,0');
    expect(levelText(null, 5)).toBeNull();
    expect(priceText(680)).toBe(`6,80${NBSP}€ ανά άτομο`);
    expect(priceText(0)).toBe('Πληρώνει ο/η αρχηγός');
    expect(priceText(null)).toBeNull();
  });

  it('the filter chip, before and after a filter', () => {
    expect(filtersChipLabel(null, '2026-12-09')).toBe('Μορφή | Περιοχές | Ημέρες και ώρες');
    const filters = { ...emptyFilters(), format: '5-a-side', days: ['2026-12-09'] };
    expect(filtersChipLabel(filters, '2026-12-09')).toBe('5x5 | Περιοχές | Σήμερα');
    const evening = { ...filters, window: { preset: 'evening' as const, from: '18:00', to: '24:00' } };
    expect(filtersChipLabel(evening, '2026-12-09')).toBe('5x5 | Περιοχές | Σήμερα Βράδυ');
  });

  it('a failed load', async () => {
    await expect(fetchMatches(emptyFilters())).rejects.toThrow('Δεν ήταν δυνατή η φόρτωση των αγώνων. Δοκίμασε ξανά.');
  });
});

describe('Book a pitch in Greek', () => {
  it('times of day, places, formats and names', () => {
    expect(TIME_PRESETS.map((p) => p.label)).toEqual(['Όλη την ημέρα', 'Πρωί', 'Απόγευμα', 'Βράδυ']);
    expect(timeChipLabel({ preset: 'specific', from: '18:00', to: '21:00' })).toBe('18:00–21:00');
    expect(placeLabel({ kind: 'all' })).toBe('Όλα τα γήπεδα');
    expect(gameFormatLabel('7-a-side')).toBe('7x7');
    expect(gameFormatLabel('8-a-side')).toBe('8-a-side');
    expect(rosterName({ is_me: true, name: 'Eleni', username: null })).toBe('Εσύ');
    expect(rosterName({ is_me: false, name: null, username: null })).toBe('Άτομο');
  });

  it('a favourite and a missing venue that fail', async () => {
    await expect(setFavourite('v1', true)).rejects.toThrow('Δεν ήταν δυνατή η αποθήκευση του γηπέδου. Δοκίμασε ξανά.');
    await expect(requestVenue('', 'Λεμεσός')).rejects.toThrow('Πρόσθεσε το όνομα του γηπέδου και την πόλη.');
    await expect(requestVenue('Pitch One', 'Λεμεσός')).rejects.toThrow('Έστειλες 5 σήμερα. Δοκίμασε ξανά αύριο.');
  });
});

describe('posts in Greek', () => {
  it('what a post needs, with no masculine line about a person', () => {
    expect(describePlayerPostNeed({ position_needed: 'Goalkeeper', level_needed: 'Gold' })).toBe(
      'Ζητείται άτομο για τέρμα, επίπεδο Χρυσό ή ανώτερο',
    );
    expect(describePlayerPostNeed({ position_needed: null, level_needed: 'Silver' })).toBe(
      'Ζητείται άτομο για οποιαδήποτε θέση, επίπεδο Ασημένιο ή ανώτερο',
    );
    expect(describePlayerPostNeed({ position_needed: 'Striker', level_needed: null })).toBe('Ζητείται άτομο για επίθεση');
    expect(describePlayerPostNeed({ position_needed: null, level_needed: null })).toBeNull();
    expect(describeOppositionPostNeed({ level_needed: 'Platinum' })).toBe('Ζητείται αντίπαλη ομάδα, επίπεδο Πλατινένιο');
  });

  it('Gipedo Pano terms, the block notice, levels and tiers', () => {
    expect(describePaymentMode({ payment_mode: 'gipedo_pano' })).toBe('Γήπεδο πάνω: η ομάδα που χάνει πληρώνει όλο το γήπεδο');
    expect(describePaymentMode({ payment_mode: 'split' })).toBeNull();
    expect(describeBlockNotice('Pitch One')).toEqual({
      title: 'Pitch One: δεν δέχεται νέες κρατήσεις',
      body: 'Αυτός ο αγώνας κλείστηκε πριν από αυτό, οπότε γίνεται κανονικά και μπορείς να μπεις.',
    });
    expect(SKILL_LEVELS.map(skillLevelLabel)).toEqual(['Αρχάριο', 'Χαλαρό', 'Μεσαίο', 'Προχωρημένο', 'Ελίτ']);
    expect(XP_TIERS.map(tierLabel)).toEqual(['Χάλκινο', 'Ασημένιο', 'Χρυσό', 'Πλατινένιο']);
    expect(tierLabel('Mythic')).toBe('Mythic');
  });

  it('the team invite to share, in the sender’s language', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    await shareTeamInvite({ teamName: 'Lions', inviterUsername: 'eleni' });
    const message = (share.mock.calls[0][0] as { message: string }).message;
    expect(message).toContain('Έλα να παίξεις με την ομάδα «Lions» στο Futty.');
    expect(message).toContain('στείλε μου το όνομα χρήστη σου (είμαι @eleni)');
    expect(latin(message, ['Lions', 'Futty', 'eleni', 'app store'])).toEqual([]);
    share.mockRestore();
  });
});

describe('English stays word for word', () => {
  beforeEach(async () => {
    mockLanguage = 'en';
    await i18n.changeLanguage('en');
  });

  it('the same lines in English', () => {
    expect(priceText(680)).toBe('€6.80 per player');
    expect(priceText(0)).toBe('Paid by the captain');
    expect(levelText('4.2', '6.0')).toBe('Level 4.2–6.0');
    expect(filtersChipLabel(null, '2026-12-09')).toBe('Format | Places | Dates and times');
    expect(capsTitle('Today')).toBe('TODAY');
    expect(TIME_PRESETS.map((p) => p.label)).toEqual(['All day', 'Morning', 'Afternoon', 'Evening']);
    expect(describePlayerPostNeed({ position_needed: 'Goalkeeper', level_needed: 'Gold' })).toBe(
      'Looking for goalkeeper, Gold level or above',
    );
    expect(describeOppositionPostNeed({ level_needed: 'Gold' })).toBe('Looking for a Gold-level opponent');
    expect(describeSquadError(refusal('already_joined'))).toBe("You've already joined this squad.");
    expect(payByLine('2026-12-12T17:15:00Z')).toBe('Pay by 19:15 or your spot is released.');
  });
});
