// N4c-1e: the row stripe-webhook writes when an old-flow hold expired keeps
// today's English and adds the variant and the marker.
import { deepStrictEqual } from 'node:assert/strict';
import { notificationText } from '../_shared/notification-text.ts';
import { holdExpiredRow } from './hold-expired.ts';

Deno.test('the hold-expired row: today\'s English, the variant and the marker', () => {
  const row = holdExpiredRow('p1', 'b1');
  deepStrictEqual(row, {
    profile_id: 'p1',
    type: 'match_payment_due',
    title: 'Please confirm your payment again',
    body: 'The hold on your card for an upcoming game expired. Re-confirm your share to keep your spot.',
    data: { bookingId: 'b1', words: 'values', variant: 'hold_expired' },
  });
  deepStrictEqual(notificationText(row, 'en'), { title: row.title, body: row.body });
  deepStrictEqual(notificationText(row, 'el'), {
    title: 'Επιβεβαίωσε ξανά την πληρωμή σου',
    body: 'Η δέσμευση στην κάρτα σου για έναν επόμενο αγώνα έληξε. Επιβεβαίωσε ξανά το μερίδιό σου για να κρατήσεις τη θέση σου.',
  });
});
