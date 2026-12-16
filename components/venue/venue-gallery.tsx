// The venue page's photos (S5; 03-venue-book-tab): swipeable, with Back
// over them; a tap opens them full screen. A venue with no photos shows its
// initials on a grey panel. R5b (Futty Redesign 2): the gallery sits inside
// the page's side margins with the card radius (24); Share and Ask Futty AI
// moved to the page's night hero, so the gallery isn't a second dark panel.
import { Image } from 'expo-image';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton, Text } from '@/components/ui';
import { initials } from '@/components/ui/avatar';
import { radius, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import { useScreenCover } from '@/lib/screen-covers';

/** The photos' height as a share of the screen's width. */
const HERO_RATIO = 0.62;

export type VenueGalleryProps = {
  name: string;
  urls: string[];
  onBack: () => void;
};

export function VenueGallery({ name, urls, onBack }: VenueGalleryProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { width: screen } = useWindowDimensions();
  const [open, setOpen] = useState<number | null>(null);
  // Inside the page's side margins.
  const width = screen - space.lg * 2;
  const size = { width, height: width * HERO_RATIO };

  return (
    <View testID="venue-gallery-frame" style={[size, styles.frame]}>
      {urls.length === 0 ? (
        <View testID="venue-gallery-placeholder" style={[styles.placeholder, size]}>
          <Text variant="display" tone="inkMuted">
            {initials(name)}
          </Text>
        </View>
      ) : (
        <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} testID="venue-gallery">
          {urls.map((url, i) => (
            <Pressable
              key={url}
              testID="venue-gallery-open"
              accessibilityRole="imagebutton"
              accessibilityLabel={t('venuePage.photoLabel', { number: i + 1, total: urls.length, name })}
              onPress={() => setOpen(i)}>
              <Image testID="venue-gallery-photo" source={{ uri: url }} contentFit="cover" style={size} />
            </Pressable>
          ))}
        </ScrollView>
      )}
      <View style={styles.overlay} pointerEvents="box-none">
        <IconButton testID="venue-back" icon="chevron.left" accessibilityLabel={t('venueSetup.back')} onPress={onBack} variant="surface" />
      </View>
      {open !== null ? <PhotoViewer urls={urls} name={name} first={open} onClose={() => setOpen(null)} /> : null}
    </View>
  );
}

function PhotoViewer({ urls, name, first, onClose }: { urls: string[]; name: string; first: number; onClose: () => void }) {
  useScreenCover(true);
  const styles = useStyles();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View testID="venue-photo-viewer" style={styles.viewer}>
        <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} contentOffset={{ x: width * first, y: 0 }}>
          {urls.map((url, i) => (
            <Image
              key={url}
              source={{ uri: url }}
              contentFit="contain"
              accessibilityLabel={t('venuePage.photoLabel', { number: i + 1, total: urls.length, name })}
              style={{ width, height }}
            />
          ))}
        </ScrollView>
        <View style={[styles.close, { top: insets.top + space.sm }]}>
          <View style={styles.round}>
            <IconButton icon="xmark" accessibilityLabel={t('venuePage.close')} onPress={onClose} variant="surface" />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  frame: { borderRadius: radius.card, overflow: 'hidden' },
  placeholder: { backgroundColor: colors.fill, alignItems: 'center', justifyContent: 'center' },
  overlay: { position: 'absolute', top: space.md, left: space.md },
  round: { borderRadius: radius.pill },
  viewer: { flex: 1, backgroundColor: colors.night },
  close: { position: 'absolute', right: space.lg },
}));
