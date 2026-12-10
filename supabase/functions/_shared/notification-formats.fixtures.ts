// N4c-FMT: every push word that shows a game format ({format}), with values as
// its writer stores them and the body each language builds around the format's
// words. Used by the Deno tests here and the app's Jest test
// (tests/notification-words/formats.test.ts), so the inbox and the pushes show
// the same «5x5». The English is word for word what the writer stores today.
export type FormatCase = {
  key: string;
  type: string;
  /** The value name the writer stores the format under. */
  name: 'format' | 'format_code';
  data: Record<string, unknown>;
  en: (format: string) => string;
  el: (format: string) => string;
};

const SQUAD = { words: 'values', name: 'M', team: 'Bibs', venue: 'V', kickoff_weekday: '2026-12-12', time: '18:00' };
const SEARCH = { words: 'values', venue: 'K', notice_longdate: '2026-12-05', time: '20:00' };
const MATCHED = { words: 'values', team: 'Bibs', opponent: 'Pano FC', venue: 'K', game_weekday: '2026-12-05', time: '20:00' };
const STAFF = { words: 'values', notice_longdate: '2026-12-05', time: '20:00' };
const PREMIUM_EL ='Απόκτησε Futty Premium για να έχεις δικαίωμα συμμετοχής.';

export const FORMAT_CASES: FormatCase[] = [
  {
    key: 'push.squad_post.players_position.body',
    type: 'squad_post',
    name: 'format_code',
    data: { ...SQUAD, variant: 'players_position', position_code: 'Goalkeeper' },
    en: (f) => `M needs a Goalkeeper — ${f} at V, Sat 18:00`,
    el: (f) => `M ψάχνει άτομο για τέρμα — ${f} στο V, Σάβ 18:00`,
  },
  {
    key: 'push.squad_post.players.body',
    type: 'squad_post',
    name: 'format_code',
    data: { ...SQUAD, variant: 'players' },
    en: (f) => `M needs players — ${f} at V, Sat 18:00`,
    el: (f) => `M ψάχνει παίκτες — ${f} στο V, Σάβ 18:00`,
  },
  {
    key: 'push.squad_post.opposition_level.body',
    type: 'squad_post',
    name: 'format_code',
    data: { ...SQUAD, variant: 'opposition_level', level_code: 'Gold' },
    en: (f) => `Bibs is looking for a Gold-level opponent — ${f} at V, Sat 18:00`,
    el: (f) => `Η ομάδα Bibs ψάχνει αντίπαλη ομάδα επιπέδου Gold — ${f} στο V, Σάβ 18:00`,
  },
  {
    key: 'push.squad_post.opposition.body',
    type: 'squad_post',
    name: 'format_code',
    data: { ...SQUAD, variant: 'opposition' },
    en: (f) => `Bibs wants a match — ${f} at V, Sat 18:00`,
    el: (f) => `Η ομάδα Bibs θέλει αγώνα — ${f} στο V, Σάβ 18:00`,
  },
  {
    key: 'push.team_of_the_week.body',
    type: 'team_of_the_week',
    name: 'format_code',
    data: { words: 'values', area: 'Kato' },
    en: (f) => `You're in the Kato ${f} Team of the Week.`,
    el: (f) => `Μπήκες στην Ομάδα της εβδομάδας: Kato, ${f}.`,
  },
  {
    key: 'push.team_of_the_week.all_cyprus.body',
    type: 'team_of_the_week',
    name: 'format_code',
    data: { words: 'values', variant: 'all_cyprus', area: 'All Cyprus' },
    en: (f) => `You're in the All Cyprus ${f} Team of the Week.`,
    el: (f) => `Μπήκες στην Ομάδα της εβδομάδας: Όλη η Κύπρος, ${f}.`,
  },
  {
    key: 'push.premium_offers.body',
    type: 'premium_offers',
    name: 'format_code',
    data: { words: 'values', area: 'Kato', rating_tenths: 75 },
    en: (f) => `You'd have made the Kato ${f} Team of the Week (7.5). Get Futty Premium to be eligible.`,
    el: (f) => `Θα είχες μπει στην Ομάδα της εβδομάδας: Kato, ${f} (7,5). ${PREMIUM_EL}`,
  },
  {
    key: 'push.premium_offers.all_cyprus.body',
    type: 'premium_offers',
    name: 'format_code',
    data: { words: 'values', variant: 'all_cyprus', area: 'All Cyprus', rating_tenths: 100 },
    en: (f) => `You'd have made the All Cyprus ${f} Team of the Week (10.0). Get Futty Premium to be eligible.`,
    el: (f) => `Θα είχες μπει στην Ομάδα της εβδομάδας: Όλη η Κύπρος, ${f} (10,0). ${PREMIUM_EL}`,
  },
  {
    key: 'push.saved_search_match.squad_post.body',
    type: 'saved_search_match',
    name: 'format',
    data: { ...SEARCH, variant: 'squad_post' },
    en: (f) => `K, Saturday 5 December at 20:00: ${f}.`,
    el: (f) => `K, Σάββατο 5 Δεκεμβρίου στις 20:00: ${f}.`,
  },
  {
    key: 'push.saved_search_match.slot.body_one',
    type: 'saved_search_match',
    name: 'format',
    data: { ...SEARCH, variant: 'slot', minutes: 1 },
    en: (f) => `K, Saturday 5 December at 20:00: ${f} for 1 minutes.`,
    el: (f) => `K, Σάββατο 5 Δεκεμβρίου στις 20:00: ${f} για 1 λεπτό.`,
  },
  {
    key: 'push.saved_search_match.slot.body_other',
    type: 'saved_search_match',
    name: 'format',
    data: { ...SEARCH, variant: 'slot', minutes: 90 },
    en: (f) => `K, Saturday 5 December at 20:00: ${f} for 90 minutes.`,
    el: (f) => `K, Σάββατο 5 Δεκεμβρίου στις 20:00: ${f} για 90 λεπτά.`,
  },
  // N4c-1e: notify-opposition-matched stores squad_posts.format as format.
  {
    key: 'push.match_payment_due.team_playing_pay.body',
    type: 'match_payment_due',
    name: 'format',
    data: { ...MATCHED, variant: 'team_playing_pay' },
    en: (f) => `Bibs vs Pano FC — ${f} at K, Sat 20:00. Pay your share to lock in the match.`,
    el: (f) => `Bibs – Pano FC: ${f} στο K, Σάβ 20:00. Πλήρωσε το μερίδιό σου για να κλειδώσει ο αγώνας.`,
  },
  {
    key: 'push.match_payment_due.team_playing.body',
    type: 'match_payment_due',
    name: 'format',
    data: { ...MATCHED, variant: 'team_playing' },
    en: (f) => `Bibs vs Pano FC — ${f} at K, Sat 20:00. It's on!`,
    el: (f) => `Bibs – Pano FC: ${f} στο K, Σάβ 20:00. Ο αγώνας γίνεται!`,
  },
  // N4c-1f: venue_notifications_tick stores venue_bookings.format as format.
  {
    key: 'push.venue_new_booking.body',
    type: 'venue_new_booking',
    name: 'format',
    data: { ...STAFF, pitch_list_clause: 'some', pitch_names: 'Pitch 1', booker: 'Maria K' },
    en: (f) => `Saturday 5 December at 20:00, Pitch 1: ${f}, booked by Maria K.`,
    el: (f) => `Σάββατο 5 Δεκεμβρίου στις 20:00, Pitch 1: ${f}, κράτηση από Maria K.`,
  },
  {
    key: 'push.venue_booking_cancelled.body',
    type: 'venue_booking_cancelled',
    name: 'format',
    data: { ...STAFF, name: 'Maria K' },
    en: (f) => `Maria K cancelled Saturday 5 December at 20:00 (${f}). The slot is free again.`,
    el: (f) => `Maria K ακύρωσε την κράτηση Σάββατο 5 Δεκεμβρίου στις 20:00 (${f}). Η ώρα είναι ξανά ελεύθερη.`,
  },
];

/** Each stored format, as the writers store it, with its English and Greek words. */
export const FORMAT_WORDS: [stored: string, en: string, el: string][] = [
  ['5-a-side', '5-a-side', '5x5'],
  ['6-a-side', '6-a-side', '6x6'],
  ['7-a-side', '7-a-side', '7x7'],
  ['9-a-side', '9-a-side', '9x9'],
  ['11-a-side', '11-a-side', '11x11'],
];

/** Values that aren't a game format Futty has words for: shown exactly as stored. */
export const NOT_FORMATS: unknown[] = ['8-a-side', '12', 'f', 'Futsal', '5-a-side-plus', '5x5', ' 5', ''];
