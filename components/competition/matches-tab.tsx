// Matches (SofaScore 11, 13, 14): chips By date | By round | By team, rows
// grouped under a day or "Matchday n" ("Not scheduled" last). A row: date
// and status (FT, FF, Cancelled or the kickoff time), both teams, the score, and,
// on my own team's fixture, a message button to the other captain. That
// button shows only when the chat would open (no block either way, no
// adult-minor pair: league_captain_contacts.can_message). No bells (decided
// by Panos, 26 November), no By group or penalties (S10A). Futty Redesign 2
// (R4b): each match is a card (match-card.tsx) with the date and status as
// grey pills, both team circles and the score or time in a night pill.
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { RefreshControl, SectionList, View } from 'react-native';

import { AdBanner } from '@/components/ads/ad-banner';
import { DropdownButton } from '@/components/competition/dropdown-button';
import { MatchCard } from '@/components/competition/match-card';
import { OptionSheet } from '@/components/competition/option-sheet';
import { TeamLink } from '@/components/competition/team-link';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { EmptyState } from '@/components/ui/empty-state';
import { IconButton } from '@/components/ui/icon-button';
import { SkeletonBlock } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import {
  canMessageFrom,
  groupMatchesByDate,
  groupMatchesByRound,
  matchDateLabel,
  matchStatusLabel,
  roundLabel,
  roundsOf,
  type CompetitionMatch,
} from '@/lib/match/competition-api';
import { formatScore, scoreSpeech } from '@/lib/match/score-format';
import { useCaptainContacts, useCompetitionMatches } from '@/lib/match/use-competition';
import { chatHref, describeMessageError, openCaptainConversation, type CaptainContact } from '@/lib/messages';
import { makeStyles } from '@/lib/theme';

type Mode = 'date' | 'round' | 'team';

const MODES: { value: Mode; key: string }[] = [
  { value: 'date', key: 'leagues.matches.byDate' },
  { value: 'round', key: 'leagues.matches.byRound' },
  { value: 'team', key: 'leagues.matches.byTeam' },
];

export type SeasonTeam = { id: string; name: string };

function MatchRow({
  match,
  chat,
  onMessage,
}: {
  match: CompetitionMatch;
  chat: { myTeamId: string; otherTeamId: string } | null;
  onMessage: (chat: { myTeamId: string; otherTeamId: string }) => void;
}) {
  const { t } = useTranslation();
  const homeWon = match.home_score != null && match.away_score != null && match.home_score > match.away_score;
  const awayWon = match.home_score != null && match.away_score != null && match.away_score > match.home_score;
  const open = match.match_id ? () => router.push({ pathname: '/match/[id]', params: { id: match.match_id! } }) : undefined;
  const status = matchStatusLabel(match);
  const scored = match.home_score != null && match.away_score != null;
  const label = [
    matchDateLabel(match),
    status,
    scored
      ? scoreSpeech(match.home_team_name, match.home_score!, match.away_score!, match.away_team_name)
      : `${match.home_team_name}, ${match.away_team_name}`,
  ]
    .filter((s) => s.trim())
    .join(', ');
  return (
    <MatchCard
      testID={`competition-match-${match.fixture_id}`}
      accessibilityLabel={label}
      onPress={open}
      // The kick-off time sits in the pill until there is a score; then FT, FF or Cancelled is a fact.
      facts={[matchDateLabel(match), scored ? status : '']}
      score={scored ? formatScore(match.home_score, match.away_score) : status}
      home={<TeamLink stacked teamId={match.home_team_id} name={match.home_team_name} bold={homeWon} tone={awayWon ? 'inkMuted' : 'ink'} />}
      away={<TeamLink stacked teamId={match.away_team_id} name={match.away_team_name} bold={awayWon} tone={homeWon ? 'inkMuted' : 'ink'} />}
      action={
        chat ? (
          <IconButton
            icon="bubble.left.fill"
            variant="surface"
            accessibilityLabel={t('leagues.matches.messageCaptain', {
              team: chat.otherTeamId === match.home_team_id ? match.home_team_name : match.away_team_name,
            })}
            onPress={() => onMessage(chat)}
            testID={`league-message-captain-${match.fixture_id}`}
          />
        ) : undefined
      }
    />
  );
}

