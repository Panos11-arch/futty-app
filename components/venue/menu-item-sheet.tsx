// One food or drink item (P6e; spec 13 "Venue photos, amenities and menu"):
// name, category, description, price, and for a post-match offer its offer
// price and text; the days and time window it's on; dietary tags. Prices are
// typed in euros and read as whole cents by parseEurosInput, never through a
// floating-point number; the server decides whether they are allowed (above
// €0, and an offer price below the price). A saved item can also get a
// photo, move up or down in its category, be switched off, or be deleted.
// P3b: the Alcohol switch: shown on the menu, never orderable in the app.
import { Image } from 'expo-image';
import { useState } from 'react';
import { ScrollView, StyleSheet, Switch, useWindowDimensions, View } from 'react-native';

import { Button, Chip, SegmentedControl, Sheet, Text, TextField } from '@/components/ui';
import { ChipRow, ConfirmStep, setupStyles, TimeChips } from '@/components/venue/setup-parts';
import { radius, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { formatEurosPlain, parseEurosInput } from '@/lib/money/format';
import type { MenuItem, MenuItemInput } from '@/lib/venue-media';
import { OPEN_TIMES, WEEKDAYS } from '@/lib/venue-setup';

const DEFAULT_FROM = '17:00';
const DEFAULT_TO = '23:00';

type Refusal = Promise<string | null>;

function cents(value: number | null): string {
  return value === null ? '' : formatEurosPlain(value);
}

export function MenuItemSheet({
  item,
  photoUrl,
  canAddPhoto,
  canMoveUp,
  canMoveDown,
  onClose,
  onSave,
  onMove,
  onSetActive,
  onAddPhoto,
  onRemovePhoto,
  onDelete,
}: {
  /** The saved item, or null to add one. */
  item: MenuItem | null;
  photoUrl?: string;
  /** Photo permission is confirmed. */
  canAddPhoto: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onClose: () => void;
  /** Each is null when done, or the server's refusal in words. */
  onSave: (input: MenuItemInput) => Refusal;
  onMove: (move: 'up' | 'down') => Refusal;
  onSetActive: (active: boolean) => Refusal;
  onAddPhoto: () => Refusal;
  onRemovePhoto: () => Refusal;
  onDelete: () => Refusal;
}) {
  const { t } = useTranslation();
  const { height } = useWindowDimensions();
  const [name, setName] = useState(item?.name ?? '');
  const [category, setCategory] = useState(item?.category ?? '');
  const [description, setDescription] = useState(item?.description ?? '');
  const [priceText, setPriceText] = useState(cents(item?.price_cents ?? null));
  const [offer, setOffer] = useState(item?.is_post_match_offer ?? false);
  const [offerPriceText, setOfferPriceText] = useState(cents(item?.offer_price_cents ?? null));
  const [offerText, setOfferText] = useState(item?.offer_text ?? '');
  const [days, setDays] = useState<number[]>(item?.available_weekdays ?? []);
  const [timed, setTimed] = useState(item?.available_from != null);
  const [from, setFrom] = useState(item?.available_from ?? DEFAULT_FROM);
  const [to, setTo] = useState(item?.available_to ?? DEFAULT_TO);
  const [tags, setTags] = useState((item?.dietary_tags ?? []).join(', '));
  const [alcohol, setAlcohol] = useState(item?.is_alcohol ?? false);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(key: string, action: () => Refusal, closeAfter: boolean) {
    if (busy) return;
    setBusy(key);
    setError(null);
    const refusal = await action();
    setBusy(null);
    if (refusal) setError(refusal);
    else if (closeAfter) onClose();
  }

  function save() {
    const priceCents = parseEurosInput(priceText);
    const offerPriceCents = offer && offerPriceText.trim() ? parseEurosInput(offerPriceText) : null;
    if (priceCents === null || (offer && offerPriceText.trim() !== '' && offerPriceCents === null)) {
      setError(t('venueSetup.menuItem.notAnAmount'));
      return;
    }
    return run(
      'save',
      () =>
        onSave({
          name,
          category,
          description,
          priceCents,
          isPostMatchOffer: offer,
          offerPriceCents,
          offerText,
          availableFrom: timed ? from : null,
          availableTo: timed ? to : null,
          availableWeekdays: days.length > 0 ? days : null,
          dietaryTags: tags
            .split(',')
            .map((tag) => tag.trim())
            .filter(Boolean),
          active: item?.active ?? true,
          isAlcohol: alcohol,
        }),
      true,
    );
  }

  function changeFrom(time: string) {
    setFrom(time);
    if (to <= time) setTo(OPEN_TIMES.find((later) => later > time) ?? to);
  }

  return (
    <Sheet visible onClose={onClose} title={item ? item.name : t('venueSetup.menuItem.new')}>
      <ScrollView
        style={{ maxHeight: height * 0.75 }}
        contentContainerStyle={setupStyles.sheet}
        keyboardShouldPersistTaps="handled">
        <TextField label={t('venueSetup.pitch.name')} value={name} onChangeText={setName} maxLength={60} />
        <TextField
          label={t('venueSetup.menuItem.category')}
          helper={t('venueSetup.menuItem.categoryHelper')}
          value={category}
          onChangeText={setCategory}
          maxLength={40}
        />
        <TextField
          label={t('venueSetup.pitch.description')}
          helper={t('venueSetup.optional')}
          value={description}
          onChangeText={setDescription}
          maxLength={200}
          multiline
        />
        <TextField
          label={t('venueSetup.menuItem.price')}
          helper={t('venueSetup.menuItem.priceHelper')}
          value={priceText}
          onChangeText={setPriceText}
          keyboardType="decimal-pad"
        />

        <View style={styles.switchRow}>
          <View style={styles.grow}>
            <Text variant="callout">{t('venueSetup.menuItem.alcohol')}</Text>
            <Text variant="caption" tone="inkMuted">
              {t('venueSetup.menuItem.alcoholHelper')}
            </Text>
          </View>
          <Switch
            testID="item-alcohol"
            accessibilityLabel={t('venueSetup.menuItem.alcohol')}
            value={alcohol}
            onValueChange={setAlcohol}
          />
        </View>

        <SegmentedControl
          accessibilityLabel={t('venueSetup.menuItem.offerOrNot')}
          options={[
            { value: 'off', label: t('venueSetup.menuItem.menuItem') },
            { value: 'on', label: t('venueSetup.menuItem.offer') },
          ]}
          value={offer ? 'on' : 'off'}
          onChange={(value) => setOffer(value === 'on')}
        />
        {offer ? (
          <View style={setupStyles.sheet}>
            <TextField
              label={t('venueSetup.menuItem.offerPrice')}
              helper={t('venueSetup.menuItem.offerPriceHelper')}
              value={offerPriceText}
              onChangeText={setOfferPriceText}
              keyboardType="decimal-pad"
            />
            <TextField
              label={t('venueSetup.menuItem.offerText')}
              helper={t('venueSetup.menuItem.offerTextHelper')}
              value={offerText}
              onChangeText={setOfferText}
              maxLength={120}
            />
          </View>
        ) : null}

        <Text variant="callout">{t('venueSetup.menuItem.days')}</Text>
        <ChipRow>
          {WEEKDAYS.map((d) => (
            <Chip
              key={d.weekday}
              testID={`item-day-${d.weekday}`}
              label={d.short}
              selected={days.includes(d.weekday)}
              onPress={() =>
                setDays((current) =>
                  current.includes(d.weekday)
                    ? current.filter((x) => x !== d.weekday)
                    : [...current, d.weekday].sort((a, b) => a - b),
                )
              }
            />
          ))}
        </ChipRow>
        <SegmentedControl
          accessibilityLabel={t('venueSetup.menuItem.allDayOrSet')}
          options={[
            { value: 'all', label: t('venueSetup.menuItem.allDay') },
            { value: 'set', label: t('venueSetup.menuItem.setTimes') },
          ]}
          value={timed ? 'set' : 'all'}
          onChange={(value) => setTimed(value === 'set')}
        />
        {timed ? (
          <>
            <TimeChips label={t('venueSetup.menuItem.from')} times={OPEN_TIMES} value={from} onChange={changeFrom} testPrefix="item-from" />
            <TimeChips
              label={t('venueSetup.menuItem.until')}
              times={OPEN_TIMES}
              value={to}
              onChange={setTo}
              isDisabled={(time) => time <= from}
              testPrefix="item-to"
            />
          </>
        ) : null}

        <TextField
          label={t('venueSetup.menuItem.tags')}
          helper={t('venueSetup.menuItem.tagsHelper')}
          value={tags}
          onChangeText={setTags}
        />

        {error ? (
          <Text tone="danger" accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
        <Button label={t('venueSetup.menuItem.save')} loading={busy === 'save'} disabled={busy !== null && busy !== 'save'} onPress={save} />

        {item ? (
          <View style={setupStyles.sheet}>
            <Text variant="headline">{t('venueSetup.menuItem.photo')}</Text>
            {photoUrl ? (
              <Image source={{ uri: photoUrl }} contentFit="cover" accessibilityLabel={item.name} style={styles.photo} />
            ) : null}
            {canAddPhoto ? (
              <Button
                label={item.photo_path ? t('venueSetup.menuItem.changePhoto') : t('venueSetup.photos.add')}
                variant="secondary"
                loading={busy === 'photo'}
                disabled={busy !== null && busy !== 'photo'}
                onPress={() => run('photo', onAddPhoto, false)}
              />
            ) : (
              <Text variant="callout" tone="inkMuted">
                {t('venueSetup.menuItem.confirmPhotosFirst')}
              </Text>
            )}
            {item.photo_path ? (
              <Button
                label={t('venueSetup.photos.remove')}
                variant="plain"
                loading={busy === 'unphoto'}
                disabled={busy !== null && busy !== 'unphoto'}
                onPress={() => run('unphoto', onRemovePhoto, false)}
              />
            ) : null}

            <Text variant="headline">{t('venueSetup.menuItem.orderAndVisibility')}</Text>
            <View style={styles.row}>
              {canMoveUp ? (
                <Button
                  label={t('venueSetup.menuItem.moveUp')}
                  variant="secondary"
                  disabled={busy !== null}
                  onPress={() => run('up', () => onMove('up'), false)}
                />
              ) : null}
              {canMoveDown ? (
                <Button
                  label={t('venueSetup.menuItem.moveDown')}
                  variant="secondary"
                  disabled={busy !== null}
                  onPress={() => run('down', () => onMove('down'), false)}
                />
              ) : null}
              <Button
                label={item.active ? t('venueSetup.menuItem.switchOff') : t('venueSetup.menuItem.switchOn')}
                variant="secondary"
                loading={busy === 'active'}
                disabled={busy !== null && busy !== 'active'}
                onPress={() => run('active', () => onSetActive(!item.active), false)}
              />
            </View>
            <Text variant="caption" tone="inkMuted">
              {item.active ? t('venueSetup.menuItem.visible') : t('venueSetup.menuItem.hidden')}
            </Text>

            {confirmDelete ? (
              <ConfirmStep
                message={t('venueSetup.menuItem.deleteWarning')}
                confirmLabel={t('venueSetup.pitch.confirmDelete')}
                busy={busy === 'delete'}
                onConfirm={() => run('delete', onDelete, true)}
                onBack={() => setConfirmDelete(false)}
              />
            ) : (
              <Button
                label={t('venueSetup.menuItem.delete')}
                variant="destructive"
                disabled={busy !== null}
                onPress={() => setConfirmDelete(true)}
              />
            )}
          </View>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  photo: { width: '100%', aspectRatio: 16 / 9, borderRadius: radius.card },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  grow: { flex: 1 },
});
