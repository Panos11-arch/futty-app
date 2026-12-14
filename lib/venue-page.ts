// The venue page's data (docs/specs/15-design.md section 5; spec 13,
// "Venue pages and the venue data import"). Everything comes from the
// server's venue_page function: the app only formats it. Amounts are
// integer cents from price_rules and venue_menu_items, never computed here.
import type { IconSymbolName } from '@/components/ui/icon-symbol';
import { cityLabel } from '@/lib/city-label';
import { t } from '@/lib/i18n';
import { formatDate, tCount } from '@/lib/i18n/format';
import { formatEuros } from '@/lib/money/format';

export type AmenityKind =
  | 'parking'
  | 'changing_rooms'
  | 'showers'
  | 'lockers'
  | 'cafe_or_bar'
  | 'floodlights'
  | 'bibs'
  | 'ball_hire'
  | 'first_aid'
  | 'wifi'
  | 'restaurant'
  | 'vending_machines'
  | 'shop'
  | 'other';

export type VenuePageData = {
  venue: {
    id: string;
    name: string;
    city: string | null;
    address: string | null;
    google_maps_link: string | null;
    phone: string | null;
    website: string | null;
    instagram: string | null;
    is_live: boolean;
    /** The venue allows 6 v 6 on its 5-a-side pitches ("Players per side"). */
    allows_6v6_on_5s?: boolean;
    /** N3: set by the venue's staff in Venue › Contact. */
    google_review_url?: string | null;
  };
  /**
   * N3 (spec 05 section 17): the players' average stars (1 decimal) and how
   * many, from the server once the venue has enough of them; null before.
   */
  rating?: { average: number; count: number } | null;
  /** False when the venue isn't live or has no price: the Book bar is off. */
  bookable: boolean;
  /** The cancellation numbers, from the server (cancellation_terms). */
  cancellation: CancellationTerms;
  photos: { storage_path: string; pitch_id: string | null }[];
  amenities: { kind: AmenityKind; note: string | null }[];
  pitches: {
    id: string;
    name: string;
    size: string;
    formats: string[];
    surface: string | null;
    indoor: boolean;
    description: string | null;
    is_open: boolean;
  }[];
  /** One price per format, the same on every day and at every hour. */
  prices: { format: string; hour_cents: number }[];
  hours: { weekday: number; opens: string; closes: string }[];
  offers: {
    id: string;
    name: string;
    description: string | null;
    price_cents: number | null;
    offer_text: string | null;
    offer_price_cents: number | null;
    photo_path: string | null;
    available_from: string | null;
    available_to: string | null;
    available_weekdays: number[] | null;
  }[];
  /** P6e: the active food and drink items, by category (none last), then the staff's order. */
  menu: {
    id: string;
    name: string;
    category: string | null;
    description: string | null;
    price_cents: number | null;
    offer_price_cents: number | null;
    is_post_match_offer: boolean;
    offer_text: string | null;
    photo_path: string | null;
    dietary_tags: string[] | null;
  }[];
};

/** Photo files are in this private bucket; the app shows them through signed URLs. */
export const VENUE_PHOTOS_BUCKET = 'venue-photos';

const AMENITY_ICONS: Record<AmenityKind, IconSymbolName> = {
  parking: 'car.fill',
  changing_rooms: 'door.left.hand.closed',
  showers: 'shower.fill',
  lockers: 'lock.rectangle.stack.fill',
  cafe_or_bar: 'cup.and.saucer.fill',
  floodlights: 'lightbulb.fill',
  bibs: 'tshirt.fill',
  ball_hire: 'soccerball',
  first_aid: 'cross.case.fill',
  wifi: 'wifi',
  // S5A.
  restaurant: 'fork.knife',
  vending_machines: 'takeoutbag.and.cup.and.straw.fill',
  shop: 'bag.fill',
  other: 'ellipsis',
};

/** Each amenity's icon and name. N4b-6c: the name is a key under
 *  venuePage.amenities, read when shown ("Other" is "More" on the page). */
export const AMENITIES: Record<AmenityKind, { readonly label: string; icon: IconSymbolName }> = Object.fromEntries(
  (Object.keys(AMENITY_ICONS) as AmenityKind[]).map((kind) => [
    kind,
    {
      icon: AMENITY_ICONS[kind],
      get label() {
        return t(`venuePage.amenities.${kind}`);
      },
    },
  ]),
) as Record<AmenityKind, { readonly label: string; icon: IconSymbolName }>;

/** Food and drink first, then parking (S5A), then the rest in list order. */
const AMENITY_PRIORITY: AmenityKind[] = ['cafe_or_bar', 'restaurant', 'vending_machines', 'parking'];

