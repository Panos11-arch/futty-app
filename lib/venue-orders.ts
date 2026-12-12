// In-app orders from the venue's menu (P3b; docs/specs/13-payments-bookings.md,
// "In-app orders from the venue's menu", decided by Panos, 7 December). The
// screens' side of P3a's server (supabase/migrations/20261209140500_pay_menu_orders.sql
// and the create-order-payment, cancel-order and refund-order functions).
//
// The app sends only what the player picked: the booking, the timing and
// each item's id and quantity. Every price, the service fee, the total and
// every amount back come from the server (venue_order_quote, my_venue_orders,
// venue_orders_for_day, the functions' answers); this file never adds,
// multiplies or works out an amount. An order turns paid only when Stripe's
// verified webhook says so.
import { useEffect, useState } from 'react';

import { cancelTimeline, momentLabel, type MomentsData } from '@/lib/cancel-moments';
import type { PaymentSheet, PayOutcome } from '@/lib/booking-checkout';
import { cyprusDateKey } from '@/lib/days';
import { describeFunctionError } from '@/lib/edge-functions';
import { t } from '@/lib/i18n';
import { formatDate, tCount } from '@/lib/i18n/format';
import { formatEuros } from '@/lib/money/format';
import { supabase } from '@/lib/supabase';
import { walletPayOptions } from '@/lib/wallet-pay';

// ---- Types: as the server returns them ----------------------------------------

export type OrderTiming = 'before_kickoff' | 'after_match';

export const ORDER_TIMINGS: OrderTiming[] = ['before_kickoff', 'after_match'];

/** One item of venue_order_menu: orderable is false for alcohol and an item with no price. */
export type OrderMenuItem = {
  id: string;
  name: string;
  category: string | null;
  description: string | null;
  price_cents: number | null;
  photo_path: string | null;
  dietary_tags: string[] | null;
  is_alcohol: boolean;
  orderable: boolean;
};

/** venue_order_menu: the menu for a player in a booking, and whether he can order now. */
export type OrderMenu = {
  booking_id: string;
  venue_id: string;
  venue_name: string;
  can_order_before_kickoff: boolean;
  can_order_after_match: boolean;
  /** Why he can't order now (no_booking_today, ordering_closed, …); null when he can. */
  reason: string | null;
  items: OrderMenuItem[];
};

export type QuoteLine = { item_id: string; name: string; price_cents: number; quantity: number };

/** venue_order_quote: the basket priced from the venue's data. */
export type OrderQuote = {
  booking_id: string;
  venue_id: string;
  timing: OrderTiming;
  lines: QuoteLine[];
  items_cents: number;
  service_fee_cents: number;
  total_cents: number;
  cancellation_moments: MomentsData;
};

export type OrderLine = { name: string; price_cents: number; quantity: number };

export type OrderStatus = 'started' | 'paid' | 'failed' | 'expired' | 'cancelled';
export type RefundReason = 'free_hour' | 'cancel_fee' | 'late' | 'booking_cancelled' | 'venue_refund';

/** venue_order_json: one order as the screens show it. */
export type VenueOrder = {
  id: string;
  booking_id: string;
  venue_id: string;
  timing: OrderTiming;
  status: OrderStatus;
  items_cents: number;
  service_fee_cents: number;
  total_cents: number;
  created_at: string;
  paid_at: string | null;
  done_at: string | null;
  cancelled_at: string | null;
  refund_reason: RefundReason | null;
  refund_cents: number;
  refund_state: 'due' | 'done' | null;
  items: OrderLine[];
};

/** my_venue_orders: a paid order not yet done has its cancellation moments. */
export type MyOrder = VenueOrder & { cancellation_moments: MomentsData | null };

/** venue_orders_for_day: an order with its player, pitch and start time. */
export type StaffOrder = VenueOrder & {
  player_name: string | null;
  pitch: string | null;
  /** "HH:MM" */
  start_time: string;
  /** Its money is in a payout already: Refund order is refused. */
  paid_out: boolean;
};

export type OrdersForDay = { day: string; new_count: number; orders: StaffOrder[] };

// ---- The server ---------------------------------------------------------------

type Read<T> = { data: T | null; error: { message: string } | null };

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<Read<T>> {
  const { data, error } = await supabase.rpc(fn, args);
  return { data: (data as T | null) ?? null, error: error ? { message: error.message } : null };
}

export function fetchOrderMenu(bookingId: string) {
  return rpc<OrderMenu>('venue_order_menu', { p_booking_id: bookingId });
}

