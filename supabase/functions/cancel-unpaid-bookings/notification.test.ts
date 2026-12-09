// N4c-1e: the row cancel-unpaid-bookings writes keeps today's English and
// adds the variant and the marker.
import { deepStrictEqual } from 'node:assert/strict';
import { notificationText } from '../_shared/notification-text.ts';
import { unpaidCancelledRow } from './notification.ts';

Deno.test('the cancelled row: today\'s English, the variant and the marker', () => {
  const row = unpaidCancelledRow('p1', 'b1');
  deepStrictEqual(row, {
    profile_id: 'p1',
    type: 'booking_cancelled',
    title: 'Booking cancelled',
    body: "Not everyone's spot was confirmed in time, so this booking was cancelled — no one was charged.",
    data: { bookingId: 'b1', words: 'values', variant: 'not_confirmed' },
  });
  deepStrictEqual(notificationText(row, 'en'), { title: row.title, body: row.body });
  deepStrictEqual(notificationText(row, 'el'), {
    title: 'Η κράτηση ακυρώθηκε',
    body: 'Δεν επιβεβαιώθηκαν εγκαίρως όλες οι θέσεις, οπότε η κράτηση ακυρώθηκε. Δεν έγινε καμία χρέωση.',
  });
});
