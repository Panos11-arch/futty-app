// N4b-3b: the profiles, messages, Futty AI and friends words from lib/, on a
// Greek phone. Names stay as the server sends them. Every word is read when
// it's shown, never fixed when a file loads, so a language change while the
// app is open shows at once. The values Edit profile saves stay English.
// English is pinned by each file's own tests.
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));
jest.mock('react-native-view-shot', () => ({ captureRef: jest.fn(() => Promise.reject(new Error('no view'))) }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));

/* eslint-disable import/first */
import { unreadLabel } from '@/components/messages/unread-badge';
import { describeAvatarSaveError } from '@/lib/avatar-builder';
import { avatarIllustrationLabel } from '@/lib/avatar-illustrations';
import {
  facialHairLabel,
  hairColourLabel,
  hairLabel,
  KIT_PATTERNS,
  patternLabel,
  PLAYER_FACIAL_HAIR,
  PLAYER_HAIR_COLOURS,
  PLAYER_HAIR_STYLES,
  PLAYER_SKIN_TONES,
  skinLabel,
} from '@/lib/avatar-player';
import { describeFriendError, friendAction, friendSubtitle, messageLabel } from '@/lib/friends';
import { actionButtons, aiErrorLine, chatDateLabel, quickReplies, sentLabel, startedLabel, supportMailto } from '@/lib/futty-ai';
import { i18n } from '@/lib/i18n';
import { datePillLabel, describeMessageError, refusalLine, tickLabel, tooLongLine } from '@/lib/messages';
import {
  cardLevelLabel,
  CITIES,
  cityLabel,
  FEET,
  footLabel,
  memberSinceLabel,
  POSITIONS,
  positionLabel,
} from '@/lib/player-card';
import { shareFailed } from '@/lib/player-card-share';
import { cardLoadFailed, friendsLoadFailed } from '@/lib/use-friends';

import { EL, EN, GROUPS } from './greek-check';
/* eslint-enable import/first */

beforeEach(async () => {
  await i18n.changeLanguage('el');
});

afterAll(async () => {
  await i18n.changeLanguage('en');
});

describe('friends in Greek', () => {
  it('every refusal is one Greek line', () => {
    const codes = ['player_not_found', 'blocked', 'already_friends', 'already_requested', 'request_incoming', 'request_not_found', 'not_friends', 'too_young', 'other'];
    expect(codes.map((message) => describeFriendError({ message }))).toEqual([
      'Το προφίλ δεν βρέθηκε.',
      'Δεν μπορείς να προσθέσεις αυτό το προφίλ.',
      'Είστε ήδη φίλοι.',
      'Το αίτημα έχει ήδη σταλεί.',
      'Σου έχει ήδη στείλει αίτημα. Αποδέξου το.',
      'Το αίτημα δεν υπάρχει πια. Σύρε για ανανέωση.',
      'Δεν είστε πια φίλοι.',
      'Ο λογαριασμός σου δεν μπορεί να το κάνει ακόμα.',
      'Κάτι πήγε στραβά. Δοκίμασε ξανά.',
    ]);
    expect(describeFriendError({ message: 'age_pair_refused' })).toBe(describeFriendError({ message: 'blocked' }));
  });

  it('the friend button, Message and the level', () => {
    expect((['none', 'requested', 'incoming', 'friends'] as const).map((s) => friendAction(s)?.label)).toEqual([
      'Αίτημα φιλίας',
      'Στάλθηκε αίτημα',
      'Αποδοχή',
      'Φίλοι',
    ]);
    expect(friendAction('self')).toBeNull();
    expect(messageLabel('Ben')).toBe('Μήνυμα: Ben');
    expect(messageLabel(null)).toBe('Μήνυμα');
    expect(friendSubtitle({ level: 6.4 })).toMatch(/^Επίπεδο 6[,.]4$/);
    expect(friendsLoadFailed()).toBe('Δεν ήταν δυνατή η φόρτωση των φίλων.');
    expect(cardLoadFailed()).toBe('Δεν ήταν δυνατή η φόρτωση αυτής της κάρτας.');
  });
});