/** The basket as the server wants it: ids and quantities, never a price. */
export function basketItems(basket: Basket): { item_id: string; quantity: number }[] {
  return Object.entries(basket)
    .filter(([, quantity]) => quantity > 0)
    .map(([item_id, quantity]) => ({ item_id, quantity }));
}

export function quoteOrder(bookingId: string, timing: OrderTiming, basket: Basket) {
  return rpc<OrderQuote>('venue_order_quote', {
    p_booking_id: bookingId,
    p_timing: timing,
    p_items: basketItems(basket),
  });
}

export function fetchMyOrders(bookingId: string) {
  return rpc<MyOrder[]>('my_venue_orders', { p_booking_id: bookingId });
}

export function fetchOrdersForDay(venueId: string, day: string) {
  return rpc<OrdersForDay>('venue_orders_for_day', { p_venue_id: venueId, p_day: day });
}

export function markOrderDone(orderId: string) {
  return rpc<string>('venue_order_mark_done', { p_order_id: orderId });
}

type FunctionResult<T> = { data: T | null; code: string | null };

async function invoke<T>(name: string, body: Record<string, unknown>): Promise<FunctionResult<T>> {
  try {
    const { data, error } = await supabase.functions.invoke<T>(name, { body });
    if (error || !data) return { data: null, code: error ? await describeFunctionError(error) : 'unknown' };
    return { data, code: null };
  } catch {
    return { data: null, code: 'unknown' };
  }
}

/** What create-order-payment answers. */
export type OrderPayment = {
  orderId: string;
  clientSecret: string;
  customerId: string;
  ephemeralKey: string;
  itemsCents: number;
  serviceFeeCents: number;
  totalCents: number;
  venueName: string;
};

/** What cancel-order and refund-order answer. */
export type OrderRefund = { orderId: string; refundCents: number; refunded: boolean | null };

export function cancelOrder(orderId: string) {
  return invoke<OrderRefund>('cancel-order', { orderId });
}

export function refundOrder(orderId: string) {
  return invoke<OrderRefund>('refund-order', { orderId });
}

/** Pays an order: the server prices the basket and makes the payment, then
 *  Stripe's sheet (Apple Pay or Google Pay on top, the card form below).
 *  orderId is set once the server made the order, paid or not. */
export async function payOrder(
  bookingId: string,
  timing: OrderTiming,
  basket: Basket,
  sheet: PaymentSheet,
): Promise<PayOutcome & { orderId?: string }> {
  const { data, code } = await invoke<OrderPayment>('create-order-payment', {
    bookingId,
    timing,
    items: basketItems(basket).map((i) => ({ itemId: i.item_id, quantity: i.quantity })),
  });
  if (!data) return { status: 'error', message: orderErrorLine(code ?? 'unknown') };
  const { error: initError } = await sheet.init({
    merchantDisplayName: 'Futty',
    ...walletPayOptions,
    paymentIntentClientSecret: data.clientSecret,
  });
  if (initError) return { status: 'error', message: initError.message, orderId: data.orderId };
  const { error: presentError } = await sheet.present();
  if (presentError) {
    return presentError.code === 'Canceled'
      ? { status: 'cancelled', orderId: data.orderId }
      : { status: 'error', message: presentError.message, orderId: data.orderId };
  }
  return { status: 'paid', orderId: data.orderId };
}

// ---- The basket ---------------------------------------------------------------

/** Item id → how many. */
export type Basket = Record<string, number>;

export function addToBasket(basket: Basket, itemId: string): Basket {
  return { ...basket, [itemId]: (basket[itemId] ?? 0) + 1 };
}

export function takeFromBasket(basket: Basket, itemId: string): Basket {
  const next = { ...basket };
  if ((next[itemId] ?? 0) <= 1) delete next[itemId];
  else next[itemId] -= 1;
  return next;
}

/** How many things are picked (a count, not an amount). */
export function basketCount(basket: Basket): number {
  return Object.values(basket).reduce((sum, n) => sum + n, 0);
}

/** The basket without items that are no longer orderable (switched off, alcohol). */
export function keepOrderable(basket: Basket, items: OrderMenuItem[]): Basket {
  const orderable = new Set(items.filter((i) => i.orderable).map((i) => i.id));
  return Object.fromEntries(Object.entries(basket).filter(([id]) => orderable.has(id)));
}

// ---- The grid ------------------------------------------------------------------

