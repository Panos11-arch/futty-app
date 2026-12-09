// Stats (free; SofaScore 18-20): Players | Teams | Performances. Each card
// shows a category's top 3 with "See all" (the whole list in a sheet) and a
// dismissable one-line info. No position chips: positions are not recorded.
// Players blocked either way are left out by the server.
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, View } from 'react-native';

import { AdBanner } from '@/components/ads/ad-banner';
import { InfoLine } from '@/components/competition/info-line';
import { PillTabs, type PillTab } from '@/components/competition/pill-tabs';
import { openTeam } from '@/components/competition/team-link';
import { useOpenPlayer } from '@/components/friends/profile-sheet';
import { RatingBadge } from '@/components/match/rating-badge';
import { Avatar } from '@/components/ui/avatar';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { Sheet } from '@/components/ui/sheet';
import { SkeletonBlock, SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { competitionPlayerLook, type StatRow, type StatsTab as Tab } from '@/lib/match/competition-api';
import { useCompetitionStats } from '@/lib/match/use-competition';
import { makeStyles } from '@/lib/theme';
import { t, useTranslation } from '@/lib/i18n';

type StatCard = { readonly title: string; readonly info: string };

/** The categories each tab shows; a card's words are read when shown
 *  (leagues.stats.cards.<tab>.<category>, N4b-5b). */
export const STAT_CATEGORIES: Record<Tab, string[]> = {
  players: ['rating', 'goals', 'assists', 'motm', 'clean_sheets'],
  teams: ['rating', 'goals_scored', 'goals_conceded', 'clean_sheets'],
  performances: ['rating', 'goals', 'assists'],
};

const cardKey = (tab: Tab, category: string, part: 'title' | 'info') => [tab, category, part].join('.');

const statCard = (tab: Tab, category: string): StatCard => ({
  get title() {
    return t(`leagues.stats.cards.${cardKey(tab, category, 'title')}`);
  },
  get info() {
    return t(`leagues.stats.cards.${cardKey(tab, category, 'info')}`);
  },
});

export const STAT_CARDS: Record<Tab, Record<string, StatCard>> = {
  players: Object.fromEntries(STAT_CATEGORIES.players.map((c) => [c, statCard('players', c)])),
  teams: Object.fromEntries(STAT_CATEGORIES.teams.map((c) => [c, statCard('teams', c)])),
  performances: Object.fromEntries(STAT_CATEGORIES.performances.map((c) => [c, statCard('performances', c)])),
};

// Panos's phone check (4 December): normal case, and the league page's own
// tab pills, each as wide as its words, so "Performances" never breaks
// mid-word at 200%; the row scrolls sideways instead.
const tabsOf = (tr: (key: string) => string): PillTab<Tab>[] => [
  { value: 'players', label: tr('leagues.stats.tabs.players'), testID: 'competition-stats-players' },
  { value: 'teams', label: tr('leagues.stats.tabs.teams'), testID: 'competition-stats-teams' },
  { value: 'performances', label: tr('leagues.stats.tabs.performances'), testID: 'competition-stats-performances' },
];

function StatValue({ category, value }: { category: string; value: number }) {
  if (category === 'rating') return <RatingBadge rating={value} />;
  return (
    <Text variant="headline" tabular>
      {String(value)}
    </Text>
  );
}

/** A row's avatar; the score line under a performance lines up past it. */
const AVATAR = 40;

function StatLine({
  tab,
  category,
  row,
  via = (go) => go(),
}: {
  tab: Tab;
  category: string;
  row: StatRow;
  /** S22: inside the See-all sheet, leave only once the sheet has gone. */
  via?: (go: () => void) => void;
}) {
  const styles = useStyles();
  const openPlayer = useOpenPlayer();
  const isTeam = tab === 'teams';
  const name = isTeam ? row.teamName ?? '' : row.name ?? '';
  const open = () =>
    via(isTeam ? () => row.teamId && openTeam(row.teamId) : () => openPlayer(row.profileId));
  const performance = tab === 'performances';
  const score = ` ${row.homeScore ?? ''}-${row.awayScore ?? ''} `;
  const sub = performance
    ? `${row.homeTeamName}${score}${row.awayTeamName}`
    : tab === 'players'
      ? row.teamName ?? null
      : null;
  const id = `competition-stat-${category}-${isTeam ? row.teamId : row.profileId}`;
  return (
    <View style={styles.line} testID={id}>
      <View style={styles.flex}>
        <Pressable accessibilityRole="link" accessibilityLabel={t('leagues.open', { name })} onPress={open} style={styles.who}>
          <Avatar name={name} kit={isTeam ? null : competitionPlayerLook(row)} size={AVATAR} />
          <View style={styles.flex}>
            <Text variant="body">{name}</Text>
            {sub && !performance ? (
              <Text variant="caption" tone="inkMuted">
                {sub}
              </Text>
            ) : null}
          </View>
        </Pressable>
        {/* S22 (b): "Home x-y Away" sits outside the player's link, so each
            team is its own link (PR 299 sends their ids); no id, plain text. */}
        {performance ? (
          <View style={styles.score}>
            <ScoreTeam teamId={row.homeTeamId} name={row.homeTeamName ?? ''} via={via} testID={`${id}-home`} />
            <Text variant="caption" tone="inkMuted" tabular>
              {score}
            </Text>
            <ScoreTeam teamId={row.awayTeamId} name={row.awayTeamName ?? ''} via={via} testID={`${id}-away`} />
          </View>
        ) : null}
      </View>
      {tab === 'performances' && row.matchId ? (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={t('leagues.stats.openMatch', { detail: sub })}
          onPress={() => via(() => router.push({ pathname: '/match/[id]', params: { id: row.matchId! } }))}
          style={styles.value}>
          <StatValue category={category} value={row.value} />
        </Pressable>
      ) : (
        <View style={styles.value}>
          <StatValue category={category} value={row.value} />
        </View>
      )}
    </View>
  );
}

/** One side of a performance's score line: its team page, through `via`. */
function ScoreTeam({
  teamId,
  name,
  via,
  testID,
}: {
  teamId: string | null | undefined;
  name: string;
  via: (go: () => void) => void;
  testID: string;
}) {
  const styles = useStyles();
  const label = (
    <Text variant="caption" tone="inkMuted">
      {name}
    </Text>
  );
  if (!teamId) return label;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="link"
      accessibilityLabel={t('leagues.open', { name })}
      onPress={() => via(() => openTeam(teamId))}
      style={styles.scoreTeam}>
      {label}
    </Pressable>
  );
}

