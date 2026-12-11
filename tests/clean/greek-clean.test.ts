// CLEAN: the Greek clean-up (Anghelo, 10 December).
// 1. The repeated "Try again" and "Something went wrong. Try again." keys are
//    folded into ui.tryAgain and ui.errors.tryAgain, so the words live once.
// 3. Greek that assumed a man now names no one's gender.
// 4. English count lines say "1 goal", not "1 goals".
// Each line keeps its exact words here, so the old ones can't come back.
import { execFileSync } from 'child_process';
import { join } from 'path';

import el from '@/lib/i18n/el.json';
import en from '@/lib/i18n/en.json';
import { i18n } from '@/lib/i18n';
import { describeAuthError } from '@/lib/auth-errors';
import { describeFriendError } from '@/lib/friends';
import { gamesErrorMessage } from '@/lib/games';
import { laRouletaErrorLine } from '@/lib/la-rouleta';
import { describeMessageError } from '@/lib/messages';
import { describeOwedError } from '@/lib/use-owed';
import { orderErrorLine } from '@/lib/venue-orders';
import { describeWhatsAppError } from '@/lib/whatsapp';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

type Tree = { [key: string]: string | Tree };

const at = (tree: Tree, key: string): string | undefined => {
  const value = key.split('.').reduce<string | Tree | undefined>(
    (node, part) => (node && typeof node === 'object' ? node[part] : undefined),
    tree,
  );
  return typeof value === 'string' ? value : undefined;
};

const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

const TRY_AGAIN_FOLDED = [
  'notificationSettings.tryAgain',
  'whatsapp.tryAgain',
  'venueReviews.tryAgain',
  'efek.tryAgain',
  'payments.tryAgain',
  'cancel.venue.tryAgain',
  'home.tryAgain',
  'inbox.tryAgain',
  'community.tryAgain',
  'games.tryAgain',
  'account.activity.tryAgain',
  'profile.tryAgain',
  'match.tryAgain',
  'venueToday.sheet.tryAgain',
  'leagues.tryAgain',
  'laRouleta.retry',
  'stats.opponent.tryAgain',
  'stats.profile.tryAgain',
  'stats.rankings.tryAgain',
  'bookSearch.tryAgain',
];

const WENT_WRONG_FOLDED = [
  'whatsapp.somethingWrong',
  'auth.errors.generic',
  'community.errors.generic',
  'games.errors.somethingWrong',
  'friends.errors.generic',
  'messages.errors.generic',
  'venueToday.errors.generic',
  'laRouleta.errors.generic',
  'stats.teams.errors.generic',
  'booking.errors.fallback',
  'venueOrders.errors.tryAgain',
];

/** Kept on purpose: different words, or a shared file this step doesn't touch. */
const NOT_FOLDED: [key: string, english: string, greek: string][] = [
  // The Terms screen keeps the legal texts' formal voice.
  ['account.docs.terms.tryAgain', 'Try again', 'Δοκιμάστε ξανά'],
  // components/navigation/my-card-sheet.tsx is a shared file.
  ['nav.card.tryAgain', 'Try again', 'Δοκίμασε ξανά'],
  ['ui.errors.generic', 'Something went wrong.', 'Κάτι πήγε στραβά.'],
  ['auth.errors.server', 'Something went wrong on our side. Try again soon.', 'Κάτι πήγε στραβά σε εμάς. Δοκίμασε ξανά σε λίγο.'],
];

