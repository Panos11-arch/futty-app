// Reading the menu from a photo (P3b; spec 13 "In-app orders from the venue's
// menu"; the "Futty new features" canvas, row 3, "Venue uploads its menu").
// Staff upload a photo or a PDF (Photo and PDF, side by side; after a read,
// "Upload another photo or PDF" brings them back); the items read-menu found
// come back as drafts with
// editable names, categories and prices and an Alcohol switch each, and "Add
// an item" adds an empty one. "Check every name and price. Nothing shows to
// players until you publish." Publish menu saves them one by one through
// save_menu_item (lib/menu-upload.ts): the saved ones leave the list, and on
// a refusal the rest stay, with how many were published, so nothing is saved
// twice. A PDF is shown by its own name (Panos, 10 December).
import { useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';

import { Button, Card, Text, TextField } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import {
  emptyDraft,
  pickMenuPdf,
  publishDrafts,
  readMenuPdf,
  readMenuPhoto,
  type MenuDraft,
  type MenuFileKind,
  type PickedPdf,
} from '@/lib/menu-upload';
import { describeMediaError, pickAndCompressPhoto } from '@/lib/venue-media';

type Busy = 'reading' | 'publishing' | null;

/** The last part of a file's address: "menu-photo.jpg". */
function fileName(uri: string): string {
  return uri.split('/').pop() ?? uri;
}

export function MenuReadSection({
  venueId,
  onPublished,
  pick = pickAndCompressPhoto,
  pickPdf = pickMenuPdf,
}: {
  venueId: string;
  /** After items were saved: the list below reloads. */
  onPublished: () => void;
  /** For tests; the screen uses the photo library. */
  pick?: () => Promise<string | null>;
  /** For tests; the screen uses the system's file picker. */
  pickPdf?: () => Promise<PickedPdf | null>;
}) {
  const { t } = useTranslation();
  const [drafts, setDrafts] = useState<MenuDraft[]>([]);
  const [read, setRead] = useState<{ file: string; count: number; kind: MenuFileKind } | null>(null);
  /** After a read: whether "Upload another photo or PDF" was tapped, showing Photo and PDF again. */
  const [choosing, setChoosing] = useState(false);
  /** Which choice is being read, for its spinner. */
  const [reading, setReading] = useState<MenuFileKind | null>(null);
  /** Once something was read or a draft added, the choice becomes "Upload another". */
  const started = read !== null || drafts.length > 0;
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function upload(kind: MenuFileKind) {
    if (busy) return;
    setError(null);
    setDone(null);
    let file: { uri: string; name: string } | null;
    try {
      if (kind === 'pdf') {
        file = await pickPdf();
      } else {
        const uri = await pick();
        file = uri ? { uri, name: fileName(uri) } : null;
      }
    } catch {
      setError(kind === 'pdf' ? t('venueSetup.menuRead.errors.pickerPdf') : describeMediaError('picker_failed'));
      return;
    }
    if (!file) return;
    setBusy('reading');
    setReading(kind);
    const outcome = await (kind === 'pdf' ? readMenuPdf : readMenuPhoto)(venueId, file.uri);
    setBusy(null);
    setReading(null);
    if (outcome.error !== null) {
      setError(outcome.error);
      return;
    }
    setChoosing(false);
    setRead({ file: file.name, count: outcome.drafts.length, kind });
    // A second file adds its items under the first one's.
    setDrafts((current) => [...current, ...outcome.drafts]);
  }

  function change(key: string, patch: Partial<MenuDraft>) {
    setDrafts((current) => current.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  }

  async function publish() {
    if (busy || drafts.length === 0) return;
    setBusy('publishing');
    setError(null);
    setDone(null);
    const total = drafts.length;
    const outcome = await publishDrafts(venueId, drafts);
    setBusy(null);
    setDrafts(outcome.left);
    if (outcome.published > 0) onPublished();
    if (outcome.error) {
      setError(outcome.error);
      setDone(t('venueSetup.menuRead.publishedSome', { done: outcome.published, total }));
    } else {
      setRead(null);
      setDone(tCount('venueSetup.menuRead.publishedAll', outcome.published));
    }
  }

  return (
    <Card testID="menu-read">
      <View style={styles.stack}>
        {read ? (
          <Text variant="callout" testID="menu-read-file">
            {tCount('venueSetup.menuRead.fileRead', read.count, { file: read.file })}
          </Text>
        ) : null}
        {started && !choosing ? (
          <Button
            testID="menu-read-upload"
            label={t('venueSetup.menuRead.uploadAnother')}
            variant="plain"
            disabled={busy !== null}
            onPress={() => setChoosing(true)}
          />
        ) : (
          <>
            <Text variant="callout">{started ? t('venueSetup.menuRead.uploadAnother') : t('venueSetup.menuRead.upload')}</Text>
            <View style={styles.choices}>
              <View style={styles.grow}>
                <Button
                  testID="menu-read-photo"
                  label={t('venueSetup.menuRead.photo')}
                  variant="secondary"
                  fullWidth
                  loading={busy === 'reading' && reading === 'photo'}
                  disabled={busy !== null}
                  onPress={() => void upload('photo')}
                />
              </View>
              <View style={styles.grow}>
                <Button
                  testID="menu-read-pdf"
                  label={t('venueSetup.menuRead.pdf')}
                  variant="secondary"
                  fullWidth
                  loading={busy === 'reading' && reading === 'pdf'}
                  disabled={busy !== null}
                  onPress={() => void upload('pdf')}
                />
              </View>
            </View>
          </>
        )}
        {busy === 'reading' ? (
          <Text variant="caption" tone="inkMuted">
            {t('venueSetup.menuRead.reading')}
          </Text>
        ) : null}
        {read && read.count === 0 && drafts.length === 0 ? (
          <Text variant="callout" tone="inkMuted" testID="menu-read-none">
            {t(read.kind === 'pdf' ? 'venueSetup.menuRead.noneFoundPdf' : 'venueSetup.menuRead.noneFound')}
          </Text>
        ) : null}

        {drafts.length > 0 ? (
          <Text variant="callout" tone="warning" testID="menu-read-check">
            {`${t('venueSetup.menuRead.check')} ${t('venueSetup.menuRead.checkHidden')}`}
          </Text>
        ) : null}
        {drafts.map((d, index) => (
          <View key={d.key} style={styles.draft} testID={`draft-${index}`}>
            <TextField
              label={t('venueSetup.pitch.name')}
              value={d.name}
              onChangeText={(name) => change(d.key, { name })}
              maxLength={60}
            />
            <TextField
              label={t('venueSetup.menuItem.category')}
              helper={t('venueSetup.optional')}
              value={d.category}
              onChangeText={(category) => change(d.key, { category })}
              maxLength={40}
            />
            <TextField
              label={t('venueSetup.menuRead.priceEuros')}
              helper={t('venueSetup.menuItem.priceHelper')}
              value={d.priceText}
              onChangeText={(priceText) => change(d.key, { priceText })}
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
                testID={`draft-${index}-alcohol`}
                accessibilityLabel={t('venueSetup.menuItem.alcohol')}
                value={d.isAlcohol}
                onValueChange={(isAlcohol) => change(d.key, { isAlcohol })}
              />
            </View>
            <Button
              label={t('venueSetup.menuRead.remove')}
              variant="plain"
              disabled={busy !== null}
              onPress={() => setDrafts((current) => current.filter((x) => x.key !== d.key))}
            />
          </View>
        ))}

        <Button
          testID="menu-read-add"
          label={t('venueSetup.menuRead.addItem')}
          variant="secondary"
          disabled={busy !== null}
          onPress={() => setDrafts((current) => [...current, emptyDraft()])}
        />

        {done ? (
          <Text variant="callout" tone={error ? 'warning' : 'success'} testID="menu-read-done" accessibilityLiveRegion="polite">
            {done}
          </Text>
        ) : null}
        {error ? (
          <Text tone="danger" accessibilityRole="alert" testID="menu-read-error">
            {error}
          </Text>
        ) : null}
        {drafts.length > 0 ? (
          <Button
            testID="menu-read-publish"
            label={t('venueSetup.menuRead.publish')}
            loading={busy === 'publishing'}
            disabled={busy !== null && busy !== 'publishing'}
            fullWidth
            onPress={() => void publish()}
          />
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.md },
  draft: { gap: space.sm, paddingTop: space.md },
  choices: { flexDirection: 'row', gap: space.md },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  grow: { flex: 1 },
});
