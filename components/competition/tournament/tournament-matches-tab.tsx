// S10A Matches (SofaScore 11-14): chips By date | By group | By round |
// By team. Rows show AP with the shootout score after penalties. No bells.
import { useMemo, useState } from 'react';
import { RefreshControl, SectionList, View } from 'react-native';

import { AdBanner } from '@/components/ads/ad-banner';
import { DropdownButton } from '@/components/competition/dropdown-button';
import { OptionSheet } from '@/components/competition/option-sheet';
import { FixtureRow } from '@/components/competition/tournament/fixture-row';
import { Banner } from '@/components/ui/banner';
import { Chip } from '@/components/ui/chip';
import { EmptyState } from '@/components/ui/empty-state';
import { SkeletonBlock } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import {
  groupFixturesByDate,
  groupFixturesByGroup,
  groupFixturesByRound,
  type TournamentTeam,
} from '@/lib/match/tournament-api';
import { useTournamentMatches } from '@/lib/match/use-tournament';
import { makeStyles } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';
import { useEfekTimes } from '@/lib/calendar/event-time-context';

type Mode = 'date' | 'group' | 'round' | 'team';

const MODES: { value: Mode; key: string }[] = [
  { value: 'date', key: 'leagues.matches.byDate' },
  { value: 'group', key: 'leagues.matches.byGroup' },
  { value: 'round', key: 'leagues.matches.byStage' },
  { value: 'team', key: 'leagues.matches.byTeam' },
];

export function TournamentMatchesTab({
  tournamentId,
  teams,
  onSeeStandings,
}: {
  tournamentId: string;
  /** The registered teams, for By team. */
  teams: TournamentTeam[];
  onSeeStandings: () => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [mode, setMode] = useState<Mode>('date');
  const [teamId, setTeamId] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const matches = useTournamentMatches(tournamentId, mode === 'team' ? teamId : null);
  // Bug hunt 12 Dec (bug 11): an EFEK tournament's days are UK days.
  const efek = useEfekTimes();

  const sections = useMemo(() => {
    const rows = matches.status === 'ready' ? matches.matches : [];
    if (mode === 'group') return groupFixturesByGroup(rows);
    if (mode === 'round') return groupFixturesByRound(rows);
    if (mode === 'team' && !teamId) return [];
    return groupFixturesByDate(rows, { efek });
  }, [mode, matches, teamId, efek]);

  const pickMode = (m: Mode) => {
    setMode(m);
    if (m === 'team') setPicking(true);
  };

  const refresh = async () => {
    setRefreshing(true);
    await matches.reload();
    setRefreshing(false);
  };

  const teamName = teams.find((team) => team.teamId === teamId)?.teamName;

  const header = (
    <View style={styles.header}>
      <View style={styles.chips}>
        {MODES.map((m) => (
          <Chip
            key={m.value}
            label={t(m.key)}
            selected={mode === m.value}
            onPress={() => pickMode(m.value)}
            testID={`tournament-matches-${m.value}`}
          />
        ))}
      </View>
      {mode === 'team' ? (
        <DropdownButton
          bordered
          label={teamName ?? t('leagues.matches.selectTeam')}
          accessibilityLabel={t('leagues.matches.selectTeam')}
          onPress={() => setPicking(true)}
          testID="tournament-matches-team-picker"
        />
      ) : null}
    </View>
  );

  return (
    <View style={styles.screen}>
      {matches.status === 'loading' ? (
        <View testID="tournament-matches-skeleton" style={styles.content}>
          {header}
          {[0, 1, 2].map((i) => (
            <SkeletonBlock key={i} width="100%" height={SKELETON_CARD} />
          ))}
        </View>
      ) : matches.status === 'error' ? (
        <View style={styles.content}>
          {header}
          <Banner tone="danger" message={t('leagues.matches.loadFailed')} action={{ label: t('ui.tryAgain'), onPress: matches.reload }} />
        </View>
      ) : (
        <SectionList
          testID="tournament-matches"
          sections={sections}
          keyExtractor={(f) => f.fixtureId}
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
          stickySectionHeadersEnabled={false}
          ListHeaderComponent={header}
          ListEmptyComponent={
            mode === 'team' && !teamId ? null : (
              <EmptyState icon="soccerball" message={t('leagues.matches.empty')} action={{ label: t('leagues.matches.seeStandings'), onPress: onSeeStandings }} />
            )
          }
          renderSectionHeader={({ section }) => (
            <Text variant="headline" style={styles.sectionTitle} accessibilityRole="header">
              {section.title}
            </Text>
          )}
          renderItem={({ item }) => <FixtureRow fixture={item} />}
          ListFooterComponent={sections.length > 0 ? <AdBanner testID="tournament-matches-ad" /> : null}
        />
      )}
      <OptionSheet
        visible={picking}
        onClose={() => setPicking(false)}
        title={t('leagues.matches.team')}
        options={teams.map((team) => ({ key: team.teamId, label: team.teamName }))}
        selectedKey={teamId}
        onSelect={setTeamId}
        search
        testID="tournament-teams"
      />
    </View>
  );
}

const SKELETON_CARD = space.xxl * 3;

const useStyles = makeStyles(() => ({
  screen: { flex: 1 },
  content: { padding: space.lg, paddingBottom: space.xxl * 3 },
  header: { gap: space.md, paddingBottom: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  sectionTitle: { paddingTop: space.md, paddingBottom: space.sm },
}));