function SeeAllSheet({ seasonId, tab, category, onClose }: { seasonId: string; tab: Tab; category: string; onClose: () => void }) {
  const styles = useStyles();
  const all = useCompetitionStats(seasonId, tab, category, 100);
  const rows = all.status === 'ready' ? all.categories.find((c) => c.category === category)?.rows ?? [] : [];
  // S22 (note 5): a row closes this sheet and acts once it has left the screen.
  const [visible, setVisible] = useState(true);
  const pending = useRef<(() => void) | null>(null);
  const via = (go: () => void) => {
    pending.current = go;
    setVisible(false);
  };
  const dismissed = () => {
    const go = pending.current;
    pending.current = null;
    onClose();
    go?.();
  };
  return (
    <Sheet
      visible={visible}
      onClose={() => setVisible(false)}
      onDismissed={dismissed}
      title={STAT_CARDS[tab][category]?.title ?? ''}>
      {all.status === 'loading' ? <SkeletonText lines={4} /> : null}
      {all.status === 'error' ? (
        <Banner tone="danger" message={t('leagues.stats.listFailed')} action={{ label: t('leagues.tryAgain'), onPress: all.reload }} />
      ) : null}
      <ScrollView style={styles.sheetList} testID="competition-stats-all">
        {rows.map((r, i) => (
          <StatLine key={`${r.profileId ?? r.teamId}-${r.matchId ?? i}`} tab={tab} category={category} row={r} via={via} />
        ))}
      </ScrollView>
    </Sheet>
  );
}

