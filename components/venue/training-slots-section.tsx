// Recurring training slots (spec 05 section 12, item 4; V1, decided by Panos
// 6 December). A series blocks exactly the pitches the venue picks, every
// chosen weekday, at the chosen start and length, for 4, 8, 12 or 26 weeks,
// through the venue blocks closures use, so players can't book those pitches
// then and can still book the others. Everything goes through the server:
//   venue_training_series   the list (old owner_block series included, as
//                           "old") and the venue's open pitches;
//   training_series_clashes what the series would clash with, as a single
//                           block's clash list, each game with its date;
//   create_training_series  saves it with the list's quote: what still
//                           clashes is cancelled as a single block cancels it;
//   cancel_training_series  removes its blocks from today (Cyprus) on.
// The dates are the server's, in Cyprus time. No table is written from here,
// and no server message is ever shown: every refusal is put into words.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { Button, Card, Chip, IconButton, SectionHeader, Sheet, SkeletonBlock, Text, TextField } from '@/components/ui';
import { FactPill, FactRow } from '@/components/venue/venue-parts';
import { space } from '@/constants/futty-theme';
import { DURATIONS, durationLabel, type DurationHours } from '@/lib/booking';
import { t, useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { supabase } from '@/lib/supabase';
import { weekdayName } from '@/lib/venue-page';
import {
  appClashSummary,
  blockFeeLine,
  clashTime,
  clashTitle,
  counterClashSummary,
  counterRefundLine,
  dayTitle,
  describeVenueError,
  type BlockClash,
  type BlockClashes,
  type CallContact,
  type CounterClash,
} from '@/lib/venue-today';

export type TrainingSeries = {
  /** Null for an old series (owner_block rows from before V1). */
  id: string | null;
  old: boolean;
  /** 0 = Monday. */
  weekday: number;
  start_time: string;
  end_time: string;
  pitch_names: string[];
  note: string | null;
  dates_left: number;
  /** An old series' rows, to cancel it. */
  booking_ids: string[];
};

export type TrainingPitch = { id: string; name: string };

/** A series' clash list: a single block's, each game with its date. The
 *  server offers no moves from a series' list (decided 6 December). */
type SeriesClash = BlockClash & { day: string };
type SeriesClashes = Omit<BlockClashes, 'clashes'> & { clashes: SeriesClash[]; dates: string[] };

/** The server's list, with an empty moves list on each app booking. */
function seriesClashes(data: unknown): SeriesClashes {
  const list = data as SeriesClashes;
  return { ...list, clashes: list.clashes.map((c) => (c.kind === 'app' ? { ...c, moves: [] } : c)) };
}
type SeriesSaved = { series_id: string; dates: string[]; cancelled: number; call_them: (CallContact & { day: string })[] };

type ListState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; series: TrainingSeries[]; pitches: TrainingPitch[] };

/** 0 = Monday ... 6 = Sunday, as the server counts them here. */
const WEEKDAY_INDEXES = [0, 1, 2, 3, 4, 5, 6];

/** "Mondays" in English, «Κάθε Δευτέρα» in Greek (N4b-6c). */
const everyWeekday = (index: number) => t('venueSetup.training.every', { day: weekdayName(index + 1, 'long') });

// One row of hourly start times covering a typical training-slot day.
const START_TIMES = Array.from({ length: 15 }, (_, i) => `${String(8 + i).padStart(2, '0')}:00`);

const WEEKS_AHEAD_OPTIONS = [4, 8, 12, 26];

export const TRAINING_ERRORS: Record<string, string> = {
  no_pitches: 'noPitches',
  invalid_pitches: 'invalidPitches',
  invalid_weeks: 'invalidWeeks',
  invalid_weekday: 'invalidWeekday',
  invalid_training_time: 'invalidTime',
  series_not_found: 'seriesNotFound',
};

/** A refusal in words: one line, never the server's message. N4b-6c: each
 *  is a key under venueSetup.training.errors. */
