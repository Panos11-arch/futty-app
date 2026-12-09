import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AuthField } from '@/components/auth-form';
import { useTextScale } from '@/components/games/use-text-scale';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { space, tabular } from '@/constants/futty-theme';
import { cancelBooking, logBookingResult } from '@/lib/booking-actions';
import { describeBookingError } from '@/lib/booking-errors';
import { dateKeyToDate, dayLabel } from '@/lib/days';
import { useTranslation } from '@/lib/i18n';
import type { MyBooking } from '@/lib/use-my-bookings';

/** A plain booking (no opponent team, so no friendly_matches/league_fixtures
 *  row at all) — logging just derives won/drawn/lost from the two scores,
 *  self-reported since there's no other side to agree it with. Shown
 *  (capped) on the home screen and in full on app/previous-games.tsx — the
 *  venue name is required, not optional, since several of a captain's own
 *  unscored bookings can otherwise look identical (same day, same format).
 *
 *  Also offers "Cancel booking" — the only other place that action lives
 *  (app/my-bookings.tsx) only shows bookings that haven't happened yet, so a
 *  past booking you don't want to (or can't) log a score for had no way to
 *  be cancelled at all. cancel_booking has no time restriction, and
 *  useMyUnscoredBookings already excludes cancelled rows, so cancelling here
 *  is what makes the prompt disappear on the next reload. */
export function BookingResultForm({
  booking,
  venueName,
  onSubmitted,
}: {
  booking: MyBooking;
  venueName: string;
  onSubmitted: () => void;
}) {
  const { t } = useTranslation();
  const [goalsFor, setGoalsFor] = useState('');
  const [goalsAgainst, setGoalsAgainst] = useState('');
  const [action, setAction] = useState<'log' | 'cancel' | null>(null);
  const [error, setError] = useState<string | null>(null);
  // R5c part 2: the score boxes are pills that widen with the text size, as
  // on the fixture score form, and the row wraps when it has to.
  const { scale } = useTextScale();
  const inputWidth = { width: Math.ceil(SCORE_WIDTH * Math.max(1, scale)) };

  async function submit() {
    if (!goalsFor.trim() || !goalsAgainst.trim() || action) return;

    setAction('log');
    setError(null);
    const { error: submitError } = await logBookingResult({
      bookingId: booking.id,
      goalsFor: Number(goalsFor),
      goalsAgainst: Number(goalsAgainst),
    });
    setAction(null);

    if (submitError) {
      setError(describeBookingError(submitError));
    } else {
      onSubmitted();
    }
  }

  async function cancel() {
    if (action) return;

    setAction('cancel');
    setError(null);
    const { error: cancelError } = await cancelBooking(booking.id);
    setAction(null);

    if (cancelError) {
      setError(describeBookingError(cancelError));
    } else {
      onSubmitted();
    }
  }

  return (
    <View style={styles.form}>
      <Text variant="callout" tabular>
        {venueName} · {dayLabel(dateKeyToDate(booking.booking_day))} · {booking.start_time.slice(0, 5)} ·{' '}
        {booking.format}
      </Text>
      <View style={styles.inputsRow}>
        <AuthField
          value={goalsFor}
          onChangeText={setGoalsFor}
          placeholder="0"
          keyboardType="number-pad"
          accessibilityLabel={t('match.bookingResult.yourGoals')}
          style={[styles.scoreInput, inputWidth]}
        />
        <Text variant="body" tone="inkMuted">
          –
        </Text>
        <AuthField
          value={goalsAgainst}
          onChangeText={setGoalsAgainst}
          placeholder="0"
          keyboardType="number-pad"
          accessibilityLabel={t('match.bookingResult.theirGoals')}
          style={[styles.scoreInput, inputWidth]}
        />
        <Button
          label={t('match.bookingResult.log')}
          onPress={submit}
          disabled={!goalsFor.trim() || !goalsAgainst.trim() || action === 'cancel'}
          loading={action === 'log'}
        />
      </View>
      {error ? (
        <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <Button
        label={t('match.bookingResult.cancelBooking')}
        variant="secondary"
        onPress={cancel}
        disabled={action === 'log'}
        loading={action === 'cancel'}
      />
    </View>
  );
}

/** A score box's width at 100% text, as before. */
const SCORE_WIDTH = space.xxl + space.lg;

const styles = StyleSheet.create({
  form: { gap: space.sm },
  inputsRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  scoreInput: { textAlign: 'center', paddingHorizontal: space.sm, ...tabular },
});
