// S20C: Browse teams (image 05's "Browse teams"): teams looking for games,
// any level (browse_looking_teams), with a filter chip that opens the filter
// sheet. Tapping a team opens the challenge sheet (the screen owns it).
import { FlatList, Pressable, RefreshControl, View } from 'react-native';

import { TeamBadge } from '@/components/match/team-badge';
import { Chip, EmptyState, SkeletonBlock, Text } from '@/components/ui';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { hairline, radius, space } from '@/constants/futty-theme';
import type { LoadState } from '@/lib/booking-search';
import { browseFiltersLabel, lookingTeamLine, type BrowseFilters, type LookingTeam } from '@/lib/match/opponent';
import { makeStyles } from '@/lib/theme';

export type BrowseTeamsViewProps = {
  teams: LoadState<LookingTeam[]>;
  filters: BrowseFilters;
  /** Teams challenged on this visit. */
  challenged: Set<string>;
  refreshing: boolean;
  onRefresh: () => void;
  onRetry: () => void;
  onOpenFilters: () => void;
  onClearFilters: () => void;
  onOpenTeam: (team: LookingTeam) => void;
};

const filtersSet = (f: BrowseFilters) => Object.values(f).some((v) => v != null);

export function BrowseTeamsView(props: BrowseTeamsViewProps) {
  const styles = useStyles();
  const { teams, filters } = props;
  return (
    <View style={styles.screen} testID="browse-teams-screen">
      <View style={styles.header}>
        <Chip label={browseFiltersLabel(filters)} selected={filtersSet(filters)} onPress={props.onOpenFilters} testID="browse-teams-filters" />
      </View>
      {teams.status === 'loading' ? (
        <View style={styles.list} testID="browse-teams-skeleton">
          {[0, 1, 2, 3].map((i) => (
            <SkeletonBlock key={i} width="100%" height={72} />
          ))}
        </View>
      ) : teams.status === 'error' ? (
        <View style={styles.fill} testID="browse-teams-error">
          <EmptyState icon="exclamationmark.circle.fill" message={teams.message} action={{ label: 'Try again', onPress: props.onRetry }} />
        </View>
      ) : (
        <FlatList
          testID="browse-teams-list"
          data={teams.data}
          keyExtractor={(t) => t.team_id}
          contentContainerStyle={[styles.list, teams.data.length === 0 && styles.fill]}
          refreshControl={<RefreshControl refreshing={props.refreshing} onRefresh={props.onRefresh} />}
          ListEmptyComponent={
            <View testID="browse-teams-empty" style={styles.fill}>
              <EmptyState
                icon="person.2.fill"
                message="No team is looking for games."
                action={
                  filtersSet(filters)
                    ? { label: 'Clear filters', onPress: props.onClearFilters }
                    : { label: 'Refresh', onPress: props.onRetry }
                }
              />
            </View>
          }
          renderItem={({ item }) => (
            <Pressable
              testID="browse-teams-row"
              accessibilityRole="button"
              accessibilityLabel={`${item.name}. ${lookingTeamLine(item)}`}
              onPress={() => props.onOpenTeam(item)}
              style={styles.row}>
              <TeamBadge name={item.name} kitColour={item.kit_colour} size={44} />
              <View style={styles.text}>
                <Text variant="headline" numberOfLines={1}>
                  {item.name}
                </Text>
                <Text variant="callout" tone="inkMuted" numberOfLines={2}>
                  {lookingTeamLine(item)}
                </Text>
              </View>
              {props.challenged.has(item.team_id) ? (
                <Text variant="callout" tone="inkMuted" testID="browse-teams-challenged">
                  Challenged
                </Text>
              ) : item.rank != null ? (
                <Text variant="headline" tabular>{`#${item.rank}`}</Text>
              ) : null}
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: { flexDirection: 'row', paddingHorizontal: space.lg, paddingVertical: space.md },
  list: { paddingHorizontal: space.lg, paddingBottom: space.xl, gap: space.sm },
  fill: { flexGrow: 1, justifyContent: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: MIN_TOUCH,
    padding: space.md,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: hairline,
    borderColor: colors.border,
  },
  text: { flex: 1, gap: space.xs },
}));
