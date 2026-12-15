// Moving a booking within its format (spec 13, "Moving bookings, refunds
// until kickoff and phone numbers", section 3). One sheet, opened two ways:
// - by a drop on the day calendar, with that slot already chosen: it asks
//   the server and shows now → new straight away;
// - by Move on the booking (also the screen-reader path), on the booking's
//   own slot: day, time and pitch (or the format's combinations) to pick.
// The server checks each slot (booking_move_check) and makes the move
// (booking_move); a refusal is its reason in words. «Κάλεσε τον
// διοργανωτή» calls the number venue_booking_phones gives when the sheet
// opens; it is never stored. No money moves within the format.
//
// Section 4 (13 December): staff may pick another format, then a pitch or
// combination that takes it; a drop on a pitch of another format lets the
// server pick the format. The server's amounts (format_change) are shown
// exactly as sent: «Ο διοργανωτής θα χρεωθεί 41,80 €» or «Επιστροφή 40,00 €
// στον διοργανωτή». A bigger format waits for the booker to pay
// (awaiting_payment); the dashboard says so.
//
// Android retest, 14 December (B6 at 200%): what is saved comes first.
// «Τώρα» (the booking's own slot, from the board until the server's comes
// back), «Νέα» (the slot picked, then the server's) and the answer sit above
// the pickers, so the pinned Save never hides them. Νέα keeps at least
// Τώρα's height, so nothing under it moves when the answer comes. Before
// anything changes, Νέα is the booking's own slot (my call). The «Ώρα» row
// scrolls to the chosen time when it isn't in view (B6, B7). A format
// change's amounts come after the pickers, so a tapped chip never moves
// under the finger.
// Bug hunt 15 December (venue 4): an answer belongs to the slot it was
// asked for, so the moment a new one is picked «Νέα» shows it with
// «Έλεγχος…» and the last pick's refusal goes, in the tap's own render. The
// answer's slot holds one line, so no gap opens above «Ημέρα».
import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, ScrollView, StyleSheet, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';

import { FactPill } from '@/components/booking/booking-pills';
import { Button, Chip, Sheet, Text } from '@/components/ui';
import { DayField } from '@/components/venue/closure-sheet';
import { space, typeSpec } from '@/constants/futty-theme';
import type { FormatChange, MoveCheck, MoveResult, MoveSlot } from '@/lib/booking-move';
import { useTranslation } from '@/lib/i18n';
import { formatDate } from '@/lib/i18n/format';
import {
  createMoveChecker,
  formatChangeWords,
  moveFormatChoices,
  movePitchChoices,
  moveReasonWords,
  type CheckAnswer,
  type MoveCombination,
  type MoveTarget,
} from '@/lib/venue-move';
import { formatLabel, hhmm, slotIsPast, SLOT_STARTS, type BoardBooking, type BoardPitch } from '@/lib/venue-today';