export const GRID_COLUMNS = 3;

/** A tile's slot code: the row letter, then the column number (A1, A2, A3, B1…).
 *  Past Z the rows go AA, AB… */
export function slotCode(index: number, columns: number = GRID_COLUMNS): string {
  let row = Math.floor(index / columns);
  let letters = '';
  do {
    letters = String.fromCharCode(65 + (row % 26)) + letters;
    row = Math.floor(row / 26) - 1;
  } while (row >= 0);
  return `${letters}${(index % columns) + 1}`;
}

/** The icon for a tile, by words in its category or name (English and
 *  Greek): food (snacks and pastries too), else the cup (drinks and coffee).
 *  Items carry no kind on the server, so this only picks a picture. The
 *  app's icon set has no bottle yet (components/ui/icon-mapping.ts, a shared
 *  file). Bug hunt 1a, bug 33: food had the shopping bag; it is the food
 *  icon now. */
export type TileIcon = 'cup.and.saucer.fill' | 'fork.knife';

const ICON_WORDS: { icon: TileIcon; words: RegExp }[] = [
  {
    icon: 'fork.knife',
    words:
      /food|meal|snack|crisp|chips|chocolate|cookie|croissant|muffin|cake|pastr|sandwich|wrap|toast|burger|pitta|pizza|halloumi|φαγητ|σνακ|πατατάκ|σοκολάτ|μπισκότ|κρουασάν|κέικ|σάντουιτς|τοστ|πίτα|σουβλάκ|χαλλούμ/i,
  },
];

export function tileIcon(item: Pick<OrderMenuItem, 'name' | 'category'>): TileIcon {
  const text = `${item.category ?? ''} ${item.name}`;
  return ICON_WORDS.find((w) => w.words.test(text))?.icon ?? 'cup.and.saucer.fill';
}

// ---- Words ---------------------------------------------------------------------

/** "Before kickoff", "After the match". */
export function timingLabel(timing: OrderTiming): string {
  return t(timing === 'before_kickoff' ? 'venueOrders.timing.beforeKickoff' : 'venueOrders.timing.afterMatch');
}

/** "before kickoff", "after the match": inside a sentence. */
export function timingWords(timing: OrderTiming): string {
  return t(timing === 'before_kickoff' ? 'venueOrders.timing.beforeKickoffLower' : 'venueOrders.timing.afterMatchLower');
}

/** The bottom bar: "2 items €5.00 + service fee €0.33", every amount the quote's. */
export function basketLine(count: number, quote: Pick<OrderQuote, 'items_cents' | 'service_fee_cents'>): string {
  return tCount('venueOrders.menu.basketLine', count, {
    items: formatEuros(quote.items_cents),
    fee: formatEuros(quote.service_fee_cents),
  });
}

/** "Pay €5.33 · after the match". */
export function payLabel(totalCents: number, timing: OrderTiming): string {
  return t('venueOrders.menu.pay', { total: formatEuros(totalCents), timing: timingWords(timing) });
}

/** "2 × Water 500 ml". */
export function lineName(line: Pick<OrderLine, 'name' | 'quantity'>): string {
  return t('venueOrders.line', { quantity: line.quantity, name: line.name });
}

/** The line's price as the server sent it: "€1.00", or "€1.00 each" for more than one. */
export function linePrice(line: Pick<OrderLine, 'price_cents' | 'quantity'>): string {
  const price = formatEuros(line.price_cents);
  return line.quantity > 1 ? t('venueOrders.each', { price }) : price;
}

/** Staff's one line: "2 × Water 500 ml, 1 × Frappé". */
export function itemsText(items: Pick<OrderLine, 'name' | 'quantity'>[]): string {
  return items.map(lineName).join(', ');
}

/** "Cancelling follows the booking: free until 18:42. A cancelled game
 *  refunds the order." From the server's moments; null when there are none
 *  (the order is done or cancelled). */
export function cancelLine(moments: MomentsData | null, kickoffAt: string | null, now: Date): string | null {
  if (!moments) return null;
  const rows = cancelTimeline(moments, kickoffAt ?? moments.fee_until, now);
  const current = rows.find((r) => r.current && r.key !== 'kickoff');
  let rule: string;
  if (current?.key === 'free' && moments.free_until) {
    rule = t('venueOrders.cancel.free', { time: momentLabel(moments.free_until, now) });
  } else if (current?.key === 'fee') {
    rule = t('venueOrders.cancel.fee', { fee: formatEuros(moments.fee_cents), time: momentLabel(moments.fee_until, now) });
  } else {
    rule = t('venueOrders.cancel.none');
  }
  return `${t('venueOrders.cancel.line', { rule })} ${t('venueOrders.cancel.lineGame')}`;
}