/** A venue's amenities in the order the small icon rows show them, at most `max`. */
export function amenitiesByPriority(kinds: AmenityKind[], max = Infinity): AmenityKind[] {
  const all = Object.keys(AMENITIES) as AmenityKind[];
  const rank = (k: AmenityKind) => {
    const p = AMENITY_PRIORITY.indexOf(k);
    return p >= 0 ? p : AMENITY_PRIORITY.length + all.indexOf(k);
  };
  return [...kinds].sort((a, b) => rank(a) - rank(b)).slice(0, max);
}

/** public.cancellation_terms: for a venue (its cutoff), or for a booking
 *  (lib/booking-detail.ts: the booking's own cutoff and fee). */
export type CancellationTerms = {
  fee_cents: number;
  free_minutes: number;
  refund_cutoff_hours: number;
  /** The 7 December policy: no cancellation gives credit; the money goes
   *  back to the card (and to the credit that paid). False or absent: a
   *  booking made before it (or a server from before it). */
  no_credit_refunds?: boolean;
  /** The cutoffs a venue may choose (hours). */
  refund_cutoff_choices?: number[];
};

/** "6 hours", "1 hour", in the app's language (Greek has its own plurals). */
export function hoursWords(hours: number): string {
  return tCount('cancel.hours', hours);
}

/** 60 -> "1 hour", 120 -> "2 hours", 90 -> "90 minutes". */
function minutesWords(minutes: number): string {
  if (minutes % 60 === 0) return hoursWords(minutes / 60);
  return tCount('cancel.minutes', minutes);
}

/** The cancellation rules (spec 13 "Cancellations and refunds") in three
 *  lines, as on checkout (spec 15), built from the server's numbers: no
 *  amount or time is written in the app. P1b: in lib/i18n's words files. */
export function cancellationLines(terms: CancellationTerms): [string, string, string] {
  const free = minutesWords(terms.free_minutes);
  const cutoff = hoursWords(terms.refund_cutoff_hours);
  const fee = formatEuros(terms.fee_cents);
  // Spec 13, "Moving bookings, refunds until kickoff and phone numbers",
  // section 2: "until kickoff" (0 hours) says so in place of a cutoff time.
  if (terms.refund_cutoff_hours === 0) {
    return [t('cancel.untilKickoff.free', { free }), t('cancel.untilKickoff.card', { fee }), t('cancel.untilKickoff.late')];
  }
  return [
    t('cancel.rules.free', { free, cutoff }),
    t(terms.no_credit_refunds ? 'cancel.rules.card' : 'cancel.rules.credit', { fee, cutoff }),
    t('cancel.rules.late', { cutoff }),
  ];
}

/** The country in a maps search: part of the address the maps app reads,
 *  never shown, so it stays English. */
const MAPS_COUNTRY = 'Cyprus';

/** Apple Maps for the venue: its address, labelled with its name. */
export function appleMapsUrl(venue: Pick<VenuePageData['venue'], 'name' | 'address' | 'city'>): string {
  const address = [venue.address, venue.city, MAPS_COUNTRY].filter(Boolean).join(', ');
  return `https://maps.apple.com/?q=${encodeURIComponent(venue.name)}&address=${encodeURIComponent(address)}`;
}