type Answer<T> = { data: T } | { reason: string; detail?: string };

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
  /** format: the one staff picked, or null for the target pitches' own. */
  check: (bookingId: string, day: string, start: string, pitchIds: string[], format: string | null) => Promise<Answer<MoveCheck>>;
  move: (bookingId: string, day: string, start: string, pitchIds: string[], format: string | null) => Promise<Answer<MoveResult>>;
  /** The booker's name and number, or the walk-in's; null for none. */
  loadPhone: () => Promise<{ name: string | null; phone: string } | null>;
  loadCombinations: () => Promise<MoveCombination[]>;
  /** Moved, or (a bigger format) waiting for the booker to pay: the
   *  dashboard reloads and closes the sheet. */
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
  const own: MoveTarget = { day, start: hhmm(booking.start_time), pitchIds: booking.pitch_ids, format: null };
  const [target, setTarget] = useState<MoveTarget>(initial ? { ...initial, format: initial.format ?? null } : own);
  // The format chip staff tapped; null after a drop until they tap one.
  const [picked, setPicked] = useState<string | null>(initial ? (initial.format ?? null) : booking.format);
  // The server's answer, with the slot it was asked for.
  const [asked, setAsked] = useState<{ key: string; answer: CheckAnswer } | null>(null);
  const [saving, setSaving] = useState(false);
  // A refusal on Save, with the slot it was for.
  const [refusedSave, setRefusedSave] = useState<{ key: string; reason: string } | null>(null);
  const [phone, setPhone] = useState<{ name: string | null; phone: string } | null>(null);
  const [combinations, setCombinations] = useState<MoveCombination[]>([]);
  const checker = useMemo(() => createMoveChecker(booking.id, check), [booking.id, check]);
  const alive = useRef(true);
  // Τώρα's height, kept for Νέα.
  const [fromHeight, setFromHeight] = useState(0);
  // The «Ώρα» row: its width, how far it is scrolled, and where each chip sits.
  const timeRow = useRef<ScrollView>(null);
  const rowWidth = useRef(0);
  const rowScroll = useRef(0);
  const chips = useRef(new Map<string, { x: number; width: number }>());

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

  const unchanged =
    target.day === own.day && target.start === own.start && sameIds(target.pitchIds, own.pitchIds) && !target.format;
  const key = `${target.day}|${target.start}|${target.pitchIds.join(',')}|${target.format ?? ''}`;
  // Nothing while unchanged; the answer for this very slot; else checking.
  const answer: CheckAnswer | { status: 'checking' } | null = unchanged
    ? null
    : asked?.key === key
      ? asked.answer
      : { status: 'checking' };
  const saveRefusal = refusedSave?.key === key ? refusedSave.reason : null;
  useEffect(() => {
    if (unchanged) return;
    void checker.ask(target).then((a) => {
      if (a && alive.current) setAsked({ key, answer: a });
    });
    // target's parts (its key) are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checker, key, unchanged]);

  const checked = answer && answer.status !== 'checking' ? answer.check : null;
  // The format shown: the one picked; after a drop, the one the server
  // says the slot gives; else the booking's own.
  const format = picked ?? checked?.format_change?.to_format ?? booking.format;
  const formats = moveFormatChoices(pitches, combinations);
  const choices = movePitchChoices(pitches, combinations, format);
  const times = SLOT_STARTS.filter((s) => !slotIsPast(s, target.day, today, now));
  const ok = answer?.status === 'ok';
  const reason = saveRefusal ?? (answer?.status === 'refused' ? answer.reason : null);
  const change = ok ? (checked?.format_change ?? null) : null;

  // Τώρα: the server's, else the booking's own from the board. Νέα: the
  // server's, else the slot picked (its start only: the end is the server's).
  const names = (ids: string[]) => ids.map((id) => pitches.find((p) => p.id === id)?.name ?? '').filter(Boolean).join(' + ');
  const nowSlot: MoveSlot = checked?.from ?? {
    day,
    start_time: booking.start_time,
    end_time: booking.end_time,
    pitch_ids: booking.pitch_ids,
    pitches: names(booking.pitch_ids),
  };
  const newSlot: MoveSlot =
    checked?.to ??
    (unchanged
      ? nowSlot
      : { day: target.day, start_time: target.start, end_time: null, pitch_ids: target.pitchIds, pitches: names(target.pitchIds) });

  /** The chosen time into view when it isn't; a time already in view stays put. */
  function revealTime() {
    const chip = chips.current.get(target.start);
    const width = rowWidth.current;
    if (!chip || width === 0) return;
    const scrolled = rowScroll.current;
    if (chip.x >= scrolled && chip.x + chip.width <= scrolled + width) return;
    const x = Math.max(0, chip.x - space.lg);
    rowScroll.current = x;
    timeRow.current?.scrollTo?.({ x, animated: false });
  }
  // A drop, a day change or a tap: only the chosen time matters.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => revealTime(), [target.start, target.day]);

  function pickFormat(next: string) {
    setPicked(next);
    setTarget((was) => {
      // The booking's own format goes as null: the server takes it from the pitches.
      const fits = movePitchChoices(pitches, combinations, next);
      const keep = fits.some((c) => sameIds(c.pitchIds, was.pitchIds));
      return { ...was, format: next === booking.format ? null : next, pitchIds: keep || fits.length === 0 ? was.pitchIds : fits[0].pitchIds };
    });
  }

  async function save() {
    if (!ok || saving) return;
    setSaving(true);
    setRefusedSave(null);
    const result = await move(booking.id, target.day, target.start, target.pitchIds, target.format ?? null);
    if (!alive.current) return;
    setSaving(false);
    if ('data' in result) onMoved(result.data);
    else setRefusedSave({ key, reason: moveReasonWords(result.reason, result.detail ?? null) });
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('venueToday.move.title')}
      closeOnSwipe="handle"
      primaryAction={{ label: t('venueToday.move.save'), onPress: save, loading: saving, disabled: !ok, testID: 'move-save' }}>
      <ScrollView style={{ maxHeight: height * 0.62 }} contentContainerStyle={styles.content} testID="move-sheet">
        <SlotFacts
          testID="move-from"
          title={t('venueToday.move.from')}
          slot={nowSlot}
          onLayout={(e) => setFromHeight(e.nativeEvent.layout.height)}
        />
        <SlotFacts testID="move-to" title={t('venueToday.move.to')} slot={newSlot} minHeight={fromHeight} />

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

        <DayField
          testID="move-day"
          label={t('venueToday.move.day')}
          value={target.day}
          min={today}
          onChange={(d) => setTarget((was) => ({ ...was, day: d }))}
        />

        <View style={styles.section}>
          <Text variant="headline">{t('venueToday.move.time')}</Text>
          <ScrollView
            ref={timeRow}
            testID="move-times"
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.row}
            scrollEventThrottle={16}
            onScroll={(e) => {
              rowScroll.current = e.nativeEvent.contentOffset.x;
            }}
            onLayout={(e: LayoutChangeEvent) => {
              rowWidth.current = e.nativeEvent.layout.width;
              revealTime();
            }}>
            {times.map((time) => (
              <View
                key={time}
                testID={`move-time-slot-${time}`}
                onLayout={(e: LayoutChangeEvent) => {
                  const { x, width } = e.nativeEvent.layout;
                  chips.current.set(time, { x, width });
                  if (time === target.start) revealTime();
                }}>
                <Chip
                  testID={`move-time-${time}`}
                  label={time}
                  tabular
                  selected={time === target.start}
                  onPress={() => setTarget((was) => ({ ...was, start: time }))}
                />
              </View>
            ))}
          </ScrollView>
        </View>

        {formats.length > 1 ? (
          <View style={styles.section}>
            <Text variant="headline">{t('venueToday.move.format')}</Text>
            <View style={styles.wrap}>
              {formats.map((f) => (
                <Chip
                  key={f}
                  testID={`move-format-${f}`}
                  label={formatLabel(f)}
                  selected={f === format}
                  onPress={() => pickFormat(f)}
                />
              ))}
            </View>
          </View>
        ) : null}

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

        {change ? <FormatChangeFacts change={change} /> : null}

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

/** A move to another format: from and to (one fact per pill), then the
 *  server's amounts in words, never worked out here. */
function FormatChangeFacts({ change }: { change: FormatChange }) {
  const words = formatChangeWords(change);
  return (
    <View testID="move-format-change" style={styles.section}>
      <View style={styles.wrap}>
        <FactPill label={words.from} wrap />
        <FactPill label={words.to} wrap />
      </View>
      <Text variant="headline" testID="move-format-amount">
        {words.main}
      </Text>
      {words.lines.map((line) => (
        <Text key={line} variant="callout" tone="inkMuted" tabular>
          {line}
        </Text>
      ))}
      {words.note ? (
        <Text variant="callout" tone="inkMuted">
          {words.note}
        </Text>
      ) : null}
    </View>
  );
}

/** "Now" or "New": day, time and pitch, one fact per pill. */
function SlotFacts({
  testID,
  title,
  slot,
  minHeight = 0,
  onLayout,
}: {
  testID: string;
  title: string;
  slot: MoveSlot;
  /** Kept free so nothing under it moves (Νέα keeps Τώρα's height). */
  minHeight?: number;
  onLayout?: (e: LayoutChangeEvent) => void;
}) {
  const time = slot.end_time ? `${hhmm(slot.start_time)}–${hhmm(slot.end_time)}` : hhmm(slot.start_time);
  return (
    <View testID={testID} style={[styles.section, { minHeight }]} onLayout={onLayout}>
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
  reasonSlot: { minHeight: typeSpec.body.line },
});