describe('messages in Greek', () => {
  it('every refusal, the too-long line and the blocked line', () => {
    expect(describeMessageError({ message: 'blocked' })).toBe('Δεν μπορείς να στείλεις μήνυμα σε αυτό το προφίλ.');
    expect(describeMessageError({ message: 'not_friends' })).toBe('Στείλε αίτημα φιλίας για να στείλεις μήνυμα.');
    expect(describeMessageError({ message: 'teams_not_in_league' })).toBe('Μόνο αρχηγοί στο ίδιο πρωτάθλημα στέλνουν μηνύματα.');
    expect(describeMessageError({ message: 'rate_limited' })).toBe('Πάρα πολλά μηνύματα. Δοκίμασε ξανά σε ένα λεπτό.');
    expect(describeMessageError(null)).toBe('Κάτι πήγε στραβά. Δοκίμασε ξανά.');
    expect(tooLongLine()).toBe('Μέχρι 1000 χαρακτήρες.');
    expect(describeMessageError({ message: 'message_too_long' })).toBe(tooLongLine());
    expect(refusalLine('blocked', true)).toBe('Έχεις αποκλείσει αυτό το προφίλ. Πάτα «Άρση αποκλεισμού» για μηνύματα.');
  });

  it('ticks, the date pill and the unread count (Greek plurals)', () => {
    expect((['sending', 'failed', 'sent', 'delivered', 'read'] as const).map(tickLabel)).toEqual([
      'Αποστέλλεται',
      'Δεν στάλθηκε',
      'Στάλθηκε',
      'Παραδόθηκε',
      'Διαβάστηκε',
    ]);
    const now = new Date('2026-12-08T10:00:00Z');
    expect(datePillLabel('2026-12-08T08:00:00Z', now)).toBe('Σήμερα');
    expect(datePillLabel('2026-12-07T08:00:00Z', now)).toBe('Χθες');
    expect(unreadLabel(1)).toBe('1 αδιάβαστο');
    expect(unreadLabel(3)).toBe('3 αδιάβαστα');
    expect(unreadLabel(0)).toBeNull();
  });
});

describe('Futty AI in Greek', () => {
  it('the quick replies send the Greek words shown; their ids (testIDs) stay', () => {
    expect(quickReplies()).toEqual([
      { id: 'book-a-pitch', text: 'Κλείσε γήπεδο' },
      { id: 'cancel-a-booking', text: 'Ακύρωσε κράτηση' },
      { id: 'how-do-payments-work', text: 'Πώς γίνονται οι πληρωμές;' },
      { id: 'premium', text: 'Premium' },
    ]);
  });

  it('the action buttons, the errors and the times', () => {
    expect(actionButtons(['book', 'contact_support']).map((a) => a.label)).toEqual(['Κλείσε γήπεδο', 'Email στην υποστήριξη']);
    expect(actionButtons(['book'])[0].href).toBe('/book');
    expect(aiErrorLine(429, null)).toBe('Πάρα πολλά μηνύματα. Δοκίμασε ξανά αργότερα.');
    expect(aiErrorLine(400, 'too_many_photos')).toBe('Έως 3 φωτογραφίες ανά μήνυμα.');
    expect(aiErrorLine(null, null)).toBe('Δεν ήταν δυνατή η σύνδεση με την Τίνα. Δοκίμασε ξανά.');
    // 17:53 in Cyprus (UTC+2 in November).
    expect(startedLabel('2026-11-20T15:53:00Z')).toBe('Ξεκίνησε 20 Νοε στις 17:53');
    const now = new Date('2026-11-20T16:00:00Z');
    expect(sentLabel('2026-11-20T15:59:40Z', now)).toBe('Στάλθηκε · Μόλις τώρα');
    expect(sentLabel('2026-11-20T15:55:00Z', now)).toBe('Στάλθηκε · πριν από 5 λεπ.');
    expect(sentLabel('2026-11-20T14:00:00Z', now)).toBe('Στάλθηκε · 16:00');
    expect(chatDateLabel('2026-11-20T15:53:00Z', now)).toBe('20 Νοε');
  });

  it('the support email stays English on a Greek phone (support reads English)', () => {
    const url = supportMailto('Κράτηση', [
      { id: '1', role: 'user', body: 'Γεια', actions: [], photo_paths: ['a.jpg', 'b.jpg'], created_at: '2026-11-20T15:53:00Z' },
      { id: '2', role: 'assistant', body: 'Γεια σου', actions: [], photo_paths: [], created_at: '2026-11-20T15:54:00Z' },
    ]);
    const params = new URLSearchParams(url.split('?')[1]);
    expect(params.get('subject')).toBe('Tina: Κράτηση');
    expect(params.get('body')).toBe('Me: Γεια\n[2 photos]\n\nTina: Γεια σου');
  });
});

