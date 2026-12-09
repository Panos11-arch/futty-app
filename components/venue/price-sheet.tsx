// One format's price an hour (P6e; spec 13 "Venue setup", "Pitch prices"):
// one price, the same on every day and at every hour. Staff type it; it is
// read as whole cents by parseEurosInput, never through a floating-point
// number, and the server decides whether it is allowed (a €0 price is
// refused there). New prices apply to new bookings only.
import { useState } from 'react';
import { ScrollView, useWindowDimensions } from 'react-native';

import { Button, Sheet, Text, TextField } from '@/components/ui';
import { setupStyles } from '@/components/venue/setup-parts';
import { useTranslation } from '@/lib/i18n';
import { formatEurosPlain, parseEurosInput } from '@/lib/money/format';
import { newPricesNote, type PriceInput, type PriceRule } from '@/lib/venue-setup';
import { formatLabel } from '@/lib/venue-today';

export function PriceSheet({
  format,
  rule,
  onClose,
  onSave,
  onRemove,
}: {
  format: string;
  /** The saved price, or undefined when the format has none. */
  rule: PriceRule | undefined;
  onClose: () => void;
  /** Null when saved, or the server's refusal in words. */
  onSave: (input: PriceInput) => Promise<string | null>;
  onRemove: () => Promise<string | null>;
}) {
  const { t } = useTranslation();
  const { height } = useWindowDimensions();
  const [priceText, setPriceText] = useState(rule ? formatEurosPlain(rule.price_cents) : '');
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (busy) return;
    const priceCents = parseEurosInput(priceText);
    if (priceCents === null) {
      setError(t('venueSetup.price.notAnAmount'));
      return;
    }
    setBusy('save');
    setError(null);
    const refusal = await onSave({ format, priceCents });
    setBusy(null);
    if (refusal) setError(refusal);
    else onClose();
  }

  async function remove() {
    if (busy) return;
    setBusy('remove');
    setError(null);
    const refusal = await onRemove();
    setBusy(null);
    if (refusal) setError(refusal);
    else onClose();
  }

  return (
    <Sheet visible onClose={onClose} title={t('venueSetup.price.title', { format: formatLabel(format) })}>
      <ScrollView
        style={{ maxHeight: height * 0.75 }}
        contentContainerStyle={setupStyles.sheet}
        keyboardShouldPersistTaps="handled">
        <Text variant="callout" tone="inkMuted">
          {newPricesNote()}
        </Text>
        <TextField
          label={t('venueSetup.price.label')}
          helper={t('venueSetup.price.helper')}
          value={priceText}
          onChangeText={setPriceText}
          keyboardType="decimal-pad"
        />

        {error ? (
          <Text tone="danger" accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
        <Button label={t('venueSetup.price.save')} size="lg" fullWidth loading={busy === 'save'} disabled={busy === 'remove'} onPress={save} />
        {rule ? (
          <>
            <Button
              label={t('venueSetup.price.remove')}
              variant="destructive"
              loading={busy === 'remove'}
              disabled={busy === 'save'}
              onPress={remove}
            />
            <Text variant="caption" tone="inkMuted">
              {t('venueSetup.price.withoutPrice', { format: formatLabel(format) })}
            </Text>
          </>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}