/** What Cancel order's confirm says comes back, from the server's moments
 *  and the order's own total; null when the player can't cancel it. */
export function cancelBackLine(order: MyOrder, kickoffAt: string | null, now: Date): string | null {
  const moments = order.cancellation_moments;
  if (!moments || order.status !== 'paid' || order.done_at) return null;
  const rows = cancelTimeline(moments, kickoffAt ?? moments.fee_until, now);
  const current = rows.find((r) => r.current && r.key !== 'kickoff');
  if (current?.key === 'free') return t('venueOrders.cancel.backAll', { amount: formatEuros(order.total_cents) });
  if (current?.key === 'fee') {
    const back = t('venueOrders.cancel.backLessFee', { amount: formatEuros(moments.card_back_cents) });
    return `${back} ${t('venueOrders.cancel.feeKept', { fee: formatEuros(moments.fee_cents) })}`;
  }
  return t('venueOrders.cancel.backNothing');
}

/** A cancelled or refunded order's state: "Refunded €5.33", "Cancelled, no refund". */
export function refundedLine(order: Pick<VenueOrder, 'status' | 'refund_cents' | 'refund_state'>): string | null {
  if (order.status !== 'cancelled') return null;
  if (order.refund_cents === 0) return t('venueOrders.status.cancelledNoRefund');
  return order.refund_state === 'done'
    ? t('venueOrders.status.refunded', { amount: formatEuros(order.refund_cents) })
    : t('venueOrders.status.refunding', { amount: formatEuros(order.refund_cents) });
}

/** Each refusal is a key under venueOrders.errors. */
export const ORDER_ERRORS: Record<string, string> = {
  no_booking_today: 'noBookingToday',
  not_in_booking: 'noBookingToday',
  demo_not_available: 'demo',
  player_in_debt: 'inDebt',
  invalid_timing: 'pickTiming',
  ordering_closed: 'closed',
  item_not_found: 'menuChanged',
  item_inactive: 'menuChanged',
  item_not_priced: 'menuChanged',
  invalid_items: 'menuChanged',
  alcohol_not_sold_in_app: 'alcohol',
  order_too_small: 'tooSmall',
  order_too_large: 'tooLarge',
  order_done: 'done',
  order_not_found: 'notFound',
  order_not_paid: 'notPaid',
  order_cancelled: 'alreadyCancelled',
  order_already_refunded: 'alreadyRefunded',
  order_paid_out: 'paidOut',
  not_venue_staff: 'notStaff',
  not_authenticated: 'signIn',
};

export function orderErrorLine(code: string): string {
  const key = ORDER_ERRORS[code];
  // fee_mismatch and any new code: the shared line (CLEAN).
  return key ? t(`venueOrders.errors.${key}`) : t('ui.errors.tryAgain');
}

// ---- The player's game ---------------------------------------------------------

/** What the menu and Order sent say about the game: venue, pitch, day and kickoff. */
export type OrderGame = {
  venueName: string;
  pitch: string | null;
  /** "YYYY-MM-DD", the Cyprus day. */
  day: string;
  /** "HH:MM" */
  start: string;
  kickoffAt: string;
};

type DetailForGame = {
  booking: { booking_day: string; start_time: string; kickoff_at: string };
  venue: { name: string };
  v2?: { pitch_label?: string | null } | null;
};

/** The booking's venue, pitch and kickoff (booking_detail); null when it can't be read. */
export async function fetchOrderGame(bookingId: string): Promise<OrderGame | null> {
  const { data, error } = await supabase.rpc('booking_detail', { p_booking_id: bookingId });
  if (error || !data) return null;
  const detail = data as DetailForGame;
  return {
    venueName: detail.venue.name,
    pitch: detail.v2?.pitch_label ?? null,
    day: detail.booking.booking_day,
    start: detail.booking.start_time.slice(0, 5),
    kickoffAt: detail.booking.kickoff_at,
  };
}

