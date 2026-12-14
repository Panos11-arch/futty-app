// On a booking in the venue dashboard (spec 13, "Moving bookings, refunds
// until kickoff and phone numbers", section 3): Move, which opens the Move
// sheet (also the screen-reader path for every move, since dragging on the
// calendar needs a finger), and the booking's moves from booking_moves:
// who, when, from and to, newest first by seq. While a move to a bigger
// format waits for the booker to pay (section 4): «Αναμονή πληρωμής», the
// deadline, the server's amount and where the booking goes once paid.
// iPhone retest, 14 December: the booking sheet puts Move beside «Πρότεινε
// άτομο» (MoveButton) and folds the moves under «Μετακινήσεις (N)».
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { FactPill } from '@/components/booking/booking-pills';
import { Button, Card, IconSymbol, ListRow, SectionHeader, Text, useToneColour } from '@/components/ui';
import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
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
  /** False: the owner shows Move itself (MoveButton). Default true. */
  showButton?: boolean;
  /** The moves fold under «Moves (N)», closed until tapped. Default false. */
  collapsed?: boolean;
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
  showButton = true,
  collapsed = false,
}: MoveSectionProps) {
  const { t } = useTranslation();
  const muted = useToneColour('inkMuted');
  const [rows, setRows] = useState<MoveHistoryRow[]>([]);
  const [open, setOpen] = useState(false);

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
      {canMove && showButton ? (
        <View style={styles.move}>
          <MoveButton onMove={onMove} size="sm" />
        </View>
      ) : null}
      {lines.length > 0 && collapsed ? (
        <Pressable
          testID="booking-move-history-toggle"
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen((was) => !was)}
          style={({ pressed }) => [styles.toggle, pressed && styles.pressed]}>
          <IconSymbol name="clock.fill" size={ICON.small} color={muted} />
          <Text tone="inkMuted" style={styles.flex}>
            {t('venueToday.move.historyCount', { count: lines.length })}
          </Text>
          <IconSymbol name={open ? 'chevron.up' : 'chevron.down'} size={ICON.small} color={muted} />
        </Pressable>
      ) : null}
      {lines.length > 0 && (!collapsed || open) ? (
        <View testID="booking-move-history" style={styles.history}>
          {collapsed ? null : <SectionHeader title={t('venueToday.move.history')} />}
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

/** Move, a secondary button: in the section, or beside «Πρότεινε άτομο» on the sheet. */
export function MoveButton({ onMove, size }: { onMove: () => void; size?: 'sm' }) {
  const { t } = useTranslation();
  return (
    <Button
      testID="booking-move"
      label={t('venueToday.move.button')}
      accessibilityLabel={t('venueToday.move.buttonLabel')}
      icon="arrow.right"
      variant="secondary"
      size={size}
      fullWidth={size === undefined}
      onPress={onMove}
    />
  );
}

const styles = StyleSheet.create({
  move: { alignSelf: 'flex-start' },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: MIN_TOUCH },
  flex: { flex: 1 },
  pressed: { opacity: 0.7 },
  history: { gap: space.sm },
  wait: { gap: space.sm },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