export function describeTrainingError(code: string): string {
  const key = TRAINING_ERRORS[code];
  return key ? t(`venueSetup.training.errors.${key}`) : describeVenueError(code);
}

type Rpc = PromiseLike<{ data: unknown; error: { message: string } | null }>;

function rpc(name: string, args: Record<string, unknown>) {
  return supabase.rpc(name, args) as unknown as Rpc;
}

function useTrainingSeries(venueId: string) {
  const [state, setState] = useState<ListState>({ status: 'loading' });
  const requestIdRef = useRef(0);

  const reload = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    const { data, error } = await rpc('venue_training_series', { p_venue_id: venueId });
    if (requestIdRef.current !== requestId) return;
    if (error || !data) {
      setState({ status: 'error' });
      return;
    }
    const list = data as { series: TrainingSeries[]; pitches: TrainingPitch[] };
    setState({ status: 'ready', series: list.series, pitches: list.pitches });
  }, [venueId]);

  useEffect(() => {
    setState({ status: 'loading' });
    reload();
    return () => {
      requestIdRef.current += 1;
    };
  }, [reload]);

  return { state, reload };
}

const hhmm = (time: string) => time.slice(0, 5);

export type TrainingSlotsSectionProps = {
  venue: { id: string; name: string; base_pitches: number | null };
  userId: string;
  /** Today's date in Cyprus (YYYY-MM-DD). */
  today: string;
  /** The day calendar shows training blocks too: reload it after a change. */
  onChanged: () => void;
};