const MASCULINE_FIXED: [key: string, greek: string][] = [
  ['efek.player', 'Μέλος'],
  ['nav.titles.player', 'Προφίλ'],
  ['nav.card.player', 'Μέλος Futty'],
  ['home.invite.player', 'Μέλος Futty'],
  ['efek.errors.not_captain', 'Μόνο ο/η αρχηγός μπορεί να το κάνει αυτό.'],
  ['venueReviews.aPlayer', 'Ένα μέλος'],
  ['venueReviews.dashboard.replyLabelAnonymous', 'Απάντησε σε ένα μέλος'],
  ['efek.rulesOneTeam', 'Κάθε άτομο μπορεί να είναι μόνο σε μία ομάδα ΕΦΕΚ.'],
  ['efek.playersCount_one', '{count} άτομο'],
  ['efek.playersCount_other', '{count} άτομα'],
  ['efek.inviteSomeoneElse', 'Πρόσκληση άλλου ατόμου'],
  ['efek.errors.blocked', 'Δεν μπορείς να προσθέσεις αυτό το άτομο.'],
  ['efek.errors.age_pair_refused', 'Δεν μπορείς να προσθέσεις αυτό το άτομο.'],
  ['efek.errors.player_not_found', 'Δεν μπορείς να προσθέσεις αυτό το άτομο.'],
  ['nav.invite.cantAdd', 'Δεν μπορείς να προσθέσεις αυτό το άτομο.'],
  ['efek.errors.captain_must_pass', 'Όρισε πρώτα άλλο μέλος ως αρχηγό.'],
  ['nav.titles.joinSquadPost', 'Μπες στον αγώνα'],
  ['home.invite.addFriend', 'Προσθήκη στους φίλους: {name};'],
  ['community.menu.moreMine.player', 'Περισσότερα για το προφίλ σου'],
  ['community.menu.moreOf.player', 'Περισσότερα για το προφίλ: {name}'],
  ['community.menu.this.player', 'Αυτό το άτομο'],
  ['community.menu.deleteItem.player', 'Διαγραφή προφίλ'],
  ['community.menu.reportItem.player', 'Αναφορά προφίλ'],
  ['community.contacts.reportTitle', 'Ανάφερε αυτό το άτομο'],
  ['community.contacts.reportWhy', 'Γιατί αναφέρεις αυτό το άτομο;'],
  ['community.contacts.moderate', 'Αποκλεισμός ή αναφορά αυτού του ατόμου'],
  ['community.follow.agePair', 'Δεν μπορείς να ακολουθήσεις αυτό το άτομο.'],
  ['community.invite.errors.playerNotAvailable', 'Αυτό το άτομο δεν είναι διαθέσιμο.'],
  ['notifications.types.venue_player_offered', 'Το γήπεδο προτείνει άτομο για τον αγώνα σου'],
  ['notifications.types.venue_player_withdrawn', 'Το γήπεδο αποσύρει το άτομο που πρότεινε'],
  ['notifications.types.venue_player_requested', 'Ομάδα ζητά άτομο από το γήπεδό σου'],
  ['notifications.types.venue_player_added', 'Το γήπεδο προσθέτει άτομο στον αγώνα σου'],
  ['notifications.types.match_score_check', 'Έλεγξε το σκορ που έστειλε ο/η αρχηγός'],
  [
    'push.competition_not_premium.league.body_one',
    'Η ομάδα {short_side} δεν είχε {count} άτομο με Premium στην έναρξη του αγώνα, οπότε η ομάδα {other_side} κερδίζει άνευ αγώνα.',
  ],
  [
    'push.competition_not_premium.tournament_one_short.body_one',
    'Η ομάδα {short_side} δεν είχε {count} άτομο με Premium στην έναρξη του αγώνα. Το αποτέλεσμα θα το ορίσει η διοργάνωση.',
  ],
  [
    'push.la_rouleta_needs_teams.body_one',
    'Το La Rouleta σου στο {venue}, {day} στις {time}, χρειάζεται ακόμα {count} ομάδα. Αν δεν μπει, ακυρώνεται {hours} ώρες πριν την έναρξη και όλοι παίρνουν πίσω όλα τα χρήματα. Οι αρχηγοί μπορούν να ακυρώσουν τώρα την ομάδα τους και να πάρουν πίσω όλα τα χρήματα.',
  ],
  [
    'push.la_rouleta_needs_teams.body_other',
    'Το La Rouleta σου στο {venue}, {day} στις {time}, χρειάζεται ακόμα {count} ομάδες. Αν δεν μπουν, ακυρώνεται {hours} ώρες πριν την έναρξη και όλοι παίρνουν πίσω όλα τα χρήματα. Οι αρχηγοί μπορούν να ακυρώσουν τώρα την ομάδα τους και να πάρουν πίσω όλα τα χρήματα.',
  ],
  [
    'push.la_rouleta_spot_released.body',
    '{name}: η κάρτα δεν δεσμεύτηκε, οπότε η θέση στο La Rouleta σου στο {venue}, {day} στις {time}, είναι ελεύθερη. Κάλεσε ένα μέλος της ομάδας σου να την πάρει.',
  ],
  [
    'account.docs.howItWorks.bookBody',
    'Πάτησε «Κλείσε γήπεδο» στην Αρχική, διάλεξε ώρα και γήπεδο και μετά «Συνέχεια» και «Πληρωμή». Το Futty προσθέτει χρέωση υπηρεσίας για κάθε άτομο. Βλέπεις κάθε ποσό πριν πληρώσεις.',
  ],
  // «μακριά», not «νωρίς» (which reads as too early), as in PR 470 (Anghelo, 10 December).
  ['laRouleta.errors.beyond_booking_window', 'Είναι πολύ μακριά για κράτηση. Διάλεξε πιο κοντινή μέρα.'],
  // Panos, 10 December, word for word.
  [
    'help.faq.reportA',
    'Πάτα «Αποκλεισμός» ή ανάφερε το περιεχόμενο μέσα στην εφαρμογή. Για κάτι επείγον, στείλε μας email.',
  ],
];

