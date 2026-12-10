// R6: Payments (Futty Redesign 2, 16 Payments; spec 13 "Seeing your money
// (Payments)"). The night hero with the total credit, the owed banner (Home's
// words), credit by venue with its expiry, then one activity list of every
// money movement with filter chips, paged from the server. Every amount is
// the server's, formatted only. R7b: Add credit in the hero (a venue picker)
// and on each venue's row (that venue), only while the server has it on.
import { FlatList, Pressable, View } from 'react-native';

import { FactPill } from '@/components/booking/booking-pills';
import {
  Avatar,
  Banner,
  Button,
  Chip,
  EmptyState,
  IconSymbol,
  SectionHeader,
  SkeletonBlock,
  SkeletonText,
  Text,
  type IconSymbolName,
} from '@/components/ui';
import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { controlSize, radius, space, type ColorName } from '@/constants/futty-theme';
import type { LoadState } from '@/lib/booking-search';
import { formatEuros } from '@/lib/money/format';
import {
  ACTIVITY_FILTERS,
  activityAccessibilityLabel,
  activityAmount,
  activityCircle,
  activityPill,
  activitySubtitle,
  activityTitle,
  creditExpiryLine,
  onHoldLabel,
  owedBannerVenue,
  spokenEuros,
  venueCountLabel,
  type ActivityFilter,
  type ActivityItem,
  type ActivityState,
  type CircleLook,
  type PaymentsOverview,
  type PillTone,
} from '@/lib/payments-activity';
import { t as translate, useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';
import { owedBannerMessage, type Owed } from '@/lib/use-owed';

/** The words when payments can't be loaded (today's, from All transactions).
 *  N4b-4c: a function (was the constant LOAD_ERROR). */
export function loadError(): string {
  return translate('payments.overview.loadError');
}

export type PaymentsViewProps = {
  overview: LoadState<PaymentsOverview>;
  /** my_owed, once loaded; null while loading or if it can't be (no banner). */
  owed: Owed | null;
  activity: ActivityState;
  filter: ActivityFilter;
  onFilter: (filter: ActivityFilter) => void;
  onLoadMore: () => void;
  onRetryOverview: () => void;
  onRetryActivity: () => void;
  onRefresh: () => void;
  refreshing: boolean;
  onOpenBooking: (bookingId: string) => void;
  onCards: () => void;
  onPayOwed: () => void;
  onBook: () => void;
  /** R7b: the server's credit_purchase_enabled; false hides Add credit. */
  addCredit: boolean;
  /** Add credit: null for the venue picker, or the venue whose row it was. */
  onAddCredit: (venueId: string | null) => void;
  /** For tests: "Today" is worked out from this. */
  now?: Date;
};

export function PaymentsView(props: PaymentsViewProps) {
  const styles = useStyles();
  const { activity, onLoadMore, onRefresh, refreshing, onOpenBooking, now } = props;
  const items = activity.status === 'ready' ? activity.items : [];
  return (
    <FlatList
      testID="payments-list"
      style={styles.screen}
      contentContainerStyle={styles.content}
      data={items}
      keyExtractor={(item) => item.id}
      refreshing={refreshing}
      onRefresh={onRefresh}
      onEndReached={onLoadMore}
      onEndReachedThreshold={0.5}
      ListHeaderComponent={<Header {...props} />}
      ListEmptyComponent={<ActivityEmpty {...props} />}
      ListFooterComponent={<ActivityFooter {...props} />}
      renderItem={({ item, index }) => (
        <ActivityRow
          item={item}
          first={index === 0}
          last={index === items.length - 1}
          onOpenBooking={onOpenBooking}
          now={now}
        />
      )}
    />
  );
}

function Header(props: PaymentsViewProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { overview, filter, onFilter } = props;
  return (
    <View style={styles.header}>
      <Hero
        overview={overview}
        onCards={props.onCards}
        onRetry={props.onRetryOverview}
        onAddCredit={props.addCredit ? () => props.onAddCredit(null) : undefined}
      />
      {props.owed ? <OwedLine owed={props.owed} onPay={props.onPayOwed} /> : null}
      {overview.status === 'ready' && overview.data.venues.length > 0 ? (
        <CreditByVenue overview={overview.data} onAddCredit={props.addCredit ? props.onAddCredit : undefined} />
      ) : null}
      <View style={styles.section}>
        <SectionHeader title={t('payments.overview.activity')} />
        <View style={styles.chips} testID="payments-filters">
          {ACTIVITY_FILTERS.map((f) => (
            <Chip
              key={f.key}
              testID={`payments-filter-${f.key}`}
              label={f.label}
              selected={filter === f.key}
              onPress={() => onFilter(f.key)}
            />
          ))}
        </View>
      </View>
    </View>
  );
}

// ---- The hero ----------------------------------------------------------------

function Hero({
  overview,
  onCards,
  onRetry,
  onAddCredit,
}: {
  overview: LoadState<PaymentsOverview>;
  onCards: () => void;
  onRetry: () => void;
  onAddCredit?: () => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  if (overview.status === 'loading') {
    return (
      <View testID="payments-hero-skeleton" style={styles.hero}>
        <SkeletonText lines={1} variant="headline" />
        <SkeletonBlock width="60%" height={controlSize.input} />
      </View>
    );
  }
  if (overview.status === 'error') {
    return <Banner tone="danger" message={loadError()} action={{ label: t('payments.tryAgain'), onPress: onRetry }} />;
  }
  const { total_credit_cents: total, venue_count: count } = overview.data;
  return (
    <View testID="payments-hero" style={styles.hero}>
      <Text variant="callout" tone="onNightMuted">
        {t('booking.v2.yourCredit')}
      </Text>
      <Text
        testID="payments-total"
        variant="display"
        tone="onNight"
        tabular
        accessibilityLabel={t('payments.overview.yourCreditLabel', { amount: spokenEuros(total) })}>
        {formatEuros(total)}
      </Text>
      <View style={styles.heroPills}>
        {count > 0 ? <FactPill onNight testID="payments-venue-count" label={venueCountLabel(count)} /> : null}
        <Pressable
          testID="payments-cards"
          accessibilityRole="button"
          accessibilityLabel={t('payments.overview.cards')}
          onPress={onCards}
          style={styles.heroPill}>
          <Text variant="headline" tone="onNight">
            {t('payments.overview.cards')}
          </Text>
        </Pressable>
        {onAddCredit ? (
          <Pressable
            testID="payments-add-credit"
            accessibilityRole="button"
            accessibilityLabel={t('payments.overview.addCredit')}
            onPress={onAddCredit}
            style={styles.heroPill}>
            <Text variant="headline" tone="onNight">
              {t('payments.overview.addCredit')}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

// ---- Owed --------------------------------------------------------------------

function OwedLine({ owed, onPay }: { owed: Owed; onPay: () => void }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const message = owedBannerMessage(owed);
  if (!message) return null;
  const venue = owedBannerVenue(owed);
  return (
    <View testID="payments-owed" style={styles.owed}>
      <View accessible accessibilityRole="alert" style={styles.owedText}>
        <IconSymbol name="info.circle.fill" size={ICON.regular} color={colors.warning} />
        <View style={styles.grow}>
          {venue ? (
            <Text variant="headline" tone="warning">
              {venue}
            </Text>
          ) : null}
          <Text variant="callout" tone="warning">
            {message}
          </Text>
        </View>
      </View>
      <Button testID="payments-owed-pay" label={t('payments.overview.pay')} variant="dark" size="sm" onPress={onPay} />
    </View>
  );
}

// ---- Credit by venue ---------------------------------------------------------

function CreditByVenue({
  overview,
  onAddCredit,
}: {
  overview: PaymentsOverview;
  onAddCredit?: (venueId: string) => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <View style={styles.section} testID="payments-credit">
      <SectionHeader title={t('payments.overview.creditByVenue')} />
      {overview.venues.map((venue) => {
        const line = creditExpiryLine(venue);
        // C1: credit frozen by a card dispute, not in the amount or the total.
        const onHold = onHoldLabel(venue);
        return (
          <View key={venue.venue_id} testID={`payments-credit-${venue.venue_id}`} style={styles.creditRow}>
            <View
              testID={`payments-credit-${venue.venue_id}-info`}
              accessible
              accessibilityLabel={
                onHold
                  ? t('payments.overview.creditRowOnHoldLabel', { name: venue.venue_name, amount: spokenEuros(venue.available_cents), line, onHold })
                  : t('payments.overview.creditRowLabel', { name: venue.venue_name, amount: spokenEuros(venue.available_cents), line })
              }
              style={styles.creditInfo}>
              <Avatar name={venue.venue_name} size={controlSize.circle.md} />
              <View style={styles.grow}>
                <Text variant="headline">{venue.venue_name}</Text>
                <Text variant="callout" tone="inkMuted" testID={`payments-credit-${venue.venue_id}-expiry`}>
                  {line}
                </Text>
                {onHold ? (
                  <View style={styles.pillRow}>
                    <TonePill testID={`payments-credit-${venue.venue_id}-on-hold`} label={onHold} tone="warning" />
                  </View>
                ) : null}
              </View>
              <Text variant="headline" tabular>
                {formatEuros(venue.available_cents)}
              </Text>
            </View>
            {onAddCredit ? (
              <Button
                testID={`payments-credit-${venue.venue_id}-add`}
                label={t('payments.overview.addCredit')}
                accessibilityLabel={t('payments.overview.addCreditAtLabel', { venue: venue.venue_name })}
                variant="secondary"
                size="sm"
                onPress={() => onAddCredit(venue.venue_id)}
              />
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

// ---- Activity ----------------------------------------------------------------

const CIRCLE: Record<CircleLook['tone'], { fill: ColorName; ink: ColorName }> = {
  positive: { fill: 'greenSoft', ink: 'positive' },
  neutral: { fill: 'fill', ink: 'ink' },
  danger: { fill: 'dangerLight', ink: 'danger' },
  warning: { fill: 'warningLight', ink: 'warning' },
};

const CIRCLE_ICON: Record<CircleLook['icon'], IconSymbolName> = {
  plus: 'plus',
  minus: 'minus',
  card: 'creditcard.fill',
  back: 'arrow.right',
  alert: 'exclamationmark.circle.fill',
};

const PILL: Record<PillTone, { fill: ColorName; tone: 'ink' | 'info' | 'warning' | 'positive' }> = {
  neutral: { fill: 'fill', tone: 'ink' },
  info: { fill: 'infoLight', tone: 'info' },
  warning: { fill: 'warningLight', tone: 'warning' },
  positive: { fill: 'greenSoft', tone: 'positive' },
};

export function TonePill({ label, tone, testID }: { label: string; tone: PillTone; testID?: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const look = PILL[tone];
  return (
    <View testID={testID} style={[styles.pill, { backgroundColor: colors[look.fill] }]}>
      <Text variant="caption" tone={look.tone} tabular>
        {label}
      </Text>
    </View>
  );
}

function ActivityCircle({ look, testID }: { look: CircleLook; testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const tint = CIRCLE[look.tone];
  return (
    <View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.circle, { backgroundColor: colors[tint.fill] }]}>
      <IconSymbol
        name={CIRCLE_ICON[look.icon]}
        size={ICON.regular}
        color={colors[tint.ink]}
        // A back arrow: the forward one, mirrored.
        style={look.icon === 'back' ? styles.mirrored : undefined}
      />
    </View>
  );
}

function ActivityRow({
  item,
  first,
  last,
  onOpenBooking,
  now,
}: {
  item: ActivityItem;
  first: boolean;
  last: boolean;
  onOpenBooking: (bookingId: string) => void;
  now?: Date;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const look = activityCircle(item);
  const pill = activityPill(item);
  const positive = item.counts && item.amount_cents > 0;
  const body = (
    <>
      <ActivityCircle look={look} testID={`activity-${item.id}-circle`} />
      <View style={styles.grow}>
        <Text variant="headline">{activityTitle(item)}</Text>
        <Text variant="callout" tone="inkMuted">
          {activitySubtitle(item, now)}
        </Text>
        <TonePill testID={`activity-${item.id}-pill`} label={pill.label} tone={pill.tone} />
      </View>
      <Text testID={`activity-${item.id}-amount`} variant="headline" tabular tone={positive ? 'positive' : 'ink'}>
        {activityAmount(item)}
      </Text>
    </>
  );
  const style = [styles.row, first && styles.first, last && styles.last];
  const label = activityAccessibilityLabel(item, now);
  if (item.booking_id) {
    const bookingId = item.booking_id;
    return (
      <Pressable
        testID={`activity-${item.id}`}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={t('payments.overview.openHint')}
        onPress={() => onOpenBooking(bookingId)}
        style={style}>
        {body}
      </Pressable>
    );
  }
  return (
    <View testID={`activity-${item.id}`} accessible accessibilityLabel={label} style={style}>
      {body}
    </View>
  );
}

/** What an empty list says under each filter but All. */
const EMPTY_FOR: Record<Exclude<ActivityFilter, 'all'>, string> = {
  credit: 'payments.overview.empty.credit',
  card: 'payments.overview.empty.card',
  owed: 'payments.overview.empty.owed',
};

function ActivityEmpty({ activity, filter, onRetryActivity, onBook }: PaymentsViewProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  if (activity.status === 'loading') {
    return (
      <View testID="payments-activity-skeleton" style={styles.skeleton}>
        <SkeletonText lines={4} />
      </View>
    );
  }
  if (activity.status === 'error') {
    return (
      <EmptyState
        icon="exclamationmark.circle.fill"
        message={loadError()}
        action={{ label: t('payments.tryAgain'), onPress: onRetryActivity }}
      />
    );
  }
  if (filter !== 'all') {
    return (
      <View style={styles.empty} testID="payments-empty">
        <EmptyState icon="doc.text.fill" message={t(EMPTY_FOR[filter])} />
      </View>
    );
  }
  // All: today's empty state from All transactions, its words and Book a pitch.
  return (
    <View style={styles.empty} testID="payments-empty">
      <EmptyState icon="doc.text.fill" message={t('payments.overview.empty.all')} />
      <Button testID="payments-book" label={t('home.actions.book')} variant="secondary" onPress={onBook} />
    </View>
  );
}

function ActivityFooter({ activity, onLoadMore }: PaymentsViewProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  if (activity.status !== 'ready') return null;
  if (activity.loadingMore) {
    return (
      <View testID="payments-more-skeleton" style={styles.footer}>
        <SkeletonBlock width="100%" height={controlSize.input} />
      </View>
    );
  }
  if (activity.moreFailed) {
    return (
      <View style={styles.footer}>
        <Banner tone="danger" message={loadError()} action={{ label: t('payments.tryAgain'), onPress: onLoadMore }} />
      </View>
    );
  }
  return null;
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: space.lg, paddingBottom: space.xxl },
  header: { gap: space.lg, paddingBottom: space.md },
  section: { gap: space.md },
  grow: { flex: 1, gap: space.xs },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap' },
  // The one night hero (radius 28).
  hero: { backgroundColor: colors.night, borderRadius: radius.hero, padding: space.xl, gap: space.sm },
  heroPills: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, marginTop: space.sm },
  heroPill: {
    minHeight: MIN_TOUCH,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.onNightPill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  owed: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: space.md,
    padding: space.md,
    paddingLeft: space.lg,
    borderRadius: radius.card,
    backgroundColor: colors.warningLight,
  },
  owedText: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  creditRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: space.sm,
    padding: space.sm,
    paddingRight: space.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  // Grows to the row's width, so at 200% text Add credit wraps below it.
  creditInfo: { flexGrow: 1, flexBasis: 0, minWidth: '60%', flexDirection: 'row', alignItems: 'center', gap: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  // The activity rows read as one white card (radius 24).
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    backgroundColor: colors.surface,
  },
  first: { borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, paddingTop: space.lg },
  last: { borderBottomLeftRadius: radius.card, borderBottomRightRadius: radius.card, paddingBottom: space.lg },
  circle: {
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mirrored: { transform: [{ scaleX: -1 }] },
  pill: {
    alignSelf: 'flex-start',
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.pill,
  },
  skeleton: { padding: space.lg, backgroundColor: colors.surface, borderRadius: radius.card },
  empty: { alignItems: 'center', gap: space.md },
  footer: { paddingTop: space.md },
}));
