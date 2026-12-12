import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';

import { CompetitionRow, DirectoryLabel, factsOf } from '@/components/match/competition-row';
import { EfekCard } from '@/components/match/efek-card';
import { EfekTeams } from '@/components/match/efek-teams';
import { Banner } from '@/components/ui/banner';
import { Card } from '@/components/ui/card';
import { ListRow } from '@/components/ui/list-row';
import { SkeletonText } from '@/components/ui/skeleton';
import { space } from '@/constants/futty-theme';
import {
  competitionBadge,
  formatLabel,
  groupBadgeOf,
  TOURNAMENTS_BADGE,
  type CompetitionEntry,
  type CompetitionGroup,
  type LeagueDirectory,
  type TournamentEntry,
} from '@/lib/match/league-directory';
import { leagueHref, tournamentHref } from '@/lib/match/league-routes';
import { useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { tournamentBadge, tournamentStatusLabel } from '@/lib/match/tournament-api';
import { useEfekTournament } from '@/lib/match/use-efek';
import { makeStyles, useTheme } from '@/lib/theme';

type Item =
  | { type: 'label'; key: string; label: string; collapsible?: boolean }
  | { type: 'group'; key: string; group: CompetitionGroup }
  | { type: 'entry'; key: string; entry: CompetitionEntry; place: 'pinned' | 'child' }
  | { type: 'tournaments'; key: string; label: string; subtitle: string }
  | { type: 'tournament'; key: string; entry: TournamentEntry; place: 'pinned' | 'child' }
  /** E1: the EFEK card and Teams signed up, at the top of the tab. */
  | { type: 'efek'; key: string }
  | { type: 'matchmaking'; key: string };

export type LeaguesTabProps = {
  /** null while loading. */
  directory: LeagueDirectory | null;
  error: string | null;
  pinError: string | null;
  refreshing: boolean;
  onRefresh: () => void;
  onRetry: () => void;
  onTogglePin: (entry: CompetitionEntry) => void;
  /** S10A: a tournament's Pin. */
  onToggleTournamentPin: (entry: TournamentEntry) => void;
};

/** The Tournaments group's key in `expanded`. */
const TOURNAMENTS = 'tournaments';

/** The LEAGUES tab (image 12, sofascore-06): the running EFEK tournament's
 *  card and Teams signed up first (E1 decision 11; Panos, 7 December: at the
 *  very top, above Pinned, so every player sees it without opening a group),
 *  then Pinned, then the Cyprus Open League and every city, each opening to
 *  its five formats, then the Tournaments (S10A). The EFEK tournament's plain
 *  row isn't listed there again. */
export function LeaguesTab({
  directory,
  error,
  pinError,
  refreshing,
  onRefresh,
  onRetry,
  onTogglePin,
  onToggleTournamentPin,
}: LeaguesTabProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [pinnedOpen, setPinnedOpen] = useState(true);
  const { t } = useTranslation();
  const efek = useEfekTournament(refreshing);
  const efekId = efek.state.status === 'ready' ? (efek.state.data?.id ?? null) : null;
  const efekFailed = efek.state.status === 'error';

  const items = useMemo<Item[]>(() => {
    if (!directory) return [];
    const out: Item[] = [];
    // E1 (Panos, 7 December): at the top while an EFEK tournament runs, and
    // when its read failed (to say so). Nothing while it loads, so the list
    // never jumps for the players of a season without EFEK.
    if (efekId !== null || efekFailed) out.push({ type: 'efek', key: 'efek' });
    const pinnedCount = directory.pinned.length + directory.pinnedTournaments.length;
    if (pinnedCount > 0) {
      out.push({ type: 'label', key: 'label-pinned', label: tCount('leagues.directory.pinned', pinnedCount), collapsible: true });
      if (pinnedOpen) {
        for (const entry of directory.pinned) out.push({ type: 'entry', key: `pinned-${entry.key}`, entry, place: 'pinned' });
        for (const entry of directory.pinnedTournaments) {
          out.push({ type: 'tournament', key: `pinned-${entry.key}`, entry, place: 'pinned' });
        }
      }
    }
    out.push({ type: 'label', key: 'label-all', label: t('leagues.directory.all') });
    for (const group of [directory.open, ...directory.cities]) {
      out.push({ type: 'group', key: `group-${group.scope}`, group });
      if (expanded.has(group.scope)) {
        for (const entry of group.entries) out.push({ type: 'entry', key: entry.key, entry, place: 'child' });
      }
    }
    if (directory.tournaments) {
      const { label, subtitle, entries } = directory.tournaments;
      out.push({ type: 'tournaments', key: 'group-tournaments', label, subtitle });
      if (expanded.has(TOURNAMENTS)) {
        for (const entry of entries) {
          if (entry.tournament.id === efekId) continue;
          out.push({ type: 'tournament', key: entry.key, entry, place: 'child' });
        }
      }
    }
    out.push({ type: 'matchmaking', key: 'matchmaking' });
    return out;
  }, [directory, expanded, pinnedOpen, efekId, efekFailed, t]);

  if (error) {
    return (
      <View style={styles.pad}>
        <Banner tone="danger" message={t('leagues.directory.loadFailed')} action={{ label: t('ui.tryAgain'), onPress: onRetry }} />
      </View>
    );
  }

  if (!directory) {
    return (
      <View style={styles.pad}>
        <Card testID="leagues-skeleton">
          <SkeletonText lines={6} />
        </Card>
      </View>
    );
  }

  const toggleGroup = (scope: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(scope)) next.delete(scope);
      else next.add(scope);
      return next;
    });

  const renderItem = ({ item }: { item: Item }) => {
    switch (item.type) {
      case 'label':
        return item.collapsible ? (
          <DirectoryLabel
            label={item.label}
            expanded={pinnedOpen}
            onPress={() => setPinnedOpen((v) => !v)}
            testID="leagues-pinned-toggle"
          />
        ) : (
          <DirectoryLabel label={item.label} />
        );
      case 'group':
        return (
          <CompetitionRow
            testID={`leagues-group-${item.group.scope}`}
            title={item.group.label}
            facts={factsOf(item.group.subtitle)}
            badge={groupBadgeOf(item.group.scope)}
            expanded={expanded.has(item.group.scope)}
            onPress={() => toggleGroup(item.group.scope)}
          />
        );
      case 'entry': {
        const { entry } = item;
        const format = formatLabel(entry.format);
        const title = item.place === 'pinned' ? entry.name : format;
        const facts = item.place === 'pinned' ? [format, entry.stageLabel] : [entry.name, entry.stageLabel];
        const id = `${item.place}-${entry.scope}-${entry.format}`;
        return (
          <CompetitionRow
            testID={`leagues-row-${id}`}
            title={title}
            facts={facts}
            badge={competitionBadge(entry.scope, entry.format)}
            pin={{ pinned: entry.pinned, name: entry.name, onPress: () => onTogglePin(entry), testID: `leagues-pin-${id}` }}
            onPress={() => router.push(leagueHref(entry))}
          />
        );
      }
      case 'tournaments':
        return (
          <CompetitionRow
            testID="leagues-group-tournaments"
            title={item.label}
            facts={factsOf(item.subtitle)}
            badge={TOURNAMENTS_BADGE}
            expanded={expanded.has(TOURNAMENTS)}
            onPress={() => toggleGroup(TOURNAMENTS)}
          />
        );
      case 'tournament': {
        const { entry } = item;
        const id = `${item.place}-tournament-${entry.tournament.id}`;
        return (
          <CompetitionRow
            testID={`leagues-row-${id}`}
            title={entry.name}
            facts={[t('leagues.directory.tournament'), tournamentStatusLabel(entry.tournament)]}
            badge={tournamentBadge(entry.name)}
            pin={{
              pinned: entry.pinned,
              name: entry.name,
              onPress: () => onToggleTournamentPin(entry),
              testID: `leagues-pin-${id}`,
            }}
            onPress={() => router.push(tournamentHref(entry.tournament))}
          />
        );
      }
      case 'efek': {
        const state = efek.state;
        if (state.status === 'loading' || (state.status === 'ready' && !state.data)) return null;
        return (
          <View style={[styles.pad, styles.efek]} testID="leagues-efek">
            {state.status === 'error' ? (
              <Banner
                tone="danger"
                message={t('efek.loadFailed')}
                action={{ label: t('ui.tryAgain'), onPress: efek.reload }}
              />
            ) : state.data ? (
              <>
                <EfekCard tournament={state.data} signUp={directory.efek?.id === state.data.id ? directory.efek.signUp : null} />
                <EfekTeams teams={state.data.teams} myTeamId={state.data.myTeamId} />
              </>
            ) : null}
          </View>
        );
      }
      case 'matchmaking':
        return (
          <View style={styles.pad}>
            <ListRow
              variant="pill"
              testID="leagues-matchmaking"
              title={t('nav.titles.matchmaking')}
              leading={{ icon: 'calendar' }}
              chevron
              onPress={() => router.push('/matchmaking')}
            />
          </View>
        );
    }
  };

  return (
    <FlatList
      testID="leagues-list"
      data={items}
      keyExtractor={(item) => item.key}
      renderItem={renderItem}
      ListHeaderComponent={
        pinError ? (
          <View style={styles.pad}>
            <Banner tone="danger" message={pinError} />
          </View>
        ) : null
      }
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.inkMuted} />}
      contentContainerStyle={styles.content}
    />
  );
}

const useStyles = makeStyles(() => ({
  pad: { padding: space.lg },
  efek: { gap: space.md },
  // Room under the last row for the floating tab bar.
  content: { paddingTop: space.sm, paddingBottom: space.xxl * 3 },
}));