export function MatchesTab({
  seasonId,
  tableIds,
  teams,
}: {
  seasonId: string;
  /** The season's tables: the captain contacts are per table. */
  tableIds: string[];
  /** The season's teams, for By team. */
  teams: SeasonTeam[];
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [mode, setMode] = useState<Mode>('date');
  const [round, setRound] = useState<number | null | undefined>(undefined);
  const [teamId, setTeamId] = useState<string | null>(null);
  const [picker, setPicker] = useState<'round' | 'team' | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const matches = useCompetitionMatches(seasonId, mode === 'team' ? teamId : null);
  const contacts: CaptainContact[] = useCaptainContacts(tableIds);

  const sections = useMemo(() => {
    const rows = matches.status === 'ready' ? matches.matches : [];
    if (mode === 'round') return groupMatchesByRound(rows, round);
    if (mode === 'team' && !teamId) return [];
    return groupMatchesByDate(rows);
  }, [mode, matches, round, teamId]);
  const rounds = useMemo(() => roundsOf(matches.status === 'ready' ? matches.matches : []), [matches]);

  const pickMode = (m: Mode) => {
    setMode(m);
    if (m === 'round') setPicker('round');
    if (m === 'team') setPicker('team');
  };

  const refresh = async () => {
    setRefreshing(true);
    await matches.reload();
    setRefreshing(false);
  };

  const message = async ({ myTeamId, otherTeamId }: { myTeamId: string; otherTeamId: string }) => {
    setChatError(null);
    const { conversationId, error } = await openCaptainConversation(myTeamId, otherTeamId);
    if (error || !conversationId) {
      setChatError(describeMessageError(error));
      return;
    }
    router.push(chatHref(conversationId));
  };

  const teamName = teams.find((team) => team.id === teamId)?.name;

  const header = (
    <View style={styles.header}>
      <View style={styles.chips}>
        {MODES.map((m) => (
          <Chip key={m.value} label={t(m.key)} selected={mode === m.value} onPress={() => pickMode(m.value)} testID={`competition-matches-${m.value}`} />
        ))}
      </View>
      {mode === 'round' ? (
        <DropdownButton
          bordered
          label={round === undefined ? t('leagues.matches.selectRound') : roundLabel(round)}
          accessibilityLabel={t('leagues.matches.selectRound')}
          onPress={() => setPicker('round')}
          testID="competition-matches-round-picker"
        />
      ) : null}
      {mode === 'team' ? (
        <DropdownButton
          bordered
          label={teamName ?? t('leagues.matches.selectTeam')}
          accessibilityLabel={t('leagues.matches.selectTeam')}
          onPress={() => setPicker('team')}
          testID="competition-matches-team-picker"
        />
      ) : null}
      {chatError ? (
        <Text variant="callout" tone="danger" accessibilityLiveRegion="polite" testID="competition-matches-chat-error">
          {chatError}
        </Text>
      ) : null}
    </View>
  );

  const firstChatFixture = useMemo(() => {
    for (const s of sections) for (const m of s.data) if (canMessageFrom(m, contacts)) return m.fixture_id;
    return null;
  }, [sections, contacts]);

  return (
    <View style={styles.screen}>
      {matches.status === 'loading' ? (
        <View testID="competition-matches-skeleton" style={styles.content}>
          {header}
          {[0, 1, 2].map((i) => (
            <SkeletonBlock key={i} width="100%" height={SKELETON_CARD} />
          ))}
        </View>
      ) : matches.status === 'error' ? (
        <View style={styles.content}>
          {header}
          <Banner tone="danger" message={t('leagues.matches.loadFailed')} action={{ label: t('leagues.tryAgain'), onPress: matches.reload }} />
        </View>
      ) : (
        <SectionList
          testID="competition-matches"
          sections={sections}
          keyExtractor={(m) => m.fixture_id}
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
          stickySectionHeadersEnabled={false}
          ListHeaderComponent={header}
          ListEmptyComponent={
            mode === 'team' && !teamId ? null : (
              <EmptyState
                icon="soccerball"
                message={t('leagues.matches.empty')}
                action={{ label: t('leagues.matches.myFixtures'), onPress: () => router.push('/upcoming-fixtures') }}
              />
            )
          }
          renderSectionHeader={({ section }) => (
            <Text variant="headline" style={styles.sectionTitle} accessibilityRole="header">
              {section.title}
            </Text>
          )}
          renderItem={({ item }) => {
            const chat = canMessageFrom(item, contacts);
            return (
              <View style={styles.item} testID={chat && item.fixture_id === firstChatFixture ? 'league-message-captain' : undefined}>
                <MatchRow match={item} chat={chat} onMessage={message} />
              </View>
            );
          }}
          ListFooterComponent={
            <View style={styles.footer}>
              <Button label={t('leagues.matches.myFixtures')} variant="plain" onPress={() => router.push('/upcoming-fixtures')} testID="league-page-fixtures" />
              {/* G4a: the banner ad under the matches (none on Premium Plus). */}
              {sections.length > 0 ? <AdBanner testID="competition-matches-ad" /> : null}
            </View>
          }
        />
      )}
      <OptionSheet
        visible={picker === 'round'}
        onClose={() => setPicker(null)}
        title={t('leagues.matches.round')}
        options={rounds.map((r) => ({ key: String(r), label: roundLabel(r) }))}
        selectedKey={round === undefined ? null : String(round)}
        onSelect={(key) => setRound(key === 'null' ? null : Number(key))}
        testID="competition-rounds"
      />
      <OptionSheet
        visible={picker === 'team'}
        onClose={() => setPicker(null)}
        title={t('leagues.matches.team')}
        options={teams.map((team) => ({ key: team.id, label: team.name }))}
        selectedKey={teamId}
        onSelect={setTeamId}
        search
        testID="competition-teams"
      />
    </View>
  );
}

const SKELETON_CARD = space.xxl * 3;

const useStyles = makeStyles(() => ({
  screen: { flex: 1 },
  content: { padding: space.lg, paddingBottom: space.xxl * 3, gap: 0 },
  header: { gap: space.md, paddingBottom: space.md },
  footer: { gap: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  sectionTitle: { paddingTop: space.md, paddingBottom: space.sm },
  item: { marginBottom: space.sm },
}));
