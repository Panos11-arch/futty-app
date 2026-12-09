// S20C: Browse teams (image 05's "Browse teams"): teams looking for games,
// any level (browse_looking_teams), with a filter chip that opens the filter
// sheet. Tapping a team opens the challenge sheet (the screen owns it).
// R1: a team search with suggestions from the first letter (search_teams);
// tapping a suggestion opens the same challenge sheet.
import { useState } from 'react';
import { FlatList, Keyboard, Pressable, RefreshControl, View } from 'react-native';

import { SearchSuggestions, teamSuggestion, useSuggestionsOpen } from '@/components/booking/search-suggestions';

import { TeamBadge } from '@/components/match/team-badge';
import { FactPill, FactRow } from '@/components/booking/booking-pills';
import { Chip, EmptyState, SkeletonBlock, Text, TextField } from '@/components/ui';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { radius, space } from '@/constants/futty-theme';
import type { TeamResult } from '@/lib/booking-opposition';
import type { LoadState } from '@/lib/booking-search';
import { useTranslation } from '@/lib/i18n';
import { keyboardListProps, searchInputProps } from '@/lib/keyboard';
import { useSearchSuggestions } from '@/lib/search-suggestions';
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
  /** R1: a team picked from the search (it may not be in the list). */
  onOpenSearchedTeam: (team: TeamResult) => void;
};

const filtersSet = (f: BrowseFilters) => Object.values(f).some((v) => v != null);

export function BrowseTeamsView(props: BrowseTeamsViewProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { teams, filters } = props;
  const [query, setQuery] = useState('');
  const list = useSuggestionsOpen();
  const result = useSearchSuggestions(query, { teams: true });
  const rows = result.teams.map((t) =>
    teamSuggestion(t, {
      testID: `browse-teams-suggestion-${t.id}`,
      onPress: () => {
        list.hide();
        props.onOpenSearchedTeam(t);
      },
    }),
  );
  return (
    <View style={styles.screen} testID="browse-teams-screen">
      <View style={styles.header}>
        <TextField
          testID="browse-teams-search"
          variant="search"
          label={t('stats.opponent.browse.search')}
          placeholder={t('stats.opponent.browse.search')}
          value={query}
          onChangeText={(text) => {
            setQuery(text);
            list.show();
          }}
          onFocus={list.show}
          onClear={() => setQuery('')}
          autoCorrect={false}
          {...searchInputProps}
        />
        <SearchSuggestions testID="browse-teams-suggestions" result={result} open={list.open} teams={rows} />
        <View style={styles.chips}>
          <Chip
            label={browseFiltersLabel(filters)}
            selected={filtersSet(filters)}
            onPress={() => {
              // R5a fix 5: one tap opens the sheet: the keyboard and the team
              // suggestions go first, so nothing moves under it.
              Keyboard.dismiss();
              list.hide();
              props.onOpenFilters();
            }}
            testID="browse-teams-filters"
          />
        </View>
      </View>
      {teams.status === 'loading' ? (
        <View style={styles.list} testID="browse-teams-skeleton">
          {[0, 1, 2, 3].map((i) => (
            <SkeletonBlock key={i} width="100%" height={72} />
          ))}
        </View>
      ) : teams.status === 'error' ? (
        <View style={styles.fill} testID="browse-teams-error">
          <EmptyState icon="exclamationmark.circle.fill" message={teams.message} action={{ label: t('stats.opponent.tryAgain'), onPress: props.onRetry }} />
        </View>
      ) : (
        <FlatList
          testID="browse-teams-list"
          data={teams.data}
          keyExtractor={(t) => t.team_id}
          contentContainerStyle={[styles.list, teams.data.length === 0 && styles.fill]}
          refreshControl={<RefreshControl refreshing={props.refreshing} onRefresh={props.onRefresh} />}
          {...keyboardListProps}
          ListEmptyComponent={
            <View testID="browse-teams-empty" style={styles.fill}>
              <EmptyState
                icon="person.2.fill"
                message={t('stats.opponent.browse.empty')}
                action={
                  filtersSet(filters)
                    ? { label: t('leagues.events.clearFilters'), onPress: props.onClearFilters }
                    : { label: t('stats.opponent.browse.refresh'), onPress: props.onRetry }
                }
              />
            </View>
          }
          renderItem={({ item }) => (
            <Pressable
              testID="browse-teams-row"
              accessibilityRole="button"
              accessibilityLabel={t('stats.opponent.browse.rowLabel', { name: item.name, facts: lookingTeamLine(item) })}
              onPress={() => props.onOpenTeam(item)}
              style={styles.row}>
              <TeamBadge name={item.name} kitColour={item.kit_colour} size={44} />
              <View style={styles.text}>
                <Text variant="headline" numberOfLines={1}>
                  {item.name}
                </Text>
                {/* R5a: one fact per grey pill. */}
                <View testID={`browse-teams-facts-${item.team_id}`}>
                  <FactRow>
                    {lookingTeamLine(item)
                      .split(' · ')
                      .map((fact, i) => (
                        <FactPill key={`${i}-${fact}`} label={fact} />
                      ))}
                  </FactRow>
                </View>
              </View>
              {props.challenged.has(item.team_id) ? (
                <Text variant="callout" tone="inkMuted" testID="browse-teams-challenged">
                  {t('stats.opponent.browse.challenged')}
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
  header: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.sm },
  chips: { flexDirection: 'row' },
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
  },
  text: { flex: 1, gap: space.xs },
}));