describe('the player card in Greek', () => {
  it('position, foot and city show in Greek; the saved values stay English', () => {
    expect(POSITIONS).toEqual(['Goalkeeper', 'Defender', 'Midfielder', 'Forward']);
    expect(FEET).toEqual(['Left', 'Right', 'Both']);
    expect(CITIES).toEqual(['Nicosia', 'Limassol', 'Larnaca', 'Paphos']);
    expect(POSITIONS.map(positionLabel)).toEqual(['Τέρμα', 'Άμυνα', 'Κέντρο', 'Επίθεση']);
    expect(FEET.map(footLabel)).toEqual(['Αριστερό', 'Δεξί', 'Και τα δύο']);
    expect(CITIES.map(cityLabel)).toEqual(['Λευκωσία', 'Λεμεσός', 'Λάρνακα', 'Πάφος']);
    // A value the app doesn't know (an old one, a town) shows as it is.
    expect(positionLabel('Striker')).toBe('Striker');
    expect(cityLabel('Ayia Napa')).toBe('Ayia Napa');
    // A town from the venues data has Greek (city names, 14 December).
    expect(cityLabel('Paralimni')).toBe('Παραλίμνι');
  });

  it('member since: the month in the form that follows «Μέλος από», never the plain name', () => {
    expect(memberSinceLabel('2026-11-25')).toBe('Νοέμβριο 2026');
    expect(memberSinceLabel('2026-05-01')).toBe('Μάιο 2026');
    const months = Array.from({ length: 12 }, (_, i) => memberSinceLabel(`2026-${String(i + 1).padStart(2, '0')}-01`));
    // The accusative of every Greek month ends in -ο, never the nominative -ος.
    for (const label of months) expect(label).toMatch(/^[Α-ΩΆ-Ώ][α-ωά-ώ]+ο 2026$/);
    expect(memberSinceLabel(null)).toBeNull();
    expect(cardLevelLabel(4.3)).toMatch(/^Επίπεδο 4[,.]3$/);
    expect(cardLevelLabel(null)).toBeNull();
    expect(shareFailed()).toBe('Δεν ήταν δυνατή η κοινοποίηση της κάρτας σου. Δοκίμασε ξανά.');
  });
});

describe('the avatar builder in Greek', () => {
  it('every choice has one short, different Greek name', () => {
    for (const [label, list] of [
      [skinLabel, PLAYER_SKIN_TONES],
      [hairLabel, PLAYER_HAIR_STYLES],
      [hairColourLabel, PLAYER_HAIR_COLOURS],
      [facialHairLabel, PLAYER_FACIAL_HAIR],
      [patternLabel, KIT_PATTERNS],
    ] as [(v: string) => string, readonly string[]][]) {
      const names = list.map(label);
      expect(new Set(names).size).toBe(names.length);
      for (const name of names) {
        expect(name).toMatch(/[Α-Ωα-ωά-ώ]|^Premium$/);
        expect(name.split(' ').length).toBeLessThanOrEqual(3);
      }
    }
  });

  it('the 18+ line names the Greek "None" choice; a server code stays as sent', () => {
    expect(facialHairLabel('none')).toBe('Κανένα');
    expect(describeAvatarSaveError('avatar_facial_hair_adults_only')).toBe('Τα γένια είναι μόνο για 18+. Διάλεξε «Κανένα» και αποθήκευσε.');
    expect(describeAvatarSaveError('oops')).toBe('Δεν ήταν δυνατή η αποθήκευση του άβαταρ σου: oops');
    expect(avatarIllustrationLabel('avatar-07')).toBe('Άβαταρ 7');
  });
});

