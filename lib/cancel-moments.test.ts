import { i18n } from '@/lib/i18n';

import { cancelTimeline, durationWords, exampleMoments, leftLabel, momentLabel, type MomentsData } from './cancel-moments';

// Spec 13 "Venue cancellation policy", worked example 1: a €6.45 share by
// card at a venue with a 12-hour cutoff, paid at 17:42 for a game tomorrow at
// 18:00 (Cyprus, UTC+2 in December). The server says: free until 18:42, then
// €0.50 kept and €5.95 back to the card until 06:00, then nothing.
const KICKOFF = '2026-12-09T16:00:00Z'; // Wed 9 Dec, 18:00 in Cyprus
const MOMENTS: MomentsData = {
  free_until: '2026-12-08T16:42:00Z', // 18:42 today
  fee_until: '2026-12-09T04:00:00Z', // 06:00 tomorrow
  fee_cents: 50,
  card_back_cents: 595,
  credit_back_cents: 0,
};
const at = (iso: string) => new Date(iso);

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('cancelTimeline', () => {
  it('in the free hour: the three moments and kickoff, "Now" on the free one with the time left', () => {
    const rows = cancelTimeline(MOMENTS, KICKOFF, at('2026-12-08T15:42:00Z'));
    expect(rows.map((r) => r.title)).toEqual([
      'Free cancel until 18:42',
      '€0.50 fee until tomorrow, 06:00',
      'No refund after tomorrow, 06:00',
      'Kickoff tomorrow, 18:00',
    ]);
    expect(rows[0]).toMatchObject({ key: 'free', current: true, left: '1 hour left' });
    expect(rows[1]).toMatchObject({ key: 'fee', current: false, left: null, details: ['€5.95 back to your card'] });
    expect(rows[2].current).toBe(false);
    expect(rows[3].current).toBe(false);
  });

  it('window 2: the free hour is gone, the fee is now, with the time left until the cutoff', () => {
    const rows = cancelTimeline(MOMENTS, KICKOFF, at('2026-12-08T20:00:00Z'));
    expect(rows.map((r) => r.key)).toEqual(['fee', 'none', 'kickoff']);
    expect(rows[0]).toMatchObject({ current: true, left: '8 hours left', details: ['€5.95 back to your card'] });
  });

  it('exactly at the cutoff is still window 2 (worked example 7)', () => {
    const rows = cancelTimeline(MOMENTS, KICKOFF, at(MOMENTS.fee_until));
    expect(rows[0]).toMatchObject({ key: 'fee', current: true });
  });

  it('after the cutoff: only "No refund" (now) and kickoff', () => {
    const rows = cancelTimeline(MOMENTS, KICKOFF, at('2026-12-09T04:01:00Z'));
    expect(rows.map((r) => r.key)).toEqual(['none', 'kickoff']);
    expect(rows[0]).toMatchObject({ title: 'No refund after 06:00', current: true, left: null });
    expect(rows[1].title).toBe('Kickoff 18:00');
  });

  // Bug hunt 1a, bug 8: checkout said "free until 01:06" from when it
  // opened, the booking "01:11" from the payment. Before paying it says the
  // rule's duration instead, counted from the payment.
  it('before paying (checkout): "Free cancel for 1 hour after paying", no clock time and no countdown', () => {
    const rows = cancelTimeline(MOMENTS, KICKOFF, at('2026-12-08T15:47:00Z'), { freeMinutes: 60 });
    expect(rows[0]).toMatchObject({ key: 'free', title: 'Free cancel for 1 hour after paying', current: true, left: null });
    expect(rows[1].title).toBe('€0.50 fee until tomorrow, 06:00');
  });

  it('before paying, in Greek: «Δωρεάν ακύρωση για 1 ώρα μετά την πληρωμή»', async () => {
    await i18n.changeLanguage('el');
    const rows = cancelTimeline(MOMENTS, KICKOFF, at('2026-12-08T15:47:00Z'), { freeMinutes: 60 });
    expect(rows[0].title).toBe('Δωρεάν ακύρωση για 1 ώρα μετά την πληρωμή');
  });

  it('before paying, when the free time runs to the cutoff: the cutoff\'s fixed time', () => {
    const capped = { ...MOMENTS, free_until: MOMENTS.fee_until };
    const rows = cancelTimeline(capped, KICKOFF, at('2026-12-09T03:30:00Z'), { freeMinutes: 60 });
    expect(rows[0]).toMatchObject({ key: 'free', title: 'Free cancel until 06:00', left: '30 minutes left' });
  });

  it('no free hour (booked inside the cutoff, worked example 6): no free line', () => {
    const rows = cancelTimeline({ ...MOMENTS, free_until: null }, KICKOFF, at('2026-12-09T05:00:00Z'));
    expect(rows.map((r) => r.key)).toEqual(['none', 'kickoff']);
  });

  it('a free hour that ends at the cutoff has no fee window', () => {
    const rows = cancelTimeline({ ...MOMENTS, free_until: MOMENTS.fee_until }, KICKOFF, at('2026-12-09T03:30:00Z'));
    expect(rows.map((r) => r.key)).toEqual(['free', 'none', 'kickoff']);
  });

  it('credit that paid goes back to the credit (worked example 3: €0.95 card, €5.00 credit)', () => {
    const rows = cancelTimeline({ ...MOMENTS, card_back_cents: 95, credit_back_cents: 500 }, KICKOFF, at('2026-12-08T20:00:00Z'));
    expect(rows[0].details).toEqual(['€0.95 back to your card', '€5.00 back to your credit']);
  });

  // Bug hunt 15 December, bug 3 (spec 13 example 14): cash not paid yet,
  // so only the card fee is at stake: it's kept, nothing comes back.
  it('cash: the card fee is kept, nothing back, never "the rest handed back"', () => {
    const rows = cancelTimeline({ ...MOMENTS, fee_cents: 45, card_back_cents: 0 }, KICKOFF, at('2026-12-08T20:00:00Z'), { back: 'cash' });
    expect(rows[0].title).toBe('€0.45 fee until tomorrow, 06:00');
    expect(rows[0].details).toEqual(["Cash: the €0.45 you paid by card is kept. You haven't paid the cash yet, so nothing else is charged."]);
  });

  it('cash with nothing paid by card (Premium): nothing is charged', () => {
    const rows = cancelTimeline({ ...MOMENTS, fee_cents: 0, card_back_cents: 0 }, KICKOFF, at('2026-12-08T20:00:00Z'), { back: 'cash' });
    expect(rows[0].details).toEqual(["Cash: you haven't paid anything yet, so nothing is charged."]);
  });

  it('cash in Greek: «κρατούνται τα 0,45 €», no refund promised', async () => {
    await i18n.changeLanguage('el');
    const rows = cancelTimeline({ ...MOMENTS, fee_cents: 45, card_back_cents: 0 }, KICKOFF, at('2026-12-08T20:00:00Z'), { back: 'cash' });
    expect(rows[0].title).toBe('Χρέωση ακύρωσης 0,45\u00a0€ έως αύριο, 06:00');
    expect(rows[0].details).toEqual([
      'Μετρητά: κρατούνται τα 0,45\u00a0€ που πλήρωσες με κάρτα. Τα μετρητά δεν τα έχεις δώσει ακόμα, οπότε δεν χρεώνεσαι τίποτα άλλο.',
    ]);
    expect(rows[0].details.join(' ')).not.toMatch(/επιστρέφ/);
  });

  it('no back lines when asked (the venue example)', () => {
    const rows = cancelTimeline(MOMENTS, KICKOFF, at('2026-12-08T20:00:00Z'), { back: 'none' });
    expect(rows[0].details).toEqual([]);
  });

  it('nothing back on the card: no card line', () => {
    const rows = cancelTimeline({ ...MOMENTS, card_back_cents: 0 }, KICKOFF, at('2026-12-08T20:00:00Z'));
    expect(rows[0].details).toEqual([]);
  });

  it('in Greek', async () => {
    await i18n.changeLanguage('el');
    const rows = cancelTimeline(MOMENTS, KICKOFF, at('2026-12-08T15:42:00Z'));
    expect(rows.map((r) => r.title)).toEqual([
      'Δωρεάν ακύρωση έως 18:42',
      // Bug hunt 15 December, bug 3: «αύριο» mid-sentence, lower case.
      'Χρέωση ακύρωσης 0,50 € έως αύριο, 06:00',
      'Χωρίς επιστροφή χρημάτων από αύριο, 06:00',
      'Έναρξη αύριο, 18:00',
    ]);
    expect(rows[0].left).toBe('απομένει 1 ώρα');
    expect(rows[1].details).toEqual(['Επιστροφή 5,95 € στην κάρτα σου']);
  });
});

