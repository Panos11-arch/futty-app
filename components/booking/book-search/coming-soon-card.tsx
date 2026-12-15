// A venue that isn't live yet, on Book a pitch (decided by Panos, 1
// December): the venue result card's look (the panel with the name over it,
// then the place line), greyed, with "Coming soon" in place of the price and
// the times. No photo, no heart, no price, no times, and it takes no taps:
// nobody can open the venue or book there until a founder sets it live.
import { View } from 'react-native';

import { Card, Text } from '@/components/ui';
import { DISABLED_OPACITY } from '@/components/ui/foundation';
import { radius, space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';
import { cityLabel } from '@/lib/city-label';
import { useTranslation } from '@/lib/i18n';
import type { ComingSoonVenue } from '@/lib/use-venues';

export function ComingSoonCard({ venue }: { venue: ComingSoonVenue }) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <View
      testID={`book-soon-${venue.id}`}
      accessible
      accessibilityLabel={t('bookSearch.comingSoonLabel', { name: venue.name })}
      accessibilityState={{ disabled: true }}
      style={styles.greyed}>
      <Card padded={false}>
        <View style={styles.top}>
          <View style={[styles.fill, styles.panel]} />
          <View style={styles.nameBand}>
            <Text variant="title" tone="onNight" numberOfLines={2}>
              {venue.name}
            </Text>
          </View>
        </View>
        <View style={styles.body}>
          {venue.city ? (
            <Text variant="callout" tone="inkMuted" style={styles.place}>
              {cityLabel(venue.city)}
            </Text>
          ) : (
            <View style={styles.place} />
          )}
          <Text variant="headline" tone="inkMuted">
            {t('bookSearch.comingSoon')}
          </Text>
        </View>
      </Card>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  greyed: { opacity: DISABLED_OPACITY },
  top: {
    aspectRatio: 16 / 9,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  panel: { backgroundColor: colors.night },
  nameBand: { padding: space.lg, backgroundColor: colors.scrim },
  body: { padding: space.lg, flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  place: { flex: 1 },
}));