describe('a language change while the app is open', () => {
  it('shows at once, without reloading a file', async () => {
    await i18n.changeLanguage('en');
    expect(quickReplies()[0].text).toBe('Book a pitch');
    expect(positionLabel('Defender')).toBe('Defender');
    expect(memberSinceLabel('2026-11-25')).toBe('November 2026');
    await i18n.changeLanguage('el');
    expect(quickReplies()[0].text).toBe('Κλείσε γήπεδο');
    expect(positionLabel('Defender')).toBe('Άμυνα');
    expect(memberSinceLabel('2026-11-25')).toBe('Νοέμβριο 2026');
  });
});

describe('the Greek of this step assumes no man (Panos, 8 December)', () => {
  // Plurals (φίλοι, συμπαίκτες, παίκτες) are fine; a singular about a person
  // that is masculine is not, nor «ο/η» or «του/της» about a person.
  const MASCULINE = [
    /\bο φίλος\b/,
    /φίλος σου/,
    /\bφίλου\b/,
    /ένας συμπαίκτης/,
    /\bσυμπαίκτη(ς)?\b/,
    /\bπαίκτη(ς)?\b/,
    /\bο\/η\b/i,
    /\bτου\/της\b/,
    /Αμυντικός|Επιθετικός|Μέσος/,
    /Αγαπημένος/,
    // «/ή» makes it neutral: «Αναπληρωματικός/ή» is fine (Dimitris, 8 December).
    /(οποιοσδήποτε|αναπληρωματικός|αναπληρωματικό(?!ς))(?!\/ή)/i,
  ];
  const ours = Object.keys(EL).filter((key) => GROUPS.some((g) => key.startsWith(`${g}.`)));

  it.each(MASCULINE.map(String))('no line matches %s', (pattern) => {
    const re = MASCULINE.find((p) => String(p) === pattern)!;
    expect(ours.filter((key) => re.test(EL[key])).map((key) => `${key}: ${EL[key]}`)).toEqual([]);
  });

  // 8 December: «Δεν ήταν δυνατή η φόρτωση …» for a load error and
  // «Δεν ήταν δυνατή η …» for any other "couldn't", never «… δεν φόρτωσε».
  it('load and “couldn’t” errors use «Δεν ήταν δυνατή η …»', () => {
    const old = /δεν φόρτωσ|δεν αποθηκεύτηκ|δεν κοινοποιήθηκ|δεν ενημερώθηκ|^Δεν στάλθηκε\. Δοκίμασε/i;
    expect(ours.filter((key) => old.test(EL[key])).map((key) => `${key}: ${EL[key]}`)).toEqual([]);
    expect(EL['profile.loadFailed']).toBe('Δεν ήταν δυνατή η φόρτωση του προφίλ σου.');
    expect(EL['profile.roles.substitute']).toBe('Αναπληρωματικός/ή');
  });

  it('a button named in a sentence is in «» quotes', () => {
    expect(EL['messages.errors.youBlocked']).toContain('«Άρση αποκλεισμού»');
    expect(EL['profile.avatar.facialHairAdults']).toContain('«Κανένα»');
  });

  it('this step adds every word in both languages', () => {
    expect(ours.length).toBeGreaterThan(250);
    expect(ours.filter((key) => !(key in EN))).toEqual([]);
  });
});