// Spec 13, "Moving bookings, refunds until kickoff and phone numbers",
// section 2: a venue on "until kickoff" (0 hours). The server says: free for
// the hour after paying (or until kickoff), then €0.50 per person until
// kickoff; the players see that line in place of a cutoff time.
describe('cancelTimeline, until kickoff', () => {
  const UNTIL: MomentsData = { ...MOMENTS, fee_until: KICKOFF, refund_cutoff_hours: 0 };

  it('the fee line says until kickoff, and no "No refund after" line before kickoff', () => {
    const rows = cancelTimeline(UNTIL, KICKOFF, at('2026-12-08T15:42:00Z'));
    expect(rows.map((r) => r.title)).toEqual([
      'Free cancel until 18:42',
      '€0.50 per person until kickoff',
      'Kickoff tomorrow, 18:00',
    ]);
    expect(rows[1]).toMatchObject({ key: 'fee', details: ['€5.95 back to your card'] });
  });

  it('window 2 runs to kickoff, with the time left', () => {
    const rows = cancelTimeline(UNTIL, KICKOFF, at('2026-12-09T15:40:00Z'));
    expect(rows.map((r) => r.key)).toEqual(['fee', 'kickoff']);
    expect(rows[0]).toMatchObject({ current: true, left: '20 minutes left' });
  });

  it('once the game has started: no refund', () => {
    const rows = cancelTimeline(UNTIL, KICKOFF, at('2026-12-09T16:01:00Z'));
    expect(rows.map((r) => r.key)).toEqual(['none', 'kickoff']);
    expect(rows[0].current).toBe(true);
  });

  it('in Greek, the spec\'s words', async () => {
    await i18n.changeLanguage('el');
    const rows = cancelTimeline(UNTIL, KICKOFF, at('2026-12-08T15:42:00Z'));
    expect(rows[1].title.replace(/\s/g, ' ')).toBe('Χρέωση 0,50 € ανά άτομο έως την έναρξη');
  });
});

