// The booking the phone ask interrupted (Android retest, 14 December, item
// 1). A player without a mobile who taps Pay on the venue page is asked for
// it first (lib/account-phone.ts); saving it went back to the venue page on
// its Home tab with the choices lost, so the player had to start again.
// Now the venue page holds its choices here before the ask, and once the
// mobile is saved it takes them back and continues the same booking: the
// day, time, format, pitch and payment choice, on the Book tab with the
// payment sheet open. Only the player's choices are kept: every amount
// still comes from the server when the checkout opens again.
import type { CheckoutPayChoice } from '@/components/booking/checkout-view';
import type { BookSelection } from '@/lib/venue-book';

export type BookingResume = {
  venueId: string;
  selection: BookSelection;
  /** The pitch chosen on the venue page (its ids joined with commas). */
  pitchKey: string | null;
  choice: CheckoutPayChoice;
};

let held: { resume: BookingResume; phoneSaved: boolean } | null = null;

/** Before the ask: the booking to continue once the mobile is saved. */
export function holdBookingResume(resume: BookingResume): void {
  held = { resume, phoneSaved: false };
}

/** The ask saved the mobile: the booking held, if any, can go on. */
export function phoneSavedForBooking(): void {
  if (held) held.phoneSaved = true;
}

/** The venue page, back in view: its booking to continue, once, if the
 *  mobile was saved. Back without saving, it is forgotten. */
export function takeBookingResume(venueId: string): BookingResume | null {
  if (!held || held.resume.venueId !== venueId) return null;
  const { resume, phoneSaved } = held;
  held = null;
  return phoneSaved ? resume : null;
}
