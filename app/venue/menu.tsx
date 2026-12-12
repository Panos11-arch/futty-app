// The venue's menu (P3b; spec 13 "In-app orders from the venue's menu").
// With a booking (bookingId: the player's game there today) it is the
// vending machine to order from: venue_order_menu says what can be ordered
// and when, venue_order_quote prices the basket each time it changes, and
// Pay goes through create-order-payment and Stripe's sheet (Apple Pay or
// card), then to Order sent. The order turns paid when Stripe's verified
// webhook says so. Without one, anyone sees the same grid from the venue
// page's menu, read-only (Panos, 10 December).
import { usePaymentSheet } from '@stripe/stripe-react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Banner } from '@/components/ui';
import {
  MenuLoading,
  OrderMenuView,
  ReadOnlyMenuView,
  type MachineItem,
  type OrderMenuState,
  type QuoteState,
} from '@/components/venue/menu-machine';
import type { PaymentSheet } from '@/lib/booking-checkout';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import { useVenuePage } from '@/lib/use-venue-page';
import {
  addToBasket,
  basketCount,
  fetchOrderGame,
  fetchOrderMenu,
  gameLine,
  keepOrderable,
  payOrder,
  quoteOrder,
  takeFromBasket,
  type Basket,
  type OrderGame,
  type OrderTiming,
} from '@/lib/venue-orders';

/** How long the basket rests before it is priced again. */
const QUOTE_WAIT_MS = 300;

export default function VenueMenuScreen() {
  const { t } = useTranslation();
  const { venueId, bookingId } = useLocalSearchParams<{ venueId?: string; bookingId?: string }>();
  return (
    <>
      <Stack.Screen options={{ title: t('venueOrders.menu.title') }} />
      {bookingId ? <OrderMenu bookingId={bookingId} /> : <ReadOnlyMenu venueId={venueId} />}
    </>
  );
}

function ReadOnlyMenu({ venueId }: { venueId?: string }) {
  const { t } = useTranslation();
  const { state, reload } = useVenuePage(venueId);
  // Bug 26: the skeleton while the venue's menu loads, not a blank screen.
  if (state.status === 'loading') return <MenuLoading />;
  if (state.status !== 'ready') {
    return (
      <Banner tone="danger" message={t('venueOrders.menu.loadFailed')} action={{ label: t('ui.tryAgain'), onPress: reload }} />
    );
  }
  // The venue page's menu has no alcohol flag (it predates P3a), and nothing is orderable here.
  const items: MachineItem[] = state.data.menu.map((i) => ({
    id: i.id,
    name: i.name,
    category: i.category,
    price_cents: i.price_cents,
    is_alcohol: false,
    orderable: false,
  }));
  return <ReadOnlyMenuView items={items} />;
}

function OrderMenu({ bookingId }: { bookingId: string }) {
  const [state, setState] = useState<OrderMenuState>({ status: 'loading' });
  const [game, setGame] = useState<OrderGame | null>(null);
  const [basket, setBasket] = useState<Basket>({});
  const [chosenTiming, setTiming] = useState<OrderTiming | null>(null);
  const [quote, setQuote] = useState<QuoteState>({ status: 'idle' });
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const loadCall = useRef(0);
  const quoteCall = useRef(0);

  const load = useCallback(async () => {
    const id = ++loadCall.current;
    setState({ status: 'loading' });
    const [menu, loadedGame] = await Promise.all([fetchOrderMenu(bookingId), fetchOrderGame(bookingId)]);
    if (id !== loadCall.current) return;
    setGame(loadedGame);
    if (menu.error || !menu.data) {
      setState({ status: 'error' });
      return;
    }
    const loaded = menu.data;
    setState({ status: 'ready', menu: loaded });
    setBasket((current) => keepOrderable(current, loaded.items));
  }, [bookingId]);

  useEffect(() => {
    void load();
    return () => {
      loadCall.current += 1;
    };
  }, [load]);

  // Only a timing the server says is open; the first open one until the player picks.
  const timing = useMemo<OrderTiming | null>(() => {
    if (state.status !== 'ready') return null;
    const open: OrderTiming[] = [];
    if (state.menu.can_order_before_kickoff) open.push('before_kickoff');
    if (state.menu.can_order_after_match) open.push('after_match');
    return chosenTiming && open.includes(chosenTiming) ? chosenTiming : (open[0] ?? null);
  }, [state, chosenTiming]);

  // The server prices the basket again whenever it or the timing changes.
  const basketKey = JSON.stringify(basket);
  useEffect(() => {
    const id = ++quoteCall.current;
    if (!timing || basketCount(basket) === 0) {
      setQuote({ status: 'idle' });
      return;
    }
    setQuote({ status: 'loading' });
    const wait = setTimeout(() => {
      void quoteOrder(bookingId, timing, basket).then(({ data, error }) => {
        if (id !== quoteCall.current) return;
        setQuote(error || !data ? { status: 'error', code: error?.message ?? 'unknown' } : { status: 'ready', quote: data });
      });
    }, QUOTE_WAIT_MS);
    return () => clearTimeout(wait);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the basket's contents are the key
  }, [bookingId, timing, basketKey]);

  const { initPaymentSheet, presentPaymentSheet } = usePaymentSheet();
  const sheet: PaymentSheet = useMemo(
    () => ({ init: (p) => initPaymentSheet(p), present: () => presentPaymentSheet() }),
    [initPaymentSheet, presentPaymentSheet],
  );

  async function pay() {
    if (paying || !timing || quote.status !== 'ready') return;
    setPaying(true);
    setPayError(null);
    const outcome = await payOrder(bookingId, timing, basket, sheet);
    setPaying(false);
    if (outcome.status === 'paid' && outcome.orderId) {
      haptic.success();
      router.replace({ pathname: '/venue/order-sent', params: { bookingId, orderId: outcome.orderId } });
    } else if (outcome.status === 'error') {
      setPayError(outcome.message);
    }
  }

  return (
    <OrderMenuView
      state={state}
      subtitle={game ? gameLine(game) : null}
      basket={basket}
      timing={timing}
      quote={quote}
      paying={paying}
      payError={payError}
      onAdd={(itemId) => {
        setPayError(null);
        setBasket((b) => addToBasket(b, itemId));
      }}
      onTake={(itemId) => {
        setPayError(null);
        setBasket((b) => takeFromBasket(b, itemId));
      }}
      onTiming={setTiming}
      onPay={() => void pay()}
      onRetry={() => void load()}
    />
  );
}