export function TrainingSlotsSection({ venue, today, onChanged }: TrainingSlotsSectionProps) {
  const { t } = useTranslation();
  const { state, reload } = useTrainingSeries(venue.id);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [weekdayIndex, setWeekdayIndex] = useState(0);
  const [startTime, setStartTime] = useState('18:00');
  const [duration, setDuration] = useState<DurationHours>(1);
  const [weeksAhead, setWeeksAhead] = useState(8);
  const [pitchIds, setPitchIds] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<number | null>(null);
  const [clashes, setClashes] = useState<SeriesClashes | null>(null);

  const pitches = state.status === 'ready' ? state.pitches : [];
  const chosen = pitches.filter((p) => pitchIds.includes(p.id));

  const args = () => ({
    p_venue_id: venue.id,
    p_weekday: weekdayIndex,
    p_start: `${startTime}:00`,
    p_minutes: duration * 60,
    p_weeks: weeksAhead,
    p_pitch_ids: chosen.map((p) => p.id),
  });

  function togglePitch(id: string) {
    setPitchIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  function done(saved: SeriesSaved) {
    setCreated(saved.dates.length);
    onChanged();
    reload();
  }

  /** Saves with the quote staff saw. Null when saved; else the list again
   *  (if it changed) and the refusal in words. */
  async function save(quote: string): Promise<{ saved: SeriesSaved } | { error: string; clashes?: SeriesClashes }> {
    const { data, error: saveError } = await rpc('create_training_series', {
      ...args(),
      p_note: note.trim() || null,
      p_expected_quote: quote,
    });
    if (!saveError && data) return { saved: data as SeriesSaved };
    const code = saveError?.message ?? '';
    if (code !== 'clashes_changed') return { error: describeTrainingError(code) };
    const again = await rpc('training_series_clashes', args());
    if (again.error || !again.data) return { error: describeTrainingError(again.error?.message ?? '') };
    return { error: describeTrainingError(code), clashes: seriesClashes(again.data) };
  }

  async function submit() {
    if (busy) return;
    setError(null);
    setCreated(null);
    if (chosen.length === 0) {
      setError(describeTrainingError('no_pitches'));
      return;
    }
    setBusy(true);
    const list = await rpc('training_series_clashes', args());
    if (list.error || !list.data) {
      setBusy(false);
      setError(describeTrainingError(list.error?.message ?? ''));
      return;
    }
    const found = seriesClashes(list.data);
    if (found.clashes.length > 0) {
      setBusy(false);
      setClashes(found);
      return;
    }
    const result = await save(found.quote);
    setBusy(false);
    if ('saved' in result) done(result.saved);
    else if (result.clashes && result.clashes.clashes.length > 0) setClashes(result.clashes);
    else setError(result.error);
  }

  async function cancelSeries(series: TrainingSeries) {
    const key = series.id ?? series.booking_ids.join(',');
    setCancelling(key);
    setListError(null);
    const { error: cancelError } = await rpc('cancel_training_series', {
      p_venue_id: venue.id,
      p_series_id: series.old ? null : series.id,
      p_booking_ids: series.old ? series.booking_ids : null,
    });
    setCancelling(null);
    if (cancelError) setListError(describeTrainingError(cancelError.message));
    reload();
    onChanged();
  }

  const summary = [
    everyWeekday(weekdayIndex),
    startTime,
    durationLabel(duration),
    tCount('venueSetup.training.weeks', weeksAhead),
    ...chosen.map((p) => p.name),
  ];

  return (
    <View style={styles.section}>
      <SectionHeader title={t('venueSetup.training.title')} />
      {state.status === 'loading' ? <SkeletonBlock width="100%" height={space.xxl * 2} /> : null}
      {state.status === 'error' ? (
        <View style={styles.section}>
          <Text tone="danger" accessibilityRole="alert">
            {t('venueSetup.training.loadFailed')}
          </Text>
          <Button label={t('venueToday.sheet.tryAgain')} variant="secondary" onPress={reload} />
        </View>
      ) : null}
      {state.status === 'ready' && state.series.length === 0 ? (
        <Text tone="inkMuted">{t('venueSetup.training.empty')}</Text>
      ) : null}
      {listError ? (
        <Text tone="danger" accessibilityRole="alert">
          {listError}
        </Text>
      ) : null}
      {state.status === 'ready'
        ? state.series.map((series) => {
            const key = series.id ?? series.booking_ids.join(',');
            return (
              <Card key={key} testID={`training-series-${key}`}>
                <View style={styles.seriesRow}>
                  <View style={styles.flex}>
                    <Text variant="headline" tabular>
                      {t('venueSetup.training.seriesTitle', {
                        days: everyWeekday(series.weekday),
                        from: hhmm(series.start_time),
                        to: hhmm(series.end_time),
                      })}
                    </Text>
                    {series.pitch_names.length > 0 ? <Text tone="inkMuted">{series.pitch_names.join(', ')}</Text> : null}
                    <Text variant="callout" tone="inkMuted">
                      {series.note
                        ? tCount('venueSetup.training.upcomingNote', series.dates_left, { note: series.note })
                        : tCount('venueSetup.training.upcoming', series.dates_left)}
                    </Text>
                  </View>
                  <Button
                    label={t('venueSetup.training.cancelSeries')}
                    variant="secondary"
                    testID={`training-series-cancel-${key}`}
                    onPress={() => cancelSeries(series)}
                    loading={cancelling === key}
                    disabled={cancelling !== null}
                  />
                </View>
              </Card>
            );
          })
        : null}

      <SectionHeader title={t('venueSetup.training.new')} />

      <Text variant="callout">{t('venueSetup.training.dayOfWeek')}</Text>
      <View style={styles.wrapRow}>
        {WEEKDAY_INDEXES.map((index) => (
          <Chip
            key={index}
            label={weekdayName(index + 1, 'short')}
            selected={index === weekdayIndex}
            onPress={() => setWeekdayIndex(index)}
          />
        ))}
      </View>

      <Text variant="callout">{t('venueSetup.training.startTime')}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {START_TIMES.map((time) => (
          <Chip key={time} label={time} tabular selected={time === startTime} onPress={() => setStartTime(time)} />
        ))}
      </ScrollView>

      <Text variant="callout">{t('venueSetup.training.duration')}</Text>
      <View style={styles.wrapRow}>
        {DURATIONS.map((hours) => (
          <Chip key={hours} label={durationLabel(hours)} selected={hours === duration} onPress={() => setDuration(hours)} />
        ))}
      </View>

      <Text variant="callout">{t('venueSetup.training.weeksAhead')}</Text>
      <View style={styles.wrapRow}>
        {WEEKS_AHEAD_OPTIONS.map((weeks) => (
          <Chip key={weeks} label={tCount('venueSetup.training.weeks', weeks)} selected={weeks === weeksAhead} onPress={() => setWeeksAhead(weeks)} />
        ))}
      </View>

      <Text variant="callout">{t('venueToday.dashboard.setup.pitches')}</Text>
      <View style={styles.wrapRow}>
        {pitches.map((pitch) => (
          <Chip
            key={pitch.id}
            testID={`training-pitch-${pitch.id}`}
            label={pitch.name}
            selected={pitchIds.includes(pitch.id)}
            onPress={() => togglePitch(pitch.id)}
          />
        ))}
      </View>

      <TextField
        label={t('venueSetup.training.note')}
        value={note}
        onChangeText={setNote}
        placeholder={t('venueSetup.training.notePlaceholder')}
      />

      <FactRow testID="training-summary">
        {summary.map((fact, i) => (
          <FactPill key={`${i}-${fact}`} label={fact} />
        ))}
      </FactRow>

      {error ? (
        <Text tone="danger" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      {created !== null ? (
        <Text tone="success">{tCount('venueSetup.training.created', created)}</Text>
      ) : null}

      <Button label={t('venueSetup.training.create')} size="lg" fullWidth onPress={submit} loading={busy} />

      {clashes ? (
        <SeriesClashSheet
          label={summary.join(' · ')}
          clashes={clashes}
          today={today}
          onConfirm={save}
          onSaved={done}
          onClose={() => setClashes(null)}
        />
      ) : null}
    </View>
  );
}

type SeriesClashSheetProps = {
  label: string;
  clashes: SeriesClashes;
  today: string;
  onConfirm: (quote: string) => Promise<{ saved: SeriesSaved } | { error: string; clashes?: SeriesClashes }>;
  onSaved: (saved: SeriesSaved) => void;
  onClose: () => void;
};

/** A series' clashing games, as the dashboard's clash sheet lists a block's,
 *  each with its date. Confirming saves the series and cancels what still
 *  clashes; then staff see who to phone. */
function SeriesClashSheet({ label, clashes, today, onConfirm, onSaved, onClose }: SeriesClashSheetProps) {
  const { t } = useTranslation();
  const { height } = useWindowDimensions();
  const [list, setList] = useState(clashes);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [callThem, setCallThem] = useState<SeriesSaved['call_them'] | null>(null);

  const apps = list.clashes.filter((c): c is SeriesClash & { kind: 'app'; legacy: boolean } => c.kind === 'app');
  const counters = list.clashes.filter((c): c is CounterClash & { day: string } => c.kind === 'counter');
  const fee = blockFeeLine(list);
  const toCancel = list.clashes.filter((c) => !c.started).length;
  const legacy = apps.some((c) => c.legacy && !c.started);
  const when = (c: SeriesClash) =>
    t('venueSetup.training.clashWhen', { day: dayTitle(c.day, today), time: clashTime(c), title: clashTitle(c) });

  async function confirm() {
    if (busy || legacy) return;
    setBusy(true);
    setError(null);
    const result = await onConfirm(list.quote);
    setBusy(false);
    if ('saved' in result) {
      onSaved(result.saved);
      if (result.saved.call_them.length > 0) setCallThem(result.saved.call_them);
      else onClose();
      return;
    }
    if (result.clashes) setList(result.clashes);
    setError(result.error);
  }

  if (callThem) {
    return (
      <Sheet visible onClose={onClose} title={t('venueToday.clash.callThem')}>
        <ScrollView style={{ maxHeight: height * 0.7 }} contentContainerStyle={styles.sheet} testID="training-clash-call">
          {callThem.map((contact) => {
            const refund = counterRefundLine(contact.refund_cents);
            const name = contact.contact_name ?? (contact.source === 'phone' ? t('venueToday.kinds.phone') : t('venueToday.kinds.walkIn'));
            return (
              <View key={contact.booking_id} style={styles.item}>
                <View style={styles.flex}>
                  <Text variant="headline">{name}</Text>
                  <Text tone="inkMuted" tabular>
                    {t('venueSetup.training.callWhen', { day: dayTitle(contact.day, today), time: hhmm(contact.start_time) })}
                  </Text>
                  {contact.phone ? (
                    <Text tone="inkMuted" tabular>
                      {contact.phone}
                    </Text>
                  ) : null}
                  {refund ? (
                    <Text tone="warning" tabular>
                      {refund}
                    </Text>
                  ) : null}
                </View>
                {contact.phone ? (
                  <IconButton
                    icon="phone.fill"
                    accessibilityLabel={t('venueToday.clash.callLabel', { name })}
                    onPress={() => Linking.openURL(`tel:${contact.phone}`)}
                  />
                ) : null}
              </View>
            );
          })}
          <Button label={t('venueToday.clash.close')} size="lg" fullWidth onPress={onClose} />
        </ScrollView>
      </Sheet>
    );
  }

  return (
    <Sheet visible onClose={onClose} title={t('venueToday.clash.title')}>
      <ScrollView style={{ maxHeight: height * 0.7 }} contentContainerStyle={styles.sheet} testID="training-clash-sheet">
        <Text tone="inkMuted" tabular>
          {label}
        </Text>
        {apps.length > 0 ? (
          <View style={styles.section}>
            <SectionHeader title={t('venueToday.clash.appBookings')} />
            {apps.map((clash) => (
              <View key={clash.id} style={styles.item} testID={`training-clash-${clash.id}`}>
                <View style={styles.flex}>
                  <Text variant="headline" tabular>
                    {when(clash)}
                  </Text>
                  <Text tone="inkMuted" tabular>
                    {appClashSummary(clash)}
                  </Text>
                  {clash.started ? <Text tone="inkMuted">{t('venueToday.clash.started')}</Text> : null}
                  {!clash.started && clash.legacy ? <Text tone="danger">{t('venueToday.clash.legacy')}</Text> : null}
                </View>
              </View>
            ))}
          </View>
        ) : null}
        {counters.length > 0 ? (
          <View style={styles.section}>
            <SectionHeader title={t('venueToday.clash.counterBookings')} />
            {counters.map((clash) => (
              <View key={clash.id} style={styles.item} testID={`training-clash-${clash.id}`}>
                <View style={styles.flex}>
                  <Text variant="headline" tabular>
                    {when(clash)}
                  </Text>
                  <Text tone="inkMuted" tabular>
                    {counterClashSummary(clash)}
                  </Text>
                  {clash.started ? <Text tone="inkMuted">{t('venueToday.clash.started')}</Text> : null}
                </View>
              </View>
            ))}
          </View>
        ) : null}
        {fee ? (
          <Text tabular testID="training-clash-fee">
            {fee}
          </Text>
        ) : null}
        {error ? (
          <Text tone="danger" accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
        <Button
          label={toCancel > 0 ? t('venueToday.clash.blockAndCancel') : t('venueToday.clash.block')}
          variant={toCancel > 0 ? 'destructive' : 'primary'}
          testID="training-clash-confirm"
          size="lg"
          fullWidth
          loading={busy}
          disabled={legacy}
          onPress={confirm}
        />
        <Button label={t('venueToday.clash.goBack')} variant="plain" disabled={busy} onPress={onClose} />
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.md },
  sheet: { gap: space.md, paddingBottom: space.sm },
  seriesRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md },
  flex: { flex: 1, minWidth: space.xxl * 4, gap: space.xs },
  row: { gap: space.sm },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  item: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm },
});
