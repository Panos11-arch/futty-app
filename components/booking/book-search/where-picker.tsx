// "Where do you want to play?" (Playtomic 05): a full-screen picker. Type a
// venue or town (towns of live venues from the server), or pick a recent
// place, or browse every venue. On Book a pitch, "Around me" first (S17):
// the location is asked for only when it's tapped. Venues that aren't live
// yet match too, after the live ones, greyed as "Coming soon": they can't be
// chosen (decided by Panos, 1 December).
import { useEffect, useState } from 'react';
import { FlatList, Modal, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, IconButton, ListRow, SectionHeader, Text } from '@/components/ui';
import { DISABLED_OPACITY, ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { radius, space } from '@/constants/futty-theme';
import { filterPlaces, placeLabel, type BookPlace, type PlaceVenue } from '@/lib/booking-search';
import { makeStyles, useTheme } from '@/lib/theme';
import { keyboardListProps, searchInputProps, useKeyboardHeight } from '@/lib/keyboard';
import { useTranslation } from '@/lib/i18n';
import { useScreenCover } from '@/lib/screen-covers';

export type WherePickerProps = {
  visible: boolean;
  onClose: () => void;
  towns: string[];
  venues: PlaceVenue[];
  recents: BookPlace[];
  onPick: (place: BookPlace) => void;
  onMissingVenue: () => void;
  /** iOS: the picker has finished closing (another modal may open now). */
  onDismissed?: () => void;
  /** S17, Book a pitch only: "Around me". Find a match has none. */
  onAroundMe?: () => void;
  /** Book a pitch only: venues that aren't live yet, listed greyed after the
   *  live ones; they can't be chosen. */
  comingSoon?: PlaceVenue[];
};

type Row = {
  key: string;
  testID: string;
  title: string;
  icon: 'mappin.and.ellipse' | 'sportscourt.fill';
  /** Null for a venue that isn't live yet: it can't be chosen. */
  place: BookPlace | null;
};

export function WherePicker({
  visible,
  onClose,
  towns,
  venues,
  recents,
  onPick,
  onMissingVenue,
  onDismissed,
  onAroundMe,
  comingSoon = [],
}: WherePickerProps) {
  useScreenCover(visible);
  const keyboard = useKeyboardHeight();
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors, maxFontSizeMultiplier } = useTheme();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');

  useEffect(() => {
    if (visible) setText('');
  }, [visible]);

  const typing = text.trim().length > 0;
  const matches = filterPlaces(text, towns, venues);
  const rows: Row[] = [
    ...matches.towns.map((town) => ({
      key: `town:${town}`,
      testID: `book-where-town-${town}`,
      title: town,
      icon: 'mappin.and.ellipse' as const,
      place: { kind: 'town' as const, town },
    })),
    ...matches.venues.map((v) => ({
      key: `venue:${v.id}`,
      testID: `book-where-venue-${v.id}`,
      title: v.name,
      icon: 'sportscourt.fill' as const,
      place: { kind: 'venue' as const, venueId: v.id, name: v.name },
    })),
    ...filterPlaces(text, [], comingSoon).venues.map((v) => ({
      key: `soon:${v.id}`,
      testID: `book-where-soon-${v.id}`,
      title: v.name,
      icon: 'sportscourt.fill' as const,
      place: null,
    })),
  ];

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
      onDismiss={onDismissed}>
      <View style={[styles.screen, { paddingTop: insets.top + space.md, paddingBottom: Math.max(insets.bottom, keyboard) }]}>
        <View style={styles.header}>
          <Text variant="title" accessibilityRole="header" style={styles.title}>
            {t('bookSearch.where.title')}
          </Text>
          <IconButton testID="book-where-close" icon="xmark" accessibilityLabel={t('ui.close')} onPress={onClose} />
        </View>
        <TextInput
          testID="book-where-input"
          accessibilityLabel={t('bookSearch.where.placeholder')}
          placeholder={t('bookSearch.where.placeholder')}
          placeholderTextColor={colors.inkMuted}
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          value={text}
          onChangeText={setText}
          autoFocus
          autoCorrect={false}
          {...searchInputProps}
          style={styles.input}
        />
        {typing ? (
          rows.length > 0 ? (
            <FlatList
              testID="book-where-results"
              data={rows}
              keyExtractor={(r) => r.key}
              {...keyboardListProps}
              renderItem={({ item }) => {
                const place = item.place;
                if (!place) {
                  return (
                    <View
                      testID={item.testID}
                      accessible
                      accessibilityLabel={t('bookSearch.comingSoonLabel', { name: item.title })}
                      accessibilityState={{ disabled: true }}
                      style={styles.soon}>
                      <ListRow
                        title={item.title}
                        leading={{ icon: item.icon }}
                        trailing={
                          <Text variant="callout" tone="inkMuted">
                            {t('bookSearch.comingSoon')}
                          </Text>
                        }
                      />
                    </View>
                  );
                }
                return (
                  <ListRow
                    testID={item.testID}
                    title={item.title}
                    leading={
                      place.kind === 'venue'
                        ? {
                            // 9D, Futty Night (spec 15 section 0.2.1): a venue's
                            // pitch icon wears the pitches feature colour.
                            circle: (
                              <View testID="list-row-leading-icon">
                                <IconSymbol name={item.icon} size={ICON.regular} color={colors.featurePitches} />
                              </View>
                            ),
                          }
                        : { icon: item.icon }
                    }
                    onPress={() => onPick(place)}
                  />
                );
              }}
            />
          ) : (
            <View style={styles.none}>
              <Text variant="headline">{t('bookSearch.noVenues')}</Text>
              <Button
                testID="book-where-missing-venue"
                label={t('bookSearch.suggestVenue')}
                variant="secondary"
                onPress={onMissingVenue}
              />
            </View>
          )
        ) : (
          <View>
            {onAroundMe ? (
              <ListRow
                testID="book-where-around-me"
                title={t('bookSearch.aroundMe')}
                leading={{ icon: 'mappin.and.ellipse' }}
                chevron
                onPress={onAroundMe}
              />
            ) : null}
            <ListRow
              testID="book-where-all"
              title={t('bookSearch.where.browseAll')}
              leading={{ icon: 'building.2.fill' }}
              chevron
              onPress={() => onPick({ kind: 'all' })}
            />
            {recents.length > 0 ? (
              <View style={styles.recent}>
                <SectionHeader title={t('bookSearch.where.recent')} />
                {recents.map((place, i) => (
                  <ListRow
                    key={placeLabel(place) + i}
                    testID={`book-where-recent-${i}`}
                    title={placeLabel(place)}
                    leading={{ icon: 'clock.fill' }}
                    chevron
                    onPress={() => onPick(place)}
                  />
                ))}
              </View>
            ) : null}
          </View>
        )}
      </View>
    </Modal>
  );
}

const useStyles = makeStyles(({ colors, type }) => ({
  screen: { flex: 1, backgroundColor: colors.surface, paddingHorizontal: space.lg, gap: space.lg },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  title: { flex: 1 },
  input: {
    ...type.body,
    minHeight: MIN_TOUCH,
    borderRadius: radius.control,
    backgroundColor: colors.fill,
    paddingHorizontal: space.lg,
    color: colors.ink,
  },
  none: { alignItems: 'flex-start', gap: space.md, paddingTop: space.md },
  recent: { paddingTop: space.lg },
  soon: { opacity: DISABLED_OPACITY },
}));
