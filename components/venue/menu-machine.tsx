// The venue's menu as a vending machine (P3b; spec 13 "In-app orders from the
// venue's menu": "opens the menu as a vending-machine-style page"; the
// "Futty new features" canvas, row 3). A night panel titled FUTTY BAR with
// "Tap to add", and a 3-column grid of tiles: the slot code (A1, A2, A3,
// B1…), a picture by kind, the name and the server's price; a tile picked
// shows ×N and a highlighted border. Alcohol shows "Order at the bar" and
// can't be added.
//
// OrderMenuView is the page for a player with a booking there today: Bring
// it (Before kickoff | After the match, only what the server says is open),
// and a bottom bar with the server's quote ("2 items €5.00 + service fee
// €0.33", the total, "Pay €5.33 · after the match"). With nothing picked:
// "Tap something to add it". The app never works out the fee or a total.
//
// ReadOnlyMenuView is the same grid for anyone else (Panos, 10 December),
// from the venue page's menu, with "You can order here with a booking that day."
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Banner, Button, EmptyState, IconSymbol, SegmentedControl, SkeletonBlock, Text } from '@/components/ui';
import { DISABLED_OPACITY } from '@/components/ui/foundation';
import { radius, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { formatEuros } from '@/lib/money/format';
import { makeStyles, useTheme } from '@/lib/theme';
import {
  basketCount,
  basketLine,
  GRID_COLUMNS,
  orderErrorLine,
  payLabel,
  slotCode,
  tileIcon,
  timingLabel,
  type Basket,
  type OrderMenu,
  type OrderQuote,
  type OrderTiming,
} from '@/lib/venue-orders';

/** A tile: what the grid needs of an item. */
export type MachineItem = {
  id: string;
  name: string;
  category: string | null;
  price_cents: number | null;
  is_alcohol: boolean;
  /** Can be added to the basket. */
  orderable: boolean;
};

export function MenuGrid({
  items,
  basket = {},
  onAdd,
  onTake,
}: {
  items: MachineItem[];
  basket?: Basket;
  /** Absent: the grid can't be ordered from. */
  onAdd?: (itemId: string) => void;
  onTake?: (itemId: string) => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  return (
    <View style={styles.machine} testID="menu-machine">
      <View style={styles.machineTop}>
        <Text variant="headline" tone="onNight" accessibilityRole="header">
          {t('venueOrders.menu.machine')}
        </Text>
        {onAdd ? (
          <Text variant="caption" tone="onNightMuted">
            {t('venueOrders.menu.tapToAdd')}
          </Text>
        ) : null}
      </View>
      <View style={styles.grid}>
        {items.map((item, index) => {
          const count = basket[item.id] ?? 0;
          const canAdd = !!onAdd && item.orderable;
          const code = slotCode(index);
          const price = item.is_alcohol
            ? t('venueOrders.menu.atTheBar')
            : item.price_cents !== null
              ? formatEuros(item.price_cents)
              : t('venueSetup.menu.noPrice');
          return (
            <View key={item.id} style={styles.cell}>
              <Pressable
                testID={`tile-${code}`}
                accessibilityRole="button"
                accessibilityLabel={t('venueOrders.menu.tileLabel', { code, name: item.name, price })}
                accessibilityHint={canAdd ? t('venueOrders.menu.tapToAdd') : undefined}
                accessibilityState={{ disabled: !canAdd, selected: count > 0 }}
                disabled={!canAdd}
                onPress={() => onAdd?.(item.id)}
                onLongPress={count > 0 ? () => onTake?.(item.id) : undefined}
                style={({ pressed }) => [
                  styles.tile,
                  count > 0 && styles.tilePicked,
                  !!onAdd && !item.orderable && styles.tileOff,
                  pressed && styles.pressed,
                ]}>
                <View style={styles.tileTop}>
                  <Text variant="caption" tone="onNightMuted" tabular>
                    {code}
                  </Text>
                  {count > 0 ? (
                    <Text variant="caption" tone="onNight" testID={`tile-${code}-count`}>
                      {t('venueOrders.menu.count', { n: count })}
                    </Text>
                  ) : null}
                </View>
                <IconSymbol name={tileIcon(item)} size={24} color={colors.green} />
                <Text variant="callout" tone="onNight" numberOfLines={2}>
                  {item.name}
                </Text>
                <Text variant="caption" tone={item.is_alcohol ? 'onNightMuted' : 'onNight'} tabular>
                  {price}
                </Text>
              </Pressable>
              {count > 0 && onTake ? (
                <Button
                  testID={`tile-${code}-take`}
                  label={t('venueOrders.menu.takeOne')}
                  accessibilityLabel={t('venueOrders.menu.takeOneLabel', { name: item.name })}
                  variant="plain"
                  size="sm"
                  onPress={() => onTake(item.id)}
                />
              ) : null}
            </View>
          );
        })}
      </View>
    </View>
  );
}

export type QuoteState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; quote: OrderQuote }
  | { status: 'error'; code: string };

export type OrderMenuState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; menu: OrderMenu };