/** Google Maps: the venue's own link from the sheet when there is one, otherwise a search for its name and address. */
export function googleMapsUrl(venue: Pick<VenuePageData['venue'], 'name' | 'address' | 'city' | 'google_maps_link'>): string {
  if (venue.google_maps_link) return venue.google_maps_link;
  const query = [venue.name, venue.address, venue.city, MAPS_COUNTRY].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/** "15:00:00" -> "15:00"; the end of the day (23:59:59) reads as midnight. */
export function shortTime(time: string): string {
  return time.startsWith('23:59') ? '00:00' : time.slice(0, 5);
}

/** A weekday's name (1 = Monday ... 7 = Sunday) in the app's language, read
 *  each time (N4b-6c): Intl's names, as lib/saved-searches does, so English
 *  stays "Mon" / "Monday" and Greek is "Δευ" / "Δευτέρα". 5 January 2026 was
 *  a Monday. */
export function weekdayName(weekday: number, width: 'short' | 'long'): string {
  return formatDate(new Date(Date.UTC(2026, 0, 4 + weekday, 12)), { weekday: width, timeZone: 'UTC' });
}

const dayName = (weekday: number) => weekdayName(weekday, 'short');

/** [1..7] -> "Every day"; [1,2,3,4,5] -> "Mon–Fri"; [6,7] -> "Sat, Sun". */
export function weekdaysLabel(days: number[] | null): string | null {
  if (!days || days.length === 0) return null;
  if (days.length === 7) return t('venuePage.everyDay');
  const sorted = [...days].sort((a, b) => a - b);
  const runs: number[][] = [];
  for (const d of sorted) {
    const last = runs[runs.length - 1];
    if (last && d === last[last.length - 1] + 1) last.push(d);
    else runs.push([d]);
  }
  return runs
    .map((r) =>
      r.length >= 3
        ? t('venuePage.dayRange', { from: dayName(r[0]), to: dayName(r[r.length - 1]) })
        : r.map(dayName).join(', '),
    )
    .join(', ');
}

/** When an offer is available, e.g. "Mon–Fri, 15:00–22:30"; null when the sheet doesn't say. */
export function offerWhen(offer: Pick<VenuePageData['offers'][number], 'available_from' | 'available_to' | 'available_weekdays'>) {
  const days = weekdaysLabel(offer.available_weekdays);
  const times =
    offer.available_from && offer.available_to
      ? t('venuePage.timeRange', { from: shortTime(offer.available_from), to: shortTime(offer.available_to) })
      : null;
  return [days, times].filter(Boolean).join(', ') || null;
}

/** A pitch format ('5-a-side') in the app's language: "5x5" in Greek, from
 *  6a's venueToday.formats keys; one the words files don't know shows as sent. */
function formatWords(format: string): string {
  const size = /^(\d+)-a-side$/.exec(format)?.[1];
  return size ? t(`venueToday.formats.${size}`, { defaultValue: format }) : format;
}

function indoorWords(indoor: boolean): string {
  return indoor ? t('venuePage.indoor') : t('venuePage.outdoor');
}

/** A pitch in one line: "5-a-side · Artificial grass · Indoor" (the surface
 *  as the venue typed it). */
export function pitchSummary(pitch: VenuePageData['pitches'][number]): string {
  return [formatWords(pitch.size), pitch.surface, indoorWords(pitch.indoor)].filter(Boolean).join(' · ');
}

export type MenuGroup<T> = { title: string | null; items: T[] };

/** Items in the server's order, grouped by category; items without one come
 *  last under "Other", or untitled when no item has a category. */
export function groupMenu<T extends { category: string | null }>(items: T[]): MenuGroup<T>[] {
  const groups: MenuGroup<T>[] = [];
  const loose: T[] = [];
  for (const item of items) {
    if (item.category === null) {
      loose.push(item);
      continue;
    }
    const last = groups[groups.length - 1];
    if (last && last.title === item.category) last.items.push(item);
    else groups.push({ title: item.category, items: [item] });
  }
  if (loose.length > 0) groups.push({ title: groups.length > 0 ? t('venuePage.menuOther') : null, items: loose });
  return groups;
}

// ---- S5: the venue page (03-venue-book-tab) ---------------------------

export type VenueTab = 'home' | 'book' | 'facilities';

/** Coming from Book a pitch (tab=book, or the time chosen there) the page
 *  opens on Book; from anywhere else, on Home. */
export function venueStartTab(params: { tab?: string; day?: string; start?: string }): VenueTab {
  return params.tab === 'book' || (params.day && params.start) ? 'book' : 'home';
}

/** A pitch on Facilities: its size, any other format it hosts (never the
 *  size twice), surface, indoor or outdoor, and Closed. */
export function pitchLine(pitch: VenuePageData['pitches'][number]): string {
  return [
    formatWords(pitch.size),
    ...pitch.formats.filter((f) => f !== pitch.size).map(formatWords),
    pitch.surface,
    indoorWords(pitch.indoor),
    pitch.is_open ? null : t('venuePage.closed'),
  ]
    .filter(Boolean)
    .join(' · ');
}

/** The card's one line: the area. The amenities are icons under the card (S5A). */
export function venueCardLine(venue: Pick<VenuePageData['venue'], 'address' | 'city'>): string {
  return [venue.address, venue.city && cityLabel(venue.city)].filter(Boolean).join(', ');
}

/** Call: the number as a tel: link, without spaces, brackets or dashes. */
export function phoneUrl(phone: string | null): string | null {
  const digits = phone?.replace(/[\s()-]/g, '') ?? '';
  return digits ? `tel:${digits}` : null;
}

/** Website: always a web address. */
export function websiteUrl(website: string | null): string | null {
  const url = website?.trim();
  if (!url) return null;
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

/** Share: the name, the area and the map link. */
export function venueShareMessage(venue: Pick<VenuePageData['venue'], 'name' | 'address' | 'city' | 'google_maps_link'>): string {
  const area = [venue.address, venue.city && cityLabel(venue.city)].filter(Boolean).join(', ');
  return [venue.name, area, googleMapsUrl(venue)].filter(Boolean).join('\n');
}

/** Opening hours on Home: Monday to Sunday, "Closed" on a day without
 *  hours; nothing when the venue has no hours at all. */
export function openingHours(hours: VenuePageData['hours']): { day: string; hours: string }[] {
  if (hours.length === 0) return [];
  return [1, 2, 3, 4, 5, 6, 7].map((weekday) => {
    const h = hours.find((x) => x.weekday === weekday);
    return {
      day: dayName(weekday),
      hours: h ? t('venuePage.timeRange', { from: shortTime(h.opens), to: shortTime(h.closes) }) : t('venuePage.closed'),
    };
  });
}
