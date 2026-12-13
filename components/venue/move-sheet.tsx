// Moving a booking within its format (spec 13, "Moving bookings, refunds
// until kickoff and phone numbers", section 3). One sheet, opened two ways:
// - by a drop on the day calendar, with that slot already chosen: it asks
//   the server and shows now → new straight away;
// - by Move on the booking (also the screen-reader path), on the booking's
//   own slot: day, time and pitch (or the format's combinations) to pick.
// The server checks each slot (booking_move_check) and makes the move
// (booking_move); a refusal is its reason in words. «Κάλεσε τον
// διοργανωτή» calls the number venue_booking_phones gives when the sheet
// opens; it is never stored. No money moves (same format).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { FactPill } from '@/components/booking/booking-pills';
import { Button, Chip, Sheet, Text } from '@/components/ui';
import { DayField } from '@/components/venue/closure-sheet';
import { space } from '@/constants/futty-theme';
import type { MoveCheck, MoveResult, MoveSlot } from '@/lib/booking-move';
import { useTranslation } from '@/lib/i18n';
import { formatDate } from '@/lib/i18n/format';
import {
  createMoveChecker,
  movePitchChoices,
  moveReasonWords,
  type CheckAnswer,
  type MoveCombination,
  type MoveTarget,
} from '@/lib/venue-move';
import { hhmm, slotIsPast, SLOT_STARTS, type BoardBooking, type BoardPitch } from '@/lib/venue-today';

type Answer<T> = { data: T } | { reason: string };

export type MoveSheetProps = {
  visible: boolean;
  onClose: () => void;
  booking: BoardBooking;
  /** The booking's day (the board's). */
  day: string;
  /** Today in Cyprus: no day before it, no time already passed today. */
  today: string;
  /** The time now in Cyprus ("HH:MM"), for today's passed slots. */
  now?: string;
  pitches: BoardPitch[];
  /** From a drop: the slot it landed on. Null from the Move button. */
  initial: MoveTarget | null;
  check: (bookingId: string, day: string, start: string, pitchIds: string[]) => Promise<Answer<MoveCheck>>;
  move: (bookingId: string, day: string, start: string, pitchIds: string[]) => Promise<Answer<MoveResult>>;
  /** The booker's name and number, or the walk-in's; null for none. */
  loadPhone: () => Promise<{ name: string | null; phone: string } | null>;
  loadCombinations: () => Promise<MoveCombination[]>;
  /** Moved: the dashboard reloads and closes the sheet. */
  onMoved: (result: MoveResult) => void;
};

/** "Sun 20 Dec" in Cyprus. */
function dayLabel(day: string): string {
  return formatDate(new Date(`${day}T12:00:00Z`), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Nicosia' }).replace(
    ',',
    '',
  );
}

