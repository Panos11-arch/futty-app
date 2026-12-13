// On a booking in the venue dashboard (spec 13, "Moving bookings, refunds
// until kickoff and phone numbers", section 3): Move, which opens the Move
// sheet (also the screen-reader path for every move, since dragging on the
// calendar needs a finger), and the booking's moves from booking_moves:
// who, when, from and to, newest first by seq.
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, ListRow, SectionHeader } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { fetchMoveHistory, moveHistoryLines, type MoveHistoryRow } from '@/lib/venue-move';
import type { BoardPitch } from '@/lib/venue-today';

export type MoveSectionProps = {
  bookingId: string;
  /** The booking is still on (the server decides the rest). */
  canMove: boolean;
  pitches: BoardPitch[];
  /** The viewer: staff are only the venue's owner today. */
  me: { id: string; name: string | null } | null;
  onMove: () => void;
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

  return (
    <>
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
});