/** English count lines: the _one form says the noun in the singular. */
const SINGULAR: [key: string, one: string, other: string][] = [
  ['community.post.likeA11y', 'Like, {count} like', 'Like, {count} likes'],
  ['community.post.unlikeA11y', 'Unlike, {count} like', 'Unlike, {count} likes'],
  ['games.duo.secondsLeft', '{count} second left', '{count} seconds left'],
  ['match.motm.shared', 'Shared between {count} player', 'Shared between {count} players'],
  ['match.share.goals', '{count} goal', '{count} goals'],
  ['match.log.sidePenalties', '{side} {count} penalty', '{side} {count} penalties'],
  ['leagues.comingSoon.teams', '{count} team', '{count} teams'],
  ['leagues.overview.shownAfter', 'Shown after {count} match', 'Shown after {count} matches'],
  ['venueMoney.insights.ratings', '{count} rating', '{count} ratings'],
  ['venueMoney.insights.bookings', '{count} booking', '{count} bookings'],
  ['venueMoney.insights.noShowsCount', '{count} no-show', '{count} no-shows'],
  ['venueMoney.insights.pointsSpoken', '{count} point', '{count} points'],
  ['stats.teams.team.rosterSubs', 'Roster ({size} + {count} sub)', 'Roster ({size} + {count} subs)'],
  ['stats.opponent.schedule.within', 'Within the next {count} day.', 'Within the next {count} days.'],
  [
    'stats.rankings.leaderboards.startsAt',
    'Starts at {count} confirmed game at a venue this year',
    'Starts at {count} confirmed games at a venue this year',
  ],
  [
    'stats.rankings.list.emptyMin',
    'Nobody has played {count} confirmed game here this year yet',
    'Nobody has played {count} confirmed games here this year yet',
  ],
  ['stats.rankings.power.points', '{count} point', '{count} points'],
  [
    'booking.losersPay.feeAll',
    '{taken} ({fee} × {count} player) is taken from your hold.',
    '{taken} ({fee} × {count} players) is taken from your hold.',
  ],
  ['email.venueWeekly.subject', 'Your week at {venue}: {count} booking', 'Your week at {venue}: {count} bookings'],
  [
    'email.venueWeekly.subjectFull',
    'Your week at {venue}: {count} booking, {pct}% full',
    'Your week at {venue}: {count} bookings, {pct}% full',
  ],
  ['email.venueWeekly.ratingLine', 'Rating: {average} of 5 from {count} rating', 'Rating: {average} of 5 from {count} ratings'],
  ['email.venueWeekly.ratingValue', '{average} of 5 from {count} rating', '{average} of 5 from {count} ratings'],
];

