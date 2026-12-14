// On a booking in the venue dashboard (spec 13, "Moving bookings, refunds
// until kickoff and phone numbers", section 3): Move, which opens the Move
// sheet (also the screen-reader path for every move, since dragging on the
// calendar needs a finger), and the booking's moves from booking_moves:
// who, when, from and to, newest first by seq. While a move to a bigger
// format waits for the booker to pay (section 4): «Αναμονή πληρωμής», the
// deadline, the server's amount and where the booking goes once paid.
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { FactPill } from '@/components/booking/booking-pills';
import { Button, Card, ListRow, SectionHeader, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { fetchMoveHistory, moveHistoryLines, waitWords, type FormatWait, type MoveHistoryRow } from '@/lib/venue-move';
import type { BoardPitch } from '@/lib/venue-today';

export type MoveSectionProps = {
  bookingId: string;
  /** The booking is still on (the server decides the rest). */
  canMove: boolean;
  pitches: BoardPitch[];
  /** The viewer: staff are only the venue's owner today. */
  me: { id: string; name: string | null } | null;
  onMove: () => void;
  /** The booking's open format change (booking_format_moves), or null. */
  wait?: FormatWait | null;
  /** A new value reads the history again (after a move). */
  reloadKey?: number;
  /** For tests; the dashboard uses the clock. */
  now?: Date;
  loadHistory?: (bookingId: string) => Promise<{ data: MoveHistoryRow[] } | { error: string }>;
};

export function MoveSection({
  bookingId,
  canMove,
  pitches,
  me,
  onMove,
  wait = null,
  reloadKey = 0,
  now,
  loadHistory = fetchMoveHistory,
}: MoveSectionProps) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<MoveHistoryRow[]>([]);

  useEffect(() => {
    let alive = true;
    void loadHistory(bookingId).then((loaded) => {
      if (alive) setRows('data' in loaded ? loaded.data : []);
    });
    return () => {
      alive = false;
    };
  }, [bookingId, loadHistory, reloadKey]);

  const lines = moveHistoryLines(rows, pitches, me, now ?? new Date());
  const waiting = wait ? waitWords(wait, pitches, now ?? new Date()) : null;

  return (
    <>
      {waiting ? (
        <Card testID="booking-move-wait" style={styles.wait}>
          <Text variant="headline">{waiting.title}</Text>
          <View style={styles.facts}>
            <FactPill label={waiting.payBy} wrap />
            <FactPill label={waiting.amount} wrap />
            <FactPill label={waiting.format} wrap />
          </View>
          <Text variant="callout" tone="inkMuted">
            {waiting.to}
          </Text>
        </Card>
      ) : null}
      {canMove ? (
        <View style={styles.move}>
          <Button
            testID="booking-move"
            label={t('venueToday.move.button')}
            accessibilityLabel={t('venueToday.move.buttonLabel')}
            icon="arrow.right"
            variant="secondary"
            size="sm"
            onPress={onMove}
          />
        </View>
      ) : null}
      {lines.length > 0 ? (
        <View testID="booking-move-history" style={styles.history}>
          <SectionHeader title={t('venueToday.move.history')} />
          {lines.map((line) => (
            <ListRow
              key={line.key}
              testID={`booking-move-${line.key}`}
              variant="pill"
              leading={{ icon: 'clock.fill' }}
              title={line.change}
              subtitle={line.by}
            />
          ))}
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  move: { alignSelf: 'flex-start' },
  history: { gap: space.sm },
  wait: { gap: space.sm },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