/** "Sat 12 Dec" for a Cyprus day. */
export function dayWords(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return formatDate(new Date(Date.UTC(y, m - 1, d)), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(
    ',',
    '',
  );
}

/** The menu's subtitle: "Demo Arena · Pitch 2, Sat 12 Dec 18:00". */
export function gameLine(game: OrderGame): string {
  const when = t('venueOrders.menu.when', { day: dayWords(game.day), time: game.start });
  return game.pitch
    ? t('venueOrders.menu.subtitle', { venue: game.venueName, pitch: game.pitch, when })
    : t('venueOrders.menu.subtitleNoPitch', { venue: game.venueName, when });
}

/** Order sent's first line: "Demo Arena has your order for after the match on Pitch 2, Sat 12 Dec." */
export function sentLine(game: OrderGame, timing: OrderTiming): string {
  const values = { venue: game.venueName, timing: timingWords(timing), day: dayWords(game.day) };
  return game.pitch
    ? t('venueOrders.sent.intro', { ...values, pitch: game.pitch })
    : t('venueOrders.sent.introNoPitch', values);
}

// ---- The venue page's card -------------------------------------------------------

/** A game the player holds a spot in at this venue today (Cyprus day). */
export type TodayGame = { bookingId: string; start: string };

type TodayShareRow = { venue_bookings: { id: string; start_time: string } | null };

/** The player's confirmed app bookings at the venue today, by kickoff: who
 *  sees "Food and drinks for your game". The server still decides whether he
 *  can order (venue_order_menu). */
export async function fetchTodayGamesHere(profileId: string, venueId: string, now: Date): Promise<TodayGame[]> {
  const { data, error } = await supabase
    .from('booking_payment_shares')
    .select('venue_bookings!inner(id, start_time)')
    .eq('profile_id', profileId)
    .in('status', ['pending', 'authorized', 'paid', 'covered'])
    .eq('venue_bookings.venue_id', venueId)
    .eq('venue_bookings.status', 'confirmed')
    .eq('venue_bookings.booking_type', 'user_booking')
    .eq('venue_bookings.booking_day', cyprusDateKey(now));
  if (error || !data) return [];
  const games = ((data as unknown as TodayShareRow[]) ?? [])
    .flatMap((row) => (row.venue_bookings ? [{ bookingId: row.venue_bookings.id, start: row.venue_bookings.start_time.slice(0, 5) }] : []))
    .sort((a, b) => a.start.localeCompare(b.start));
  // One card per booking, even if a row came twice.
  return games.filter((g, i) => games.findIndex((x) => x.bookingId === g.bookingId) === i);
}

// ---- The booking's Menu button -------------------------------------------------

/** order: the game day, so the menu to order from with the booking (the
 *  server still says what can be ordered and when); readOnly: another day,
 *  the venue's menu to look at. */
export type BookingMenu = { mode: 'order' | 'readOnly'; venueId: string };

type BookingForMenu = { id: string; status: string; booking_day: string };

/** The Menu button on the booking and after paying (spec 13, "In-app orders
 *  from the venue's menu"): a confirmed booking at a venue with a menu, up
 *  to the end of its game. Whether it is the game day is the server's own
 *  check (venue_order_menu's no_booking_today, in Cyprus time); a day that
 *  is past, or ordering_closed on the day, is a game that's over. Null: no
 *  button. */
export async function fetchBookingMenu(booking: BookingForMenu, venueId: string, now: Date): Promise<BookingMenu | null> {
  if (booking.status !== 'confirmed' || booking.booking_day < cyprusDateKey(now)) return null;
  try {
    const { data, error } = await fetchOrderMenu(booking.id);
    if (error || !data || data.items.length === 0 || data.reason === 'ordering_closed') return null;
    return { mode: data.reason === 'no_booking_today' ? 'readOnly' : 'order', venueId };
  } catch {
    return null;
  }
}

/** Where the Menu button goes: only the order menu carries the booking. */
export function bookingMenuRoute(menu: BookingMenu, bookingId: string) {
  return {
    pathname: '/venue/menu' as const,
    params: menu.mode === 'order' ? { venueId: menu.venueId, bookingId } : { venueId: menu.venueId },
  };
}

/** fetchBookingMenu for a screen: null until the server answers. */
export function useBookingMenu(booking: BookingForMenu, venueId: string, now: Date): BookingMenu | null {
  const [menu, setMenu] = useState<BookingMenu | null>(null);
  const day = cyprusDateKey(now);
  useEffect(() => {
    let current = true;
    void fetchBookingMenu(booking, venueId, now).then((found) => {
      if (current) setMenu(found);
    });
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asked again when the booking or the Cyprus day changes
  }, [booking.id, booking.status, booking.booking_day, venueId, day]);
  return menu;
}
