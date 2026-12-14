// Retest 14 December, item 1: the booking the phone ask interrupted is
// continued once the mobile is saved, and only then.
import { holdBookingResume, phoneSavedForBooking, takeBookingResume, type BookingResume } from '@/lib/booking-resume';

const RESUME: BookingResume = {
  venueId: 'v1',
  selection: { day: '2026-12-16', start: '17:00', minutes: 60, format: '5-a-side', playersPerSide: 5 },
  pitchKey: 'p1',
  choice: { mode: 'pay_all', kind: 'whole', pitchIds: ['p1'], pay: { method: 'card', acceptNonRefundable: false, useCredit: false } },
};

beforeEach(() => {
  // Nothing held between tests.
  takeBookingResume('v1');
});

it('saved: the venue page gets the booking back, once', () => {
  holdBookingResume(RESUME);
  phoneSavedForBooking();
  expect(takeBookingResume('v1')).toEqual(RESUME);
  expect(takeBookingResume('v1')).toBeNull();
});

it('not saved (the player went back): nothing to continue, and it is forgotten', () => {
  holdBookingResume(RESUME);
  expect(takeBookingResume('v1')).toBeNull();
  phoneSavedForBooking();
  expect(takeBookingResume('v1')).toBeNull();
});

it('another venue’s page leaves it for its own', () => {
  holdBookingResume(RESUME);
  phoneSavedForBooking();
  expect(takeBookingResume('v2')).toBeNull();
  expect(takeBookingResume('v1')).toEqual(RESUME);
});

it('a phone saved with no booking waiting changes nothing', () => {
  phoneSavedForBooking();
  expect(takeBookingResume('v1')).toBeNull();
});
