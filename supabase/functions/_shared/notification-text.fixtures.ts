// N4c-1a: one notification per converted type, as its writer stores it
// (option (b): today's English in title and body, plus the values and the
// "words": "values" marker), with the words each language must build. The
// English is the writer's exact sentence for these values: the same values
// and sentences are in supabase/tests/notification-values.test.sql. Used by
// the Deno tests here and the app's Jest cross-check
// (tests/notification-words/cross-check.test.ts), so the inbox and the pushes
// can't say different things.
export type Fixture = {
  name: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  en: { title: string; body: string };
  el: { title: string; body: string };
};

const NBSP = String.fromCharCode(0xa0);

export const FIXTURES: Fixture[] = [
  {
    name: 'premium_ended',
    type: 'premium_ended',
    title: 'Premium ended',
    body: 'Renew within 7 days to keep playing in Kato League, Winter Cup',
    data: { words: 'values', competitions: 'Kato League, Winter Cup' },
    en: { title: 'Premium ended', body: 'Renew within 7 days to keep playing in Kato League, Winter Cup' },
    el: {
      title: 'Το Premium σου έληξε',
      body: 'Ανανέωσε μέσα σε 7 ημέρες για να συνεχίσεις να παίζεις σε: Kato League, Winter Cup',
    },
  },
  {
    name: 'competition_not_premium, league',
    type: 'competition_not_premium',
    title: 'Forfeit: not enough Premium players',
    body: "Bibs didn't have 5 players with Premium at kickoff, so Non-bibs win by forfeit.",
    data: { words: 'values', matchId: 'm1', variant: 'league', short_side: 'Bibs', other_side: 'Non-bibs', players_needed: 5 },
    en: {
      title: 'Forfeit: not enough Premium players',
      body: "Bibs didn't have 5 players with Premium at kickoff, so Non-bibs win by forfeit.",
    },
    el: {
      title: 'Άνευ αγώνα: δεν φτάνουν οι παίκτες με Premium',
      body: 'Η ομάδα Bibs δεν είχε 5 παίκτες με Premium στην έναρξη του αγώνα, οπότε η ομάδα Non-bibs κερδίζει άνευ αγώνα.',
    },
  },
  {
    // English keeps today's "1 players" (follow-up: fix it); the Greek is singular.
    name: 'competition_not_premium, league, one player needed',
    type: 'competition_not_premium',
    title: 'Forfeit: not enough Premium players',
    body: "Bibs didn't have 1 players with Premium at kickoff, so Non-bibs win by forfeit.",
    data: { words: 'values', matchId: 'm1', variant: 'league', short_side: 'Bibs', other_side: 'Non-bibs', players_needed: 1 },
    en: {
      title: 'Forfeit: not enough Premium players',
      body: "Bibs didn't have 1 players with Premium at kickoff, so Non-bibs win by forfeit.",
    },
    el: {
      title: 'Άνευ αγώνα: δεν φτάνουν οι παίκτες με Premium',
      body: 'Η ομάδα Bibs δεν είχε 1 παίκτη με Premium στην έναρξη του αγώνα, οπότε η ομάδα Non-bibs κερδίζει άνευ αγώνα.',
    },
  },
  {
    name: 'competition_not_premium, tournament, one side short',
    type: 'competition_not_premium',
    title: 'Not enough Premium players',
    body: "Non-bibs didn't have 5 players with Premium at kickoff. The organiser will set the result.",
    data: {
      words: 'values',
      matchId: 'm2',
      tournamentId: 't1',
      variant: 'tournament_one_short',
      short_side: 'Non-bibs',
      other_side: 'Bibs',
      players_needed: 5,
    },
    en: {
      title: 'Not enough Premium players',
      body: "Non-bibs didn't have 5 players with Premium at kickoff. The organiser will set the result.",
    },
    el: {
      title: 'Δεν φτάνουν οι παίκτες με Premium',
      body: 'Η ομάδα Non-bibs δεν είχε 5 παίκτες με Premium στην έναρξη του αγώνα. Το αποτέλεσμα θα το ορίσει η διοργάνωση.',
    },
  },
  {
    name: 'competition_not_premium, tournament, both short',
    type: 'competition_not_premium',
    title: 'Not enough Premium players',
    body: 'Neither team had enough players with Premium at kickoff. The organiser will set the result.',
    data: { words: 'values', matchId: 'm3', tournamentId: 't1', variant: 'tournament_both_short', players_needed: 5 },
    en: {
      title: 'Not enough Premium players',
      body: 'Neither team had enough players with Premium at kickoff. The organiser will set the result.',
    },
    el: {
      title: 'Δεν φτάνουν οι παίκτες με Premium',
      body: 'Καμία ομάδα δεν είχε αρκετούς παίκτες με Premium στην έναρξη του αγώνα. Το αποτέλεσμα θα το ορίσει η διοργάνωση.',
    },
  },
  {
    name: 'match_score_rejected',
    type: 'match_score_rejected',
    title: 'Your score was rejected',
    body: 'Check it and fix it.',
    data: { words: 'values', matchId: 'm4' },
    en: { title: 'Your score was rejected', body: 'Check it and fix it.' },
    el: { title: 'Το σκορ σου απορρίφθηκε', body: 'Έλεγξέ το και διόρθωσέ το.' },
  },
  {
    // "Sep", as Postgres's to_char writes it (not Intl's "Sept").
    name: 'booking_invite_declined',
    type: 'booking_invite_declined',
    title: 'Game invite',
    body: 'Maria declined your game invite for Sat 5 Sep at 20:00.',
    data: { words: 'values', inviteId: 'i1', bookingId: 'b1', profileId: 'p1', name: 'Maria', day: '2026-09-05', time: '20:00' },
    en: { title: 'Game invite', body: 'Maria declined your game invite for Sat 5 Sep at 20:00.' },
    el: { title: 'Πρόσκληση σε αγώνα', body: 'Maria απέρριψε την πρόσκληση για τον αγώνα σου, Σάβ 5 Σεπ στις 20:00.' },
  },
  {
    // A day is a Cyprus date already: Sunday 6 December, whatever the server's clock.
    name: 'booking_invite_declined, December',
    type: 'booking_invite_declined',
    title: 'Game invite',
    body: 'Maria declined your game invite for Sun 6 Dec at 00:00.',
    data: { words: 'values', name: 'Maria', day: '2026-12-06', time: '00:00' },
    en: { title: 'Game invite', body: 'Maria declined your game invite for Sun 6 Dec at 00:00.' },
    el: { title: 'Πρόσκληση σε αγώνα', body: 'Maria απέρριψε την πρόσκληση για τον αγώνα σου, Κυρ 6 Δεκ στις 00:00.' },
  },
  {
    name: 'credit_released',
    type: 'credit_released',
    title: 'Credit released',
    body: 'Your €1234.50 credit at Kato Park can be used again.',
    data: {
      words: 'values',
      venueId: 'v1',
      creditPurchaseId: 'c1',
      amountCents: 123450,
      amount_cents: 123450,
      venue: 'Kato Park',
    },
    en: { title: 'Credit released', body: 'Your €1234.50 credit at Kato Park can be used again.' },
    el: {
      title: 'Πίστωση ξανά διαθέσιμη',
      body: `Μπορείς να χρησιμοποιήσεις ξανά την πίστωση 1.234,50${NBSP}€ στο Kato Park.`,
    },
  },
  {
    name: 'credit_released, small amount',
    type: 'credit_released',
    title: 'Credit released',
    body: 'Your €6.45 credit at Kato Park can be used again.',
    data: { words: 'values', amount_cents: 645, venue: 'Kato Park' },
    en: { title: 'Credit released', body: 'Your €6.45 credit at Kato Park can be used again.' },
    el: { title: 'Πίστωση ξανά διαθέσιμη', body: `Μπορείς να χρησιμοποιήσεις ξανά την πίστωση 6,45${NBSP}€ στο Kato Park.` },
  },
  {
    // Decision 12, option (b): no words for the variant → the stored English.
    name: 'unknown variant',
    type: 'competition_not_premium',
    title: 'Not enough Premium players',
    body: 'Some English the server stored.',
    data: { words: 'values', variant: 'double_loss', short_side: 'Bibs', players_needed: 5 },
    en: { title: 'Not enough Premium players', body: 'Some English the server stored.' },
    el: { title: 'Not enough Premium players', body: 'Some English the server stored.' },
  },
  {
    // Decision 12, option (b): a type with no push words → the stored English.
    name: 'unknown type with the marker',
    type: 'team_captain',
    title: "You're captain",
    body: "You're now captain of Bibs.",
    data: { words: 'values', team: 'Bibs' },
    en: { title: "You're captain", body: "You're now captain of Bibs." },
    el: { title: "You're captain", body: "You're now captain of Bibs." },
  },
  {
    // Old style (no marker): the stored text, even for a converted type.
    name: 'old style',
    type: 'match_score_rejected',
    title: 'Your score was rejected',
    body: 'Check it and fix it.',
    data: { matchId: 'm5' },
    en: { title: 'Your score was rejected', body: 'Check it and fix it.' },
    el: { title: 'Your score was rejected', body: 'Check it and fix it.' },
  },
];
