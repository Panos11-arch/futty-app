// The venue page's Book tab (S5; 03-venue-book-tab): format, players per
// side where 6 v 6 is allowed, the day strip (the account's window, from the
// server), the game length, the day's times (taken ones struck through), then
// Booking v2's pitch list for the chosen time with the server's prices. The
// page's sticky bar opens the payment sheet. Every free time, pitch and price
// comes from the server; this view only shows them. R5b (Futty Redesign 2):
// the days as circles under their two-letter weekday, the chosen one filled;
// the times as pills, a taken one greyed, struck through and not tappable.
import type { ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { PitchRow } from '@/components/booking/checkout-choice';
import { Banner, Chip, ListRow, SectionHeader, SegmentedControl, SkeletonBlock, Text } from '@/components/ui';
import { DISABLED_OPACITY, MIN_TOUCH } from '@/components/ui/foundation';
import { IconCircle } from '@/components/venue/icon-circle';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import {
  dateStrip,
  GAME_LENGTHS,
  offeredLengths,
  showPlayersPerSide,
  type LoadState,
  type SearchOptions,
} from '@/lib/booking-search';
import { pitchDetails, type FreePitch } from '@/lib/booking-v2';
import { laRouletaPossible, type LaRouletaQuote } from '@/lib/la-rouleta';
import { formatEuros } from '@/lib/money/format';
import { spokenEuros } from '@/lib/payments-activity';
import type { VenueFormatsState, VenueSlotsState } from '@/lib/use-venue-slots';
import { bookTimes, dayCell, type BookSelection } from '@/lib/venue-book';
import { formatLabel } from '@/lib/venue-today';

export type VenueBookProps = {
  options: LoadState<SearchOptions>;
  formats: VenueFormatsState;
  slots: VenueSlotsState;
  /** venue_free_pitches for the chosen time; null until a time is chosen. */
  pitches: LoadState<FreePitch[]> | null;
  selection: BookSelection;
  onSelect: (selection: BookSelection) => void;
  /** The pitch tapped, by its ids joined with commas; null = the first free one. */
  pitchKey: string | null;
  onPitch: (key: string) => void;
  /** Continue, with the chosen pitch's key. */
  onContinue: (pitchKey: string) => void;
  onRetry: () => void;
  /** The weather strip for the chosen time (P11). */
  weather?: ReactNode;
  /** The debt banner's words when the player can't book (spec 13, "Debt"). */
  debtMessage?: string | null;
  onPayOwed?: () => void;
  /** For tests; the screen uses the clock. */
  now?: Date;
  /** P4a: book this format and time as a La Rouleta (two pitches, 2 hours,
   *  4 teams). Shown once a format and time are chosen, and only where
   *  laRouleta says one is possible. */
  onLaRouleta?: () => void;
  /** la_rouleta_quote for the chosen day, time and format; null until a
   *  time is chosen (bug, 11 December: a combination never counts, so a 7x7
   *  made of two 5-a-sides has no La Rouleta). */
  laRouleta?: LoadState<LaRouletaQuote> | null;
  /** P3b: "Food and drinks for your game", above the times; only for a
   *  player with a booking here today. */
  orderCard?: ReactNode;
};

const PLAYERS_PER_SIDE = [
  { value: '5', labelKey: 'venuePage.book.fiveVFive', testID: 'venue-sides-5' },
  { value: '6', labelKey: 'venuePage.book.sixVSix', testID: 'venue-sides-6' },
] as const;

/** The pitch the bar and Continue use: the one tapped, or the first free one. */
export function chosenPitch(book: Pick<VenueBookProps, 'pitches' | 'pitchKey'>): FreePitch | null {
  if (!book.pitches || book.pitches.status !== 'ready') return null;
  const free = book.pitches.data;
  return free.find((p) => p.pitch_ids.join(',') === book.pitchKey) ?? free[0] ?? null;
}

export function VenueBookTab({ book, allowsSixOnFive }: { book: VenueBookProps; allowsSixOnFive: boolean }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { options, formats, selection, onSelect } = book;
  const set = (patch: Partial<BookSelection>) => onSelect({ ...selection, ...patch });
  const chosen = chosenPitch(book);
  const retry = <Banner tone="danger" message={t('venuePage.book.loadFailed')} action={{ label: t('ui.tryAgain'), onPress: book.onRetry }} />;

  if (options.status === 'loading' || formats.status === 'loading' || formats.status === 'idle') {
    return (
      <View style={styles.tab} testID="venue-book-loading">
        <SkeletonBlock width="100%" height={MIN_TOUCH} rounded="control" />
        <SkeletonBlock width="100%" height={MIN_TOUCH * 2} />
      </View>
    );
  }
  if (options.status === 'error' || formats.status === 'error') return retry;

  const days = dateStrip(options.data.today, options.data.window_days);
  const sides = showPlayersPerSide(selection.format, allowsSixOnFive);
  // The lengths the server offers (booking_search_options); the app's own
  // list only if an older server sends none.
  const offered = offeredLengths(options.data);
  const lengths: readonly number[] = offered.length > 0 ? offered : GAME_LENGTHS;
  const now = book.now ?? new Date();

  return (
    <View style={styles.tab}>
      {book.debtMessage ? (
        <Banner
          tone="danger"
          message={book.debtMessage}
          action={book.onPayOwed ? { label: t('venuePage.book.payOwed'), onPress: book.onPayOwed } : undefined}
        />
      ) : null}
      {book.orderCard ?? null}

      <View style={styles.section}>
        <SectionHeader title={t('venuePage.book.format')} />
        <View style={styles.wrap}>
          {formats.formats.map((f) => (
            <Chip
              key={f}
              testID={`venue-format-${f}`}
              label={formatLabel(f)}
              selected={selection.format === f}
              onPress={() => set({ format: f, start: null, playersPerSide: 5 })}
            />
          ))}
        </View>
        {sides ? (
          <SegmentedControl
            accessibilityLabel={t('venuePage.book.playersPerSide')}
            options={PLAYERS_PER_SIDE.map(({ value, labelKey, testID }) => ({ value, label: t(labelKey), testID }))}
            value={String(selection.playersPerSide) as '5' | '6'}
            onChange={(v) => set({ playersPerSide: v === '6' ? 6 : 5, start: null })}
          />
        ) : null}
      </View>

      <View style={styles.section}>
        <SectionHeader title={t('venuePage.book.day')} />
        <ScrollView testID="venue-days" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.days}>
          {days.map((day) => {
            const cell = dayCell(day);
            const selected = day === selection.day;
            return (
              <Pressable
                key={day}
                testID={`venue-day-${day}`}
                accessibilityRole="button"
                accessibilityLabel={cell.label}
                accessibilityState={{ selected }}
                onPress={() => set({ day, start: null })}
                style={styles.day}>
                <Text variant="caption" tone="inkMuted">
                  {cell.weekday.slice(0, 2)}
                </Text>
                <View testID={`venue-daycircle-${day}`} style={[styles.dayCircle, selected && styles.daySelected]}>
                  <Text variant="headline" tabular style={selected ? styles.onSelected : undefined}>
                    {cell.date}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <View style={styles.section}>
        <SectionHeader title={t('venuePage.book.timeTitle', { minutes: selection.minutes })} />
        {lengths.length > 1 ? (
          <View style={styles.wrap}>
            {lengths.map((m) => (
              <Chip
                key={m}
                testID={`venue-length-${m}`}
                label={t('venuePage.book.minutes', { minutes: m })}
                selected={selection.minutes === m}
                onPress={() => set({ minutes: m, start: null })}
              />
            ))}
          </View>
        ) : null}
        <Times book={book} now={now} retry={retry} />
      </View>

      {/* Bug hunt 1a, bug 7 (Panos): right under the times, not under the
          pitch list, so it shows without scrolling. */}
      {selection.start &&
      selection.format &&
      book.onLaRouleta &&
      book.laRouleta?.status === 'ready' &&
      laRouletaPossible(book.laRouleta.data) ? (
        <LaRouletaRow onPress={book.onLaRouleta} />
      ) : null}

      {selection.start ? (
        <View style={styles.section}>
          <SectionHeader title={t('venuePage.book.pitch')} />
          {!book.pitches || book.pitches.status === 'loading' ? (
            <SkeletonBlock width="100%" height={MIN_TOUCH + space.lg} rounded="control" />
          ) : book.pitches.status === 'error' ? (
            retry
          ) : book.pitches.data.length === 0 ? (
            <Text variant="body" tone="inkMuted">
              {t('venuePage.book.noPitch')}
            </Text>
          ) : (
            book.pitches.data.map((p, i) => (
              <PitchRow
                key={p.pitch_ids.join(',')}
                testID={`venue-book-pitch-${i + 1}`}
                label={p.label}
                details={pitchDetails(p)}
                price={formatEuros(p.price_cents)}
                selected={p === chosen}
                onPress={() => book.onPitch(p.pitch_ids.join(','))}
              />
            ))
          )}
        </View>
      ) : null}

      {/* The forecast for the chosen time (P11; restyled in S17). */}
      <View testID="weather-strip-slot">{selection.start ? book.weather : null}</View>
    </View>
  );
}

/** P4a: the way into a La Rouleta at the chosen format and time. */
function LaRouletaRow({ onPress }: { onPress: () => void }) {
  const { t } = useTranslation();
  return (
    <ListRow
      variant="pill"
      title={t('laRouleta.entry')}
      subtitle={t('laRouleta.entryHint')}
      leading={{ circle: <IconCircle icon="soccerball" tone="events" testID="venue-la-rouleta-icon" /> }}
      chevron
      onPress={onPress}
      testID="venue-la-rouleta"
    />
  );
}

function Times({ book, now, retry }: { book: VenueBookProps; now: Date; retry: ReactNode }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { slots, selection } = book;
  if (slots.status === 'loading' || slots.status === 'idle') {
    return <SkeletonBlock width="100%" height={MIN_TOUCH * 2} />;
  }
  if (slots.status === 'error') return <>{retry}</>;
  if (slots.status === 'closed') {
    return (
      <Text variant="body" tone="inkMuted">
        {t('venuePage.book.closedDay')}
      </Text>
    );
  }
  const times = bookTimes(slots.slots, selection.day, now);
  if (times.length === 0) {
    return (
      <Text variant="body" tone="inkMuted">
        {t('venuePage.book.noTimes')}
      </Text>
    );
  }
  // The server's price for each free time (venue_free_slots), shown as it comes.
  const priceAt = new Map(slots.slots.map((s) => [s.start, s.priceCents]));
  return (
    <View style={styles.times}>
      {times.map((time) => {
        const selected = time.start === selection.start;
        const price = time.taken ? null : (priceAt.get(time.start) ?? null);
        return (
          <Pressable
            key={time.start}
            testID={`venue-time-${time.start.replace(':', '')}`}
            accessibilityRole="button"
            accessibilityLabel={
              time.taken
                ? t('venuePage.book.takenLabel', { time: time.start })
                : price !== null
                  ? t('venuePage.book.priceLabel', { time: time.start, price: spokenEuros(price) })
                  : time.start
            }
            accessibilityState={{ selected, disabled: time.taken }}
            disabled={time.taken}
            onPress={() => {
              if (!time.taken) book.onSelect({ ...selection, start: time.start });
            }}
            style={[styles.time, selected && styles.timeSelected, time.taken && styles.timeTaken]}>
            <Text
              variant="callout"
              tone={time.taken ? 'inkMuted' : 'ink'}
              tabular
              style={[time.taken && styles.struck, selected && styles.onSelected]}>
              {time.start}
            </Text>
            {price !== null ? (
              <Text
                testID={`venue-time-${time.start.replace(':', '')}-price`}
                variant="caption"
                tone="inkMuted"
                tabular
                style={selected ? styles.onSelected : undefined}>
                {formatEuros(price)}
              </Text>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles(({ colors, hairline }) => ({
  tab: { gap: space.xl },
  section: { gap: space.md },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  days: { gap: space.sm },
  day: { alignItems: 'center', gap: space.xs, minWidth: MIN_TOUCH },
  // A 44pt circle that grows with the text, never cutting the date.
  dayCircle: {
    minWidth: controlSize.circle.md,
    minHeight: controlSize.circle.md,
    paddingHorizontal: space.xs,
    borderRadius: radius.pill,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  daySelected: { backgroundColor: colors.selectedFill, borderColor: colors.selectedFill },
  onSelected: { color: colors.onSelected },
  times: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  time: {
    minHeight: controlSize.chip,
    paddingHorizontal: space.lg,
    paddingVertical: space.xs,
    borderRadius: radius.pill,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timeSelected: { backgroundColor: colors.selectedFill, borderColor: colors.selectedFill },
  timeTaken: { backgroundColor: colors.fill, borderColor: colors.fill, opacity: DISABLED_OPACITY },
  struck: { textDecorationLine: 'line-through' },
}));