export function StatsTab({ seasonId, onSeeMatches }: { seasonId: string; onSeeMatches: () => void }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>('players');
  const [seeAll, setSeeAll] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const stats = useCompetitionStats(seasonId, tab);
  const cards = stats.status === 'ready' ? stats.categories.filter((c) => c.rows.length > 0 && STAT_CARDS[tab][c.category]) : [];

  const refresh = async () => {
    setRefreshing(true);
    await stats.reload();
    setRefreshing(false);
  };

  // PillTabs pads its own row; this list is padded too, so the row reaches
  // the screen edges and its track lines up with the cards.
  const header = (
    <View style={styles.tabs}>
      <PillTabs tabs={tabsOf(t)} value={tab} onChange={setTab} accessibilityLabel={t('leagues.stats.label')} />
    </View>
  );

  return (
    <View style={styles.screen}>
      {stats.status === 'loading' ? (
        <View testID="competition-stats-skeleton" style={styles.content}>
          {header}
          <SkeletonBlock width="100%" height={200} />
          <SkeletonBlock width="100%" height={200} />
        </View>
      ) : stats.status === 'error' ? (
        <View style={styles.content}>
          {header}
          <Banner tone="danger" message={t('leagues.stats.loadFailed')} action={{ label: t('leagues.tryAgain'), onPress: stats.reload }} />
        </View>
      ) : (
        <FlatList
          testID="competition-stats"
          data={cards}
          keyExtractor={(c) => c.category}
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
          ListHeaderComponent={header}
          ListEmptyComponent={
            <EmptyState icon="trophy.fill" message={t('leagues.stats.empty')} action={{ label: t('leagues.standings.seeMatches'), onPress: onSeeMatches }} />
          }
          // G4a: the banner ad under the cards (none on Premium Plus).
          ListFooterComponent={cards.length > 0 ? <AdBanner testID="competition-stats-ad" /> : null}
          renderItem={({ item }) => {
            const look = STAT_CARDS[tab][item.category];
            return (
              <Card testID={`competition-stats-card-${item.category}`}>
                <View style={styles.cardHead}>
                  <Text variant="headline" style={styles.flex}>
                    {look.title}
                  </Text>
                  <Button
                    label={t('leagues.stats.seeAll')}
                    variant="secondary"
                    size="sm"
                    onPress={() => setSeeAll(item.category)}
                    testID={`competition-stats-see-all-${item.category}`}
                  />
                </View>
                {item.rows.slice(0, 3).map((r, i) => (
                  <StatLine key={`${r.profileId ?? r.teamId}-${r.matchId ?? i}`} tab={tab} category={item.category} row={r} />
                ))}
                <InfoLine key={`${tab}-${item.category}`} text={look.info} testID={`competition-stats-info-${item.category}`} />
              </Card>
            );
          }}
        />
      )}
      {seeAll ? <SeeAllSheet seasonId={seasonId} tab={tab} category={seeAll} onClose={() => setSeeAll(null)} /> : null}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  screen: { flex: 1 },
  content: { gap: space.lg, padding: space.lg, paddingBottom: space.xxl * 3 },
  flex: { flex: 1 },
  tabs: { marginHorizontal: -space.lg },
  cardHead: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: MIN_TOUCH },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: MIN_TOUCH },
  value: { minHeight: MIN_TOUCH, justifyContent: 'center' },
  // Under the name, lined up with it (avatar 40 + gap).
  score: { flexDirection: 'row', alignItems: 'center', paddingLeft: AVATAR + space.md, flexWrap: 'wrap' },
  scoreTeam: { minHeight: MIN_TOUCH, justifyContent: 'center', flexShrink: 1 },
  sheetList: { maxHeight: space.xxl * 12 },
}));
