// N4c-1e: the in-app row notify-opposition-matched writes keeps today's
// English and adds the values and the marker; built from those values, the
// English is word for word the stored English and the Greek is Greek.
import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import { notificationText } from '../_shared/notification-text.ts';
import { formatWhen, matchedNotificationRow } from './notification.ts';

const base = {
  profileId: 'p1',
  postId: 'post1',
  bookingId: 'b1',
  team: 'Bibs',
  opponent: 'Pano FC',
  format: '5-a-side',
  venue: 'Kato Arena',
  // 18:00 UTC on Saturday 5 December is 20:00 in Cyprus.
  scheduledAt: '2026-12-05T18:00:00Z',
};

Deno.test('the row to pay: today\'s English, the values and the marker', () => {
  const row = matchedNotificationRow({ ...base, needsPayment: true });
  deepStrictEqual(row, {
    profile_id: 'p1',
    type: 'match_payment_due',
    title: 'Your team is playing — pay your share',
    body: 'Bibs vs Pano FC — 5-a-side at Kato Arena, Sat 20:00. Pay your share to lock in the match.',
    data: {
      postId: 'post1', bookingId: 'b1', words: 'values', variant: 'team_playing_pay', team: 'Bibs', opponent: 'Pano FC',
      format: '5-a-side', venue: 'Kato Arena', game_weekday: '2026-12-05', time: '20:00',
    },
  });
  deepStrictEqual(notificationText(row, 'en'), { title: row.title, body: row.body });
  deepStrictEqual(notificationText(row, 'el'), {
    title: 'Η ομάδα σου παίζει: πλήρωσε το μερίδιό σου',
    body: 'Bibs – Pano FC: 5x5 στο Kato Arena, Σάβ 20:00. Πλήρωσε το μερίδιό σου για να κλειδώσει ο αγώνας.',
  });
});

Deno.test('the row with nothing to pay, after midnight in Cyprus (still the day before in UTC)', () => {
  // 22:30 UTC on Saturday is 00:30 on Sunday in Cyprus.
  const row = matchedNotificationRow({ ...base, needsPayment: false, bookingId: null, scheduledAt: '2026-12-05T22:30:00Z' });
  strictEqual(row.title, 'Your team is playing!');
  strictEqual(row.body, "Bibs vs Pano FC — 5-a-side at Kato Arena, Sun 00:30. It's on!");
  strictEqual(row.data.variant, 'team_playing');
  strictEqual(row.data.game_weekday, '2026-12-06');
  strictEqual(row.data.time, '00:30');
  strictEqual(formatWhen(base.scheduledAt), 'Sat 20:00');
  deepStrictEqual(notificationText(row, null), { title: row.title, body: row.body });
  strictEqual(notificationText(row, 'el').body, 'Bibs – Pano FC: 5x5 στο Kato Arena, Κυρ 00:30. Ο αγώνας γίνεται!');
});

Deno.test('every weekday: the stored English and the words agree', () => {
  for (let day = 6; day <= 12; day += 1) {
    const row = matchedNotificationRow({ ...base, needsPayment: true, scheduledAt: `2026-12-${String(day).padStart(2, '0')}T08:05:00Z` });
    strictEqual(notificationText(row, 'en').body, row.body);
  }
});
