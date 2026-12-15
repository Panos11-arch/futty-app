// Adding a walk-in or phone booking at the counter (spec 13 "Venue
// dashboard"; spec 05 section 12, item 5). It holds a real pitch, so the app
// can never double-book it. The server fills in the venue's price for the
// slot (slot_price_cents) and staff may change it, for example a discount
// for regulars: only then is the typed price sent (that money never goes
// through Futty). It can be marked paid by cash or card at once, or later.
// Bug hunt 15 December: the price is written the language's way («60,00» in
// Greek) and either mark is read when typed (venue 2); the whole day comes
// first, as on the booking sheet, so a walk-in never goes on the wrong day
// (venue 3); the list shrinks to what the sheet has above the keyboard, so
// its last button always scrolls into view, at 200% too (venue 9).
import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Button, Chip, SegmentedControl, Sheet, Text, TextField } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { fullDay } from '@/components/venue/booking-sheet';
import { formatEuros, formatEurosInput, parseEurosInput } from '@/lib/money/format';
import { formatLabel, GAME_LENGTHS, gameEnd, sourceLabel, type BoardPitch, type CounterBookingInput, type Slot } from '@/lib/venue-today';

export type WalkInSheetProps = {
  visible: boolean;
  onClose: () => void;
  venueId: string;
  day: string;
  pitch: BoardPitch | null;
  start: string | null;
  loadPrice: (slot: Slot) => Promise<{ cents: number | null } | { error: string }>;
  /** Null when added, or the server's refusal in words. */
  onAdd: (input: CounterBookingInput) => Promise<string | null>;
};

export function WalkInSheet({ visible, onClose, venueId, day, pitch, start, loadPrice, onAdd }: WalkInSheetProps) {
  const { t } = useTranslation();
  const [source, setSource] = useState<'walk_in' | 'phone'>('walk_in');
  // The shortest game that still ends by midnight (the calendar never offers
  // a start time with none).
  const [length, setLength] = useState(
    () => GAME_LENGTHS.find((minutes) => start && gameEnd(start, minutes)) ?? GAME_LENGTHS[0],
  );
  const [format, setFormat] = useState(pitch?.formats[0] ?? '');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [priceText, setPriceText] = useState('');
  /** The venue's price from the server: undefined while loading, null when none. */
  const [venuePrice, setVenuePrice] = useState<number | null | undefined>(undefined);
  /** Why the venue's price couldn't be read, in the server's words. */
  const [priceError, setPriceError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'cash' | 'card' | 'later' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);

  const end = start ? gameEnd(start, length) : null;
  /** Why nothing can be added here at all, or null. */
  const unbookable = !pitch || !start
    ? t('venueToday.walkIn.pickSlot')
    : !end
      ? t('venueToday.walkIn.afterMidnight')
      : !format
        ? t('venueToday.walkIn.noFormats')
        : null;

  useEffect(() => {
    if (!visible || !start || !end || !format) return;
    const id = ++request.current;
    setVenuePrice(undefined);
    setPriceError(null);
    setPriceText('');
    loadPrice({ venueId, day, start, end, format }).then((result) => {
      if (id !== request.current) return;
      if ('error' in result) {
        setPriceError(result.error);
        setVenuePrice(null);
        return;
      }
      setVenuePrice(result.cents);
      setPriceText(result.cents === null ? '' : formatEurosInput(result.cents));
    });
  }, [visible, venueId, day, start, end, format, loadPrice]);

  async function add(paidMethod: 'cash' | 'card' | null) {
    if (!pitch || !start || !end || !format || !name.trim() || busy) return;
    const typed = parseEurosInput(priceText);
    // Unchanged from the venue's price (compared in cents): the server fills it in.
    let chargedCents: number | null = null;
    if (venuePrice === null || venuePrice === undefined || typed !== venuePrice) {
      if (typed === null) {
        setError(t('venueToday.walkIn.enterPrice'));
        return;
      }
      chargedCents = typed;
    }
    setBusy(paidMethod ?? 'later');
    setError(null);
    const refusal = await onAdd({
      venueId,
      day,
      start,
      end,
      format,
      source,
      contactName: name.trim(),
      contactPhone: phone,
      pitchId: pitch.id,
      chargedCents,
      paidMethod,
    });
    setBusy(null);
    if (refusal) setError(refusal);
    else onClose();
  }

  const ready = !unbookable && !!name.trim() && venuePrice !== undefined;
  const title = pitch && start ? `${pitch.name} · ${start}${end ? `–${end}` : ''}` : t('venueToday.walkIn.title');
  const priceHelper = unbookable
    ? undefined
    : priceError
      ? t('venueToday.walkIn.priceFailed', { reason: priceError })
      : venuePrice === undefined
        ? t('venueToday.walkIn.priceLoading')
        : venuePrice === null
          ? t('venueToday.walkIn.noPrice')
          : t('venueToday.walkIn.yourPrice', { amount: formatEuros(venuePrice) });

  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      <ScrollView testID="walk-in-scroll" style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text testID="walk-in-day" tone="inkMuted">
          {fullDay(day)}
        </Text>
        <SegmentedControl
          accessibilityLabel={t('venueToday.walkIn.sourceLabel')}
          options={[
            { value: 'walk_in', label: sourceLabel('walk_in') },
            { value: 'phone', label: sourceLabel('phone') },
          ]}
          value={source}
          onChange={setSource}
        />
        <View style={styles.chips}>
          {GAME_LENGTHS.map((minutes) => (
            <Chip
              key={minutes}
              label={t('venueToday.walkIn.minutes', { minutes })}
              selected={minutes === length}
              disabled={!start || gameEnd(start, minutes) === null}
              onPress={() => setLength(minutes)}
            />
          ))}
        </View>
        {pitch && pitch.formats.length > 1 ? (
          <View style={styles.chips}>
            {pitch.formats.map((f) => (
              <Chip key={f} label={formatLabel(f)} selected={f === format} onPress={() => setFormat(f)} />
            ))}
          </View>
        ) : null}
        <TextField label={t('venueToday.walkIn.name')} value={name} onChangeText={setName} autoCapitalize="words" />
        <TextField
          label={t('venueToday.walkIn.phone')}
          helper={t('venueToday.walkIn.optional')}
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
        />
        <TextField
          label={t('venueToday.walkIn.price')}
          value={priceText}
          onChangeText={setPriceText}
          keyboardType="decimal-pad"
          editable={!unbookable && venuePrice !== undefined}
          helper={priceHelper}
        />
        {unbookable ? (
          <Text tone="warning" accessibilityRole="alert">
            {unbookable}
          </Text>
        ) : null}
        {error ? (
          <Text tone="danger" accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
        <Button label={t('venueToday.walkIn.addCash')} size="lg" fullWidth loading={busy === 'cash'} disabled={!ready} onPress={() => add('cash')} />
        <Button
          label={t('venueToday.walkIn.addCard')}
          variant="secondary"
          loading={busy === 'card'}
          disabled={!ready}
          onPress={() => add('card')}
        />
        <Button
          label={t('venueToday.walkIn.addUnpaid')}
          variant="plain"
          loading={busy === 'later'}
          disabled={!ready}
          onPress={() => add(null)}
        />
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  // Shrinks to what the sheet has left above the keyboard, then scrolls.
  scroll: { flexShrink: 1 },
  content: { gap: space.md, paddingBottom: space.lg },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