describe('momentLabel', () => {
  const now = at('2026-12-08T15:42:00Z');
  it('today: the time only, in Cyprus', () => {
    expect(momentLabel('2026-12-08T21:30:00Z', now)).toBe('23:30');
  });
  it('a UTC late evening that is already tomorrow in Cyprus', () => {
    expect(momentLabel('2026-12-08T22:30:00Z', now)).toBe('Tomorrow, 00:30');
  });
  it('inside a sentence: «αύριο» / "tomorrow" in lower case', async () => {
    expect(momentLabel('2026-12-08T22:30:00Z', now, { inSentence: true })).toBe('tomorrow, 00:30');
    await i18n.changeLanguage('el');
    expect(momentLabel('2026-12-08T22:30:00Z', now, { inSentence: true })).toBe('αύριο, 00:30');
    expect(momentLabel('2026-12-08T22:30:00Z', now)).toBe('Αύριο, 00:30');
  });
  it('a later day: the day and the time', () => {
    expect(momentLabel('2026-12-12T04:00:00Z', now)).toBe('Sat 12 Dec, 06:00');
  });
});

describe('durationWords', () => {
  it('rounds up and reads minutes, hours and days', () => {
    expect(durationWords(30_000)).toBe('1 min');
    expect(durationWords(45 * 60_000)).toBe('45 min');
    expect(durationWords(90 * 60_000)).toBe('1 h 30 min');
    expect(durationWords(28 * 3_600_000)).toBe('1 d 4 h');
    expect(durationWords(48 * 3_600_000)).toBe('2 d');
  });
});

// Bug hunt 1a, bug 32: «απομένουν 1 ώρ.» → «απομένει 1 ώρα» / «απομένουν 2 ώρες».
describe('leftLabel', () => {
  it('English: whole words', () => {
    expect(leftLabel(30_000)).toBe('1 minute left');
    expect(leftLabel(90 * 60_000)).toBe('1 hour 30 minutes left');
    expect(leftLabel(2 * 3_600_000)).toBe('2 hours left');
    expect(leftLabel(24 * 3_600_000)).toBe('1 day left');
    expect(leftLabel(28 * 3_600_000)).toBe('1 day 4 hours left');
  });

  it('Greek: singular for one unit of one, plural otherwise', async () => {
    await i18n.changeLanguage('el');
    expect(leftLabel(3_600_000)).toBe('απομένει 1 ώρα');
    expect(leftLabel(2 * 3_600_000)).toBe('απομένουν 2 ώρες');
    expect(leftLabel(60_000)).toBe('απομένει 1 λεπτό');
    expect(leftLabel(45 * 60_000)).toBe('απομένουν 45 λεπτά');
    expect(leftLabel(90 * 60_000)).toBe('απομένουν 1 ώρα 30 λεπτά');
    expect(leftLabel(24 * 3_600_000)).toBe('απομένει 1 ημέρα');
    expect(leftLabel(50 * 3_600_000)).toBe('απομένουν 2 ημέρες 2 ώρες');
  });
});

describe('exampleMoments (the venue\'s "What players see")', () => {
  const now = at('2026-12-08T15:42:00Z'); // 17:42 in Cyprus
  const terms = { fee_cents: 50, free_minutes: 60 };

  it('a game in 2 days at 18:00, paid now: free for the free minutes, the fee until the chosen cutoff', () => {
    const { moments, kickoffAt } = exampleMoments(terms, 12, now);
    expect(kickoffAt).toBe('2026-12-10T16:00:00.000Z');
    expect(moments.free_until).toBe('2026-12-08T16:42:00.000Z');
    expect(moments.fee_until).toBe('2026-12-10T04:00:00.000Z');
    expect(moments.fee_cents).toBe(50);
  });

  it('follows the choice: 6 and 24 hours', () => {
    expect(exampleMoments(terms, 6, now).moments.fee_until).toBe('2026-12-10T10:00:00.000Z');
    expect(exampleMoments(terms, 24, now).moments.fee_until).toBe('2026-12-09T16:00:00.000Z');
  });

  it('late in the evening the game is still 2 Cyprus days ahead', () => {
    const late = at('2026-12-08T23:30:00Z'); // 01:30 on 9 Dec in Cyprus
    expect(exampleMoments(terms, 24, late).kickoffAt).toBe('2026-12-11T16:00:00.000Z');
  });
});
