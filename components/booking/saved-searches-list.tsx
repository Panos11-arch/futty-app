// The player's saved searches (decided 18 November): each one with what it
// looks for, and Delete. A player can delete a search at any time.
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';

import { Banner, Button, EmptyState, IconSymbol, SkeletonBlock, Text } from '@/components/ui';
import { DISABLED_OPACITY, ICON } from '@/components/ui/foundation';
import { FactPill, FactRow, IconCircle } from '@/components/venue/venue-parts';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';
import type { LoadState } from '@/lib/booking-search';
import { type SavedSearch, savedSearchDetail, savedSearchTitle } from '@/lib/saved-searches';

export type SavedSearchesListProps = {
  searches: LoadState<SavedSearch[]>;
  /** The search being deleted, if any. */
  deletingId: string | null;
  /** A failed delete, in plain words. */
  error: string | null;
  onDelete: (id: string) => void;
  onRetry: () => void;
  onNewSearch: () => void;
};

export function SavedSearchesList({ searches, deletingId, error, onDelete, onRetry, onNewSearch }: SavedSearchesListProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  if (searches.status === 'loading') {
    return (
      <View style={[styles.screen, styles.content]}>
        <SkeletonBlock width="100%" height={controlSize.circle.md + space.xl} />
        <SkeletonBlock width="100%" height={controlSize.circle.md + space.xl} />
      </View>
    );
  }
  if (searches.status === 'error') {
    return (
      <View style={styles.screen}>
        <EmptyState
          icon="exclamationmark.circle.fill"
          message={searches.message}
          action={{ label: 'Try again', onPress: onRetry }}
        />
      </View>
    );
  }
  if (searches.data.length === 0) {
    return (
      <View style={styles.screen}>
        <EmptyState icon="magnifyingglass" message="No saved searches yet." />
        <View style={styles.newEmpty}>
          <Button testID="saved-searches-new" label="Add search" onPress={onNewSearch} />
        </View>
      </View>
    );
  }
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {error ? <Banner tone="danger" message={error} /> : null}
      {searches.data.map((s) => (
        // R5c part 2 (image 25, look only): a search circle in front, the
        // filters as grey pills that wrap, Delete as a red circle (at once,
        // as before).
        <View key={s.id} testID={`saved-search-${s.id}`} style={styles.card}>
          <IconCircle icon="magnifyingglass" testID={`saved-search-${s.id}-circle`} />
          <View style={styles.text}>
            <Text variant="body">{savedSearchTitle(s)}</Text>
            <FactRow>
              {savedSearchDetail(s)
                .split(' · ')
                .map((fact, i) => (
                  <FactPill key={`${i}-${fact}`} label={fact} />
                ))}
            </FactRow>
          </View>
          <Pressable
            testID={`delete-${s.id}`}
            accessibilityRole="button"
            accessibilityLabel="Delete"
            accessibilityState={{ busy: deletingId === s.id, disabled: deletingId !== null }}
            disabled={deletingId !== null}
            onPress={() => onDelete(s.id)}
            style={[styles.delete, deletingId !== null && deletingId !== s.id && styles.inactive]}>
            {deletingId === s.id ? (
              <ActivityIndicator color={colors.danger} />
            ) : (
              <IconSymbol name="trash.fill" size={ICON.small} color={colors.danger} />
            )}
          </Pressable>
        </View>
      ))}
      <Button testID="saved-searches-new" label="Add search" variant="secondary" onPress={onNewSearch} fullWidth />
    </ScrollView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: space.lg, gap: space.md, paddingBottom: space.xxl },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
  },
  delete: {
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    backgroundColor: colors.dangerLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inactive: { opacity: DISABLED_OPACITY },
  text: { flex: 1, gap: space.xs },
  newEmpty: { alignItems: 'center' },
}));