function sameIds(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

export function MoveSheet({
  visible,
  onClose,
  booking,
  day,
  today,
  now = '00:00',
  pitches,
  initial,
  check,
  move,
  loadPhone,
  loadCombinations,
  onMoved,
}: MoveSheetProps) {
  const { t } = useTranslation();
  const { height } = useWindowDimensions();
  const own: MoveTarget = { day, start: hhmm(booking.start_time), pitchIds: booking.pitch_ids };
  const [target, setTarget] = useState<MoveTarget>(initial ?? own);
  const [answer, setAnswer] = useState<CheckAnswer | { status: 'checking' } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveRefusal, setSaveRefusal] = useState<string | null>(null);
  const [phone, setPhone] = useState<{ name: string | null; phone: string } | null>(null);
  const [combinations, setCombinations] = useState<MoveCombination[]>([]);
  const checker = useMemo(() => createMoveChecker(booking.id, check), [booking.id, check]);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    void loadPhone().then((p) => alive.current && setPhone(p));
    void loadCombinations().then((c) => alive.current && setCombinations(c));
    return () => {
      alive.current = false;
    };
    // Read once each time the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const unchanged = target.day === own.day && target.start === own.start && sameIds(target.pitchIds, own.pitchIds);
  useEffect(() => {
    setSaveRefusal(null);
    if (unchanged) {
      setAnswer(null);
      return;
    }
    setAnswer({ status: 'checking' });
    void checker.ask(target).then((a) => {
      if (a && alive.current) setAnswer(a);
    });
    // target's parts are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checker, target.day, target.start, target.pitchIds.join(','), unchanged]);

  const choices = movePitchChoices(pitches, combinations, booking.format);
  const times = SLOT_STARTS.filter((s) => !slotIsPast(s, target.day, today, now));
  const ok = answer?.status === 'ok';
  const reason = saveRefusal ?? (answer?.status === 'refused' ? answer.reason : null);
  const checked = answer && answer.status !== 'checking' ? answer.check : null;

  async function save() {
    if (!ok || saving) return;
    setSaving(true);
    setSaveRefusal(null);
    const result = await move(booking.id, target.day, target.start, target.pitchIds);
    if (!alive.current) return;
    setSaving(false);
    if ('data' in result) onMoved(result.data);
    else setSaveRefusal(moveReasonWords(result.reason));
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('venueToday.move.title')}
      closeOnSwipe="handle"
      primaryAction={{ label: t('venueToday.move.save'), onPress: save, loading: saving, disabled: !ok, testID: 'move-save' }}>
      <ScrollView style={{ maxHeight: height * 0.62 }} contentContainerStyle={styles.content} testID="move-sheet">
        <DayField
          testID="move-day"
          label={t('venueToday.move.day')}
          value={target.day}
          min={today}
          onChange={(d) => setTarget((was) => ({ ...was, day: d }))}
        />

        <View style={styles.section}>
          <Text variant="headline">{t('venueToday.move.time')}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {times.map((time) => (
              <Chip
                key={time}
                testID={`move-time-${time}`}
                label={time}
                tabular
                selected={time === target.start}
                onPress={() => setTarget((was) => ({ ...was, start: time }))}
              />
            ))}
          </ScrollView>
        </View>

        <View style={styles.section}>
          <Text variant="headline">{t('venueToday.move.pitch')}</Text>
          <View style={styles.wrap}>
            {choices.map((choice) => (
              <Chip
                key={choice.key}
                testID={`move-pitch-${choice.key}`}
                label={choice.label}
                selected={sameIds(choice.pitchIds, target.pitchIds)}
                onPress={() => setTarget((was) => ({ ...was, pitchIds: choice.pitchIds }))}
              />
            ))}
          </View>
        </View>

        {checked ? (
          <>
            <SlotFacts testID="move-from" title={t('venueToday.move.from')} slot={checked.from} />
            <SlotFacts testID="move-to" title={t('venueToday.move.to')} slot={checked.to} />
          </>
        ) : null}

        {/* A fixed slot: checking, free or refused never moves what's under it. */}
        <View testID="move-reason-slot" style={styles.reasonSlot}>
          {answer?.status === 'checking' && !saveRefusal ? <Text tone="inkMuted">{t('venueToday.move.checking')}</Text> : null}
          {ok && !saveRefusal ? <Text tone="success">{t('venueToday.move.free')}</Text> : null}
          {reason ? (
            <View testID="move-reason">
              <Text tone="danger" accessibilityRole="alert">
                {reason}
              </Text>
            </View>
          ) : null}
        </View>

        {phone ? (
          <Button
            testID="move-call-booker"
            label={t('venueToday.move.callBooker')}
            accessibilityLabel={phone.name ? t('venueToday.move.callBookerLabel', { name: phone.name }) : undefined}
            icon="phone.fill"
            variant="secondary"
            size="sm"
            onPress={() => void Linking.openURL(`tel:${phone.phone}`)}
          />
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

/** "Now" or "New": day, time and pitch, one fact per pill. */
function SlotFacts({ testID, title, slot }: { testID: string; title: string; slot: MoveSlot }) {
  const time = slot.end_time ? `${hhmm(slot.start_time)}–${hhmm(slot.end_time)}` : hhmm(slot.start_time);
  return (
    <View testID={testID} style={styles.section}>
      <Text variant="callout" tone="inkMuted">
        {title}
      </Text>
      <View style={styles.wrap}>
        <FactPill label={dayLabel(slot.day)} wrap />
        <FactPill label={time} wrap />
        {slot.pitches ? <FactPill label={slot.pitches} wrap /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { gap: space.md, paddingBottom: space.sm },
  section: { gap: space.sm },
  row: { gap: space.sm },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  reasonSlot: { minHeight: space.xxl },
});