export function OrderMenuView({
  state,
  subtitle,
  basket,
  timing,
  quote,
  paying,
  payError,
  onAdd,
  onTake,
  onTiming,
  onPay,
  onRetry,
}: {
  state: OrderMenuState;
  /** "Demo Arena · Pitch 2, Sat 12 Dec 18:00"; null until it's read. */
  subtitle: string | null;
  basket: Basket;
  timing: OrderTiming | null;
  quote: QuoteState;
  paying: boolean;
  payError: string | null;
  onAdd: (itemId: string) => void;
  onTake: (itemId: string) => void;
  onTiming: (timing: OrderTiming) => void;
  onPay: () => void;
  onRetry: () => void;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();

  if (state.status === 'loading') return <MenuLoading />;
  if (state.status === 'error') {
    return (
      <View style={styles.padded}>
        <Banner
          tone="danger"
          message={t('venueOrders.menu.loadFailed')}
          action={{ label: t('ui.tryAgain'), onPress: onRetry }}
        />
      </View>
    );
  }

  const { menu } = state;
  const open: OrderTiming[] = [
    ...(menu.can_order_before_kickoff ? (['before_kickoff'] as const) : []),
    ...(menu.can_order_after_match ? (['after_match'] as const) : []),
  ];
  const canOrder = open.length > 0;
  const count = basketCount(basket);

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} testID="order-menu">
        {subtitle ? (
          <Text variant="callout" tone="inkMuted" testID="menu-subtitle">
            {subtitle}
          </Text>
        ) : null}
        {!canOrder ? (
          <Banner tone="info" message={orderErrorLine(menu.reason ?? 'ordering_closed')} />
        ) : null}
        {menu.items.length === 0 ? (
          <EmptyState icon="cup.and.saucer.fill" message={t('venueOrders.menu.empty')} />
        ) : (
          <MenuGrid items={menu.items} basket={basket} onAdd={canOrder ? onAdd : undefined} onTake={onTake} />
        )}
        {canOrder && menu.items.length > 0 ? (
          <View style={styles.section}>
            <Text variant="headline">{t('venueOrders.menu.bringIt')}</Text>
            <SegmentedControl
              accessibilityLabel={t('venueOrders.menu.bringIt')}
              options={open.map((value) => ({ value, label: timingLabel(value), testID: `timing-${value}` }))}
              value={timing ?? open[0]}
              onChange={(value) => onTiming(value as OrderTiming)}
            />
          </View>
        ) : null}
      </ScrollView>

      {canOrder && menu.items.length > 0 ? (
        <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, space.lg) }]} testID="menu-bar">
          {count === 0 ? (
            <Text variant="callout" tone="inkMuted" testID="menu-nothing">
              {t('venueOrders.menu.nothingPicked')}
            </Text>
          ) : quote.status === 'ready' ? (
            <>
              <View style={styles.barTop}>
                <Text variant="callout" tone="inkMuted" style={styles.grow} testID="menu-basket-line">
                  {basketLine(count, quote.quote)}
                </Text>
                <Text variant="headline" tabular testID="menu-total">
                  {formatEuros(quote.quote.total_cents)}
                </Text>
              </View>
              <Button
                testID="menu-pay"
                label={payLabel(quote.quote.total_cents, timing ?? open[0])}
                loading={paying}
                fullWidth
                onPress={onPay}
              />
            </>
          ) : quote.status === 'error' ? (
            <Text tone="danger" accessibilityRole="alert" testID="menu-quote-error">
              {orderErrorLine(quote.code)}
            </Text>
          ) : (
            <SkeletonBlock width="100%" height={48} />
          )}
          {payError ? (
            <Text tone="danger" accessibilityRole="alert" testID="menu-pay-error">
              {payError}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** The menu while it loads: the grid's skeleton, never a blank screen (bug
 *  hunt 1a, bug 26: the read-only menu showed nothing for seconds). */
export function MenuLoading() {
  const styles = useStyles();
  return (
    <View style={styles.padded} testID="menu-loading">
      <SkeletonBlock width="100%" height={320} />
    </View>
  );
}

export function ReadOnlyMenuView({ items }: { items: MachineItem[] }) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <ScrollView contentContainerStyle={styles.content} testID="read-only-menu">
      <Banner tone="info" message={t('venueOrders.menu.bookToOrder')} />
      {items.length === 0 ? <EmptyState icon="cup.and.saucer.fill" message={t('venueOrders.menu.empty')} /> : <MenuGrid items={items} />}
    </ScrollView>
  );
}

const useStyles = makeStyles(({ colors, hairline }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: space.lg, gap: space.lg },
  padded: { padding: space.lg },
  section: { gap: space.sm },
  machine: { backgroundColor: colors.night, borderRadius: radius.card, padding: space.md, gap: space.md },
  machineTop: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -space.xs },
  cell: { width: `${100 / GRID_COLUMNS}%`, padding: space.xs },
  tile: {
    flexGrow: 1,
    gap: space.xs,
    padding: space.sm,
    borderRadius: radius.card,
    borderWidth: hairline * 2,
    borderColor: colors.onNightPill,
    backgroundColor: colors.onNightPill,
  },
  tilePicked: { borderColor: colors.green, borderWidth: 2 },
  tileOff: { opacity: DISABLED_OPACITY },
  tileTop: { flexDirection: 'row', justifyContent: 'space-between' },
  pressed: { opacity: 0.8 },
  bar: {
    gap: space.sm,
    paddingTop: space.md,
    paddingHorizontal: space.lg,
    backgroundColor: colors.surface,
    borderTopWidth: hairline,
    borderTopColor: colors.border,
  },
  barTop: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  grow: { flex: 1 },
}));