/** Left for CLEAN-NAMES: the server stores this English too, so both change together. */
const LEFT_FOR_CLEAN_NAMES = [
  'push.competition_not_premium.league.body_one',
  'push.competition_not_premium.tournament_one_short.body_one',
  'push.top_up_charged.body_one',
  'push.cancellation_fee_failed.body_one',
  'push.saved_search_match.slot.body_one',
];

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('CLEAN item 1: one "Try again" and one "Something went wrong"', () => {
  it('ui.tryAgain and ui.errors.tryAgain hold the words', () => {
    expect([at(en, 'ui.tryAgain'), at(el, 'ui.tryAgain')]).toEqual(['Try again', 'Δοκίμασε ξανά']);
    expect([at(en, 'ui.errors.tryAgain'), at(el, 'ui.errors.tryAgain')]).toEqual([
      'Something went wrong. Try again.',
      'Κάτι πήγε στραβά. Δοκίμασε ξανά.',
    ]);
  });

  it.each([...TRY_AGAIN_FOLDED, ...WENT_WRONG_FOLDED])('%s is gone from both words files', (key) => {
    expect([at(en, key), at(el, key)]).toEqual([undefined, undefined]);
  });

  it.each(NOT_FOLDED)('%s stays, with its own words', (key, english, greek) => {
    expect([at(en, key), at(el, key)]).toEqual([english, greek]);
  });

  it('no app, component or lib file names a folded key', () => {
    const root = join(__dirname, '..', '..');
    const folded = [...TRY_AGAIN_FOLDED, ...WENT_WRONG_FOLDED];
    const pattern = folded.map((k) => k.replace(/\./g, '\\.')).join('|');
    let out = '';
    try {
      out = execFileSync('git', ['grep', '-nE', `['"\`](${pattern})['"\`]`, '--', 'app', 'components', 'lib'], {
        cwd: root,
        encoding: 'utf8',
      });
    } catch {
      out = ''; // git grep exits 1 when nothing matches
    }
    expect(out).toBe('');
  });

  it.each(['en', 'el'] as const)('every fallback error says the shared line (%s)', async (lng) => {
    await i18n.changeLanguage(lng);
    const line = at(lng === 'en' ? en : el, 'ui.errors.tryAgain');
    expect([
      orderErrorLine('fee_mismatch'),
      orderErrorLine('something_new'),
      describeOwedError('something_new'),
      describeWhatsAppError(undefined),
      describeAuthError('something_new'),
      describeFriendError({ message: 'something_new' }),
      describeMessageError({ message: 'something_new' }),
      laRouletaErrorLine('something_new'),
      gamesErrorMessage('something_new'),
    ]).toEqual(Array(9).fill(line));
  });
});

describe('CLEAN item 3: no Greek line assumes a man', () => {
  it.each(MASCULINE_FIXED)('%s reads «%s»', (key, greek) => {
    expect(at(el, key)).toBe(greek);
    expect(placeholders(greek)).toEqual(placeholders(at(en, key) ?? ''));
  });

  it('a Greek phone shows the new lines', async () => {
    await i18n.changeLanguage('el');
    expect(i18n.t('efek.playersCount', { count: 1 })).toBe('1 άτομο');
    expect(i18n.t('efek.playersCount', { count: 5 })).toBe('5 άτομα');
    expect(i18n.t('home.invite.addFriend', { name: 'Maria' })).toBe('Προσθήκη στους φίλους: Maria;');
    expect(i18n.t('efek.player')).toBe('Μέλος');
  });

  it('the English is unchanged', () => {
    expect(at(en, 'efek.player')).toBe('Player');
    expect(at(en, 'efek.errors.not_captain')).toBe('Only the captain can do this.');
    expect(at(en, 'help.faq.reportA')).toBe('Block the user or report the content in the app. For anything urgent, email us.');
  });
});

describe('CLEAN item 4: "1 goal", not "1 goals"', () => {
  it.each(SINGULAR)('%s says the singular for one', (key, one, other) => {
    expect([at(en, `${key}_one`), at(en, `${key}_other`)]).toEqual([one, other]);
  });

  it('builds the singular and the plural from the count', async () => {
    expect(i18n.t('match.share.goals', { count: 1 })).toBe('1 goal');
    expect(i18n.t('match.share.goals', { count: 2 })).toBe('2 goals');
    expect(i18n.t('community.post.likeA11y', { count: 1 })).toBe('Like, 1 like');
    expect(i18n.t('match.motm.shared', { count: 1 })).toBe('Shared between 1 player');
  });

  it('the Greek one-forms say one person or thing', () => {
    for (const [key] of SINGULAR) {
      expect({ key, greek: at(el, `${key}_one`) }).toEqual({ key, greek: expect.not.stringMatching(/παίκτες|παίκτη\b/) });
    }
  });

  it('leaves the push lines the server also stores for CLEAN-NAMES', () => {
    for (const key of LEFT_FOR_CLEAN_NAMES) expect(at(en, key)).toMatch(/players|minutes/);
  });
});
