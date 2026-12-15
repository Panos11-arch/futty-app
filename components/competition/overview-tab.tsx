// Overview (image 13; SofaScore 07-10), top to bottom: the season card (with
// the join flow while sign-up is open), Player of the season, Power
// rankings top 4, the banner ad (G4a, none on Premium Plus), Team of the
// season, the featured match and Titles. No Discussion (S7b), no Media.
// Empty sections are hidden;
// Player of the season shows image 13's placeholder until someone has 3
// matches. Futty Redesign 2 (R4b): statuses and facts are pills, ranks sit in
// circles, the featured match uses the night score pill, links are small
// pills, and no name is cut.
// Panos, 6 December: Register new team's Add a player boxes (in the season
// card) scroll up with their names above the keyboard, and while names are
// shown a drag scrolls them and keeps the keyboard, as on the Team tab since
// PR 377 (components/booking/suggestion-scroll.ts).
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';

import { AdBanner } from '@/components/ads/ad-banner';
import { suggestionScrollProps, useSuggestionScroll } from '@/components/booking/suggestion-scroll';
import { DropdownButton } from '@/components/competition/dropdown-button';
import { ScorePill } from '@/components/competition/score-pill';
import { InfoLine } from '@/components/competition/info-line';
import { OptionSheet } from '@/components/competition/option-sheet';
import { TeamLink } from '@/components/competition/team-link';
import { useOpenPlayer } from '@/components/friends/profile-sheet';
import { CompetitionJoin, type JoinBoxes } from '@/components/match/league-sections';
import { RatingBadge } from '@/components/match/rating-badge';
import { TotwPitch } from '@/components/match/totw-pitch';
import { Avatar } from '@/components/ui/avatar';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { SkeletonBlock, SkeletonText } from '@/components/ui/skeleton';
import { StatusPill, type StatusTone } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { cyprusDateKey } from '@/lib/days';
import { t, useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import type { League } from '@/lib/leagues';
import {
  competitionPlayerLook,
  matchDateLabel,
  matchStatusLabel,
  progressDateLabel,
  roundLabel,
  seasonName,
  seasonProgress,
  toTotwPlayers,
  type Competition,
  type FeaturedMatch,
} from '@/lib/match/competition-api';
import { formatPoints, rankMove } from '@/lib/match/power-ranking-api';
import { useCompetitionAwards, useCompetitionPowerRanking } from '@/lib/match/use-competition';
import { makeStyles } from '@/lib/theme';
import { useTextScale } from '@/lib/use-text-scale';
import { keyboardScrollProps, useKeyboardInset } from '@/lib/keyboard';

/** Player of the season needs this many matches (match-record.md 1n item 5,
 *  app_rules.competition_player_min_matches; the server applies it). */
export const PLAYER_MIN_MATCHES = 3;

// On white, a change is a light status pill, never green text (spec 15 0.2).
const MOVE_TONE: Record<'up' | 'down' | 'none', StatusTone> = { up: 'positive', down: 'danger', none: 'neutral' };

/** "Upcoming", "In progress" or "Finished", from the server's dates. */
export function seasonStatus(season: Competition['season'], today: string): string {
  if (season.finished) return t('leagues.status.finished');
  if (season.startDate && today < season.startDate) return t('leagues.status.upcoming');
  if (season.startDate) return t('leagues.status.inProgress');
  return t('leagues.status.signUpOpen');
}

function SeasonCard({
  competition,
  hub,
  leagues,
  onChanged,
  boxes,
  refreshRound,
}: {
  competition: Competition;
  hub: League | null;
  leagues: League[];
  onChanged: () => void;
  boxes: JoinBoxes;
  refreshRound: number;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const today = cyprusDateKey(new Date());
  const { season } = competition;
  const progress = seasonProgress(season.startDate, season.endDate, today);
  return (
    <View onLayout={boxes.place('season-card')} testID="competition-season-wrap">
      <Card testID="competition-season-card">
        <View style={styles.cardHead}>
          <Text variant="title" style={styles.flex}>
            {seasonName(season)}
          </Text>
          <StatusPill label={seasonStatus(season, today)} size="sm" testID="competition-season-status" />
        </View>
        {progress != null ? (
          <View
            testID="competition-progress"
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={t('leagues.overview.seasonProgress')}
            accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${Math.max(progress, 0.04) * 100}%` }]} />
            </View>
            <View style={styles.dates}>
              <Text variant="caption" tone="inkMuted">
                {progressDateLabel(season.startDate!)}
              </Text>
              <Text variant="caption" tone="inkMuted">
                {progressDateLabel(season.endDate!)}
              </Text>
            </View>
          </View>
        ) : null}
        {hub ? <CompetitionJoin hub={hub} leagues={leagues} onChanged={onChanged} boxes={boxes} refreshRound={refreshRound} /> : null}
      </Card>
    </View>
  );
}

/** What the awards are named after: a league's season, or a tournament (S10A). */
export type AwardsNoun = 'season' | 'tournament';

export function PlayerOfTheSeason({
  awards,
  onSeeMore,
  noun = 'season',
}: {
  awards: ReturnType<typeof useCompetitionAwards>;
  onSeeMore: () => void;
  noun?: AwardsNoun;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const openPlayer = useOpenPlayer();
  if (awards.status === 'loading') return <SkeletonBlock width="100%" height={120} />;
  if (awards.status === 'error') return null;
  const player = awards.awards?.player ?? null;
  return (
    <Card testID="competition-player-of-season">
      <Text variant="title">{t(`leagues.overview.playerOf.${noun}`)}</Text>
      {player ? (
        <>
          <View style={styles.playerRow}>
            <Pressable
              testID={`competition-player-${player.profileId}`}
              accessibilityRole="link"
              accessibilityLabel={t('leagues.open', { name: player.name })}
              onPress={() => openPlayer(player.profileId)}
              style={styles.playerMain}>
              <Avatar name={player.name} kit={competitionPlayerLook(player)} size={56} />
              <Text variant="headline" style={styles.flex}>
                {player.name}
              </Text>
            </Pressable>
            <RatingBadge rating={player.rating} size="regular" />
          </View>
          {player.teamId && player.teamName ? <TeamLink teamId={player.teamId} name={player.teamName} /> : null}
          <View style={styles.end}>
            <Button label={t('leagues.overview.seeMore')} variant="secondary" size="sm" onPress={onSeeMore} testID="competition-player-see-more" />
          </View>
        </>
      ) : (
        <View style={styles.playerRow}>
          <Avatar name="" size={56} />
          <View style={styles.flex}>
            <Text variant="headline">{tCount('leagues.overview.shownAfter', PLAYER_MIN_MATCHES)}</Text>
            <Text variant="callout" tone="inkMuted">
              {t('leagues.overview.highestRating')}
            </Text>
          </View>
        </View>
      )}
    </Card>
  );
}

export function PowerTop({ seasonId, onGo }: { seasonId: string; onGo: () => void }) {
  const styles = useStyles();
  const { large } = useTextScale();
  const { t } = useTranslation();
  const power = useCompetitionPowerRanking(seasonId);
  if (power.status === 'loading') return <SkeletonBlock width="100%" height={200} />;
  if (power.status === 'error' || power.rows.length === 0) return null;
  return (
    <Card testID="competition-power-top">
      <Text variant="title">{t('leagues.overview.powerRankings')}</Text>
      {/* Bug hunt 15 Dec, bug 8: laid out as the full tab's rows
          (power-ranking-list): space between rows, the move pill in a line
          under the team inside its row, and at large text the rating joins
          that line. */}
      <View style={styles.powerRows} testID="competition-power-rows">
        {power.rows.slice(0, 4).map((r) => {
          const move = rankMove(r.position_change);
          const points = (
            <View style={styles.points} testID={`competition-power-points-${r.team_id}`}>
              <Text variant="headline" tabular>
                {formatPoints(r.points)}
              </Text>
            </View>
          );
          return (
            <View key={r.team_id} style={styles.powerRow} testID={`competition-power-top-${r.team_id}`}>
              <View style={styles.rank}>
                <Text variant="callout" tabular>
                  {String(r.position)}
                </Text>
              </View>
              <View style={styles.powerMain} testID={`competition-power-main-${r.team_id}`}>
                <TeamLink teamId={r.team_id} name={r.team_name} />
                <View style={styles.powerBelow} testID={`competition-power-below-${r.team_id}`}>
                  <View accessible accessibilityLabel={move.spoken}>
                    <StatusPill label={move.label} tone={MOVE_TONE[move.direction]} size="sm" testID={`competition-power-move-${r.team_id}`} />
                  </View>
                  {large ? <View style={styles.pushRight}>{points}</View> : null}
                </View>
              </View>
              {large ? null : points}
            </View>
          );
        })}
      </View>
      <View style={styles.end}>
        <Button label={t('leagues.overview.goToPower')} variant="secondary" size="sm" onPress={onGo} testID="competition-power-go" />
      </View>
    </Card>
  );
}

export function TeamOfTheSeason({
  awards,
  matchday,
  onMatchday,
  noun = 'season',
}: {
  awards: ReturnType<typeof useCompetitionAwards>;
  matchday: number | null;
  onMatchday: (m: number | null) => void;
  noun?: AwardsNoun;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [picking, setPicking] = useState(false);
  if (awards.status !== 'ready' || !awards.awards) return null;
  const { team, matchdays } = awards.awards;
  if (matchday == null && (!team || team.players.length === 0)) return null;
  const whole = t(`leagues.overview.whole.${noun}`);
  const label = matchday == null ? whole : roundLabel(matchday);
  const options = [{ key: 'season', label: whole }, ...matchdays.map((m) => ({ key: String(m), label: roundLabel(m) }))];
  const pitch = team && team.players.length > 0 ? toTotwPlayers(team) : null;
  return (
    <Card testID="competition-team-of-season">
      <View style={styles.cardHead}>
        <Text variant="title" style={styles.flex}>
          {t(`leagues.overview.teamOf.${noun}`)}
        </Text>
        <DropdownButton
          bordered
          label={label}
          accessibilityLabel={t('leagues.overview.changePeriod', { label })}
          onPress={() => setPicking(true)}
          testID="competition-team-matchday"
        />
      </View>
      {pitch ? (
        <>
          <InfoLine text={t('leagues.overview.bestRated')} testID="competition-team-info" />
          <TotwPitch players={pitch.players} shape={pitch.shape} testID="competition-team-pitch" />
        </>
      ) : (
        <Text variant="body" tone="inkMuted" style={styles.center} testID="competition-team-empty">
          {t('leagues.overview.noTeam')}
        </Text>
      )}
      <OptionSheet
        visible={picking}
        onClose={() => setPicking(false)}
        title={t('leagues.overview.period')}
        options={options}
        selectedKey={matchday == null ? 'season' : String(matchday)}
        onSelect={(key) => onMatchday(key === 'season' ? null : Number(key))}
        testID="competition-team-matchdays"
      />
    </Card>
  );
}

function Featured({ featured }: { featured: FeaturedMatch }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const result = featured.kind === 'result';
  const middle = result
    ? `${featured.home.score ?? 0} - ${featured.away.score ?? 0}`
    : matchStatusLabel({ status: 'agreed', forfeit_result: null, kickoff_at: featured.kickoffAt });
  const day = result ? null : matchDateLabel({ kickoff_at: featured.kickoffAt });
  const open = featured.matchId ? () => router.push({ pathname: '/match/[id]', params: { id: featured.matchId! } }) : undefined;
  return (
    <Card
      testID="competition-featured"
      onPress={open}
      accessibilityLabel={open ? t('leagues.overview.openMatch', { home: featured.home.name, away: featured.away.name }) : undefined}>
      {/* «Επιλογή» on screen; VoiceOver hears «Προτεινόμενος αγώνας» (Anghelo, 9 December). */}
      <Text variant="title" style={styles.center} accessibilityLabel={t('leagues.overview.featuredSpoken')} testID="competition-featured-title">
        {t('leagues.overview.featured')}
      </Text>
      <View style={styles.featuredRow}>
        <View style={styles.featuredSide}>
          <TeamLink stacked teamId={featured.home.teamId} name={featured.home.name} size={FEATURED_CIRCLE} />
        </View>
        <View style={styles.featuredMiddle}>
          <ScorePill text={middle} testID="competition-featured-score" />
          {day ? <StatusPill label={day} size="sm" testID="competition-featured-day" /> : null}
        </View>
        <View style={styles.featuredSide}>
          <TeamLink stacked teamId={featured.away.teamId} name={featured.away.name} size={FEATURED_CIRCLE} />
        </View>
      </View>
    </Card>
  );
}

function Titles({ titles }: { titles: Competition['titles'] }) {
  const styles = useStyles();
  const { t } = useTranslation();
  if (titles.length === 0) return null;
  return (
    <Card testID="competition-titles">
      <Text variant="title">{t('leagues.overview.titles')}</Text>
      {titles.map((title) => (
        <View key={title.seasonId} style={styles.titleRow} testID={`competition-title-${title.seasonId}`}>
          <View style={styles.flex}>
            <TeamLink teamId={title.teamId} name={title.teamName} />
            <View style={styles.pills}>
              <StatusPill
                label={title.year != null ? String(title.year) : seasonName(title)}
                size="sm"
                testID={`competition-title-year-${title.seasonId}`}
              />
              {title.holder ? (
                <StatusPill
                  label={t('leagues.overview.titleHolder')}
                  tone="positive"
                  size="sm"
                  testID={`competition-title-holder-${title.seasonId}`}
                />
              ) : null}
            </View>
          </View>
        </View>
      ))}
    </Card>
  );
}

export function OverviewTab({
  competition,
  hub,
  leagues,
  onChanged,
  onRefresh,
  onGoTab,
}: {
  competition: Competition;
  /** The league row (for the join flow); null while loading. */
  hub: League | null;
  leagues: League[];
  onChanged: () => void;
  onRefresh: () => Promise<void>;
  onGoTab: (tab: 'stats' | 'power') => void;
}) {
  const keyboardInset = useKeyboardInset();
  const styles = useStyles();
  const { t } = useTranslation();
  const seasonId = competition.season.id;
  const [matchday, setMatchday] = useState<number | null>(null);
  const awards = useCompetitionAwards(seasonId, matchday);
  const [refreshing, setRefreshing] = useState(false);
  // Premium to play: the join flow checks its squad again on each refresh.
  const [refreshRound, setRefreshRound] = useState(0);

  const refresh = async () => {
    setRefreshing(true);
    setRefreshRound((n) => n + 1);
    await Promise.all([onRefresh(), awards.reload()]);
    setRefreshing(false);
  };

  const scroll = useSuggestionScroll();
  const [openLists, setOpenLists] = useState<Record<string, boolean>>({});
  const setListOpen = useCallback(
    (key: string, open: boolean) => setOpenLists((was) => (was[key] === open ? was : { ...was, [key]: open })),
    [],
  );
  const listOpen = Object.values(openLists).some(Boolean);
  const boxes: JoinBoxes = {
    place: scroll.place,
    showBox: (...keys) => scroll.showBox('season-card', ...keys),
    leaveBox: scroll.leaveBox,
    setListOpen,
  };

  return (
    <ScrollView
      testID="competition-overview"
      ref={scroll.scrollRef}
      contentContainerStyle={styles.content}
      style={{ marginBottom: keyboardInset }}
      {...suggestionScrollProps(listOpen)}
      {...keyboardScrollProps}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      <SeasonCard
        competition={competition}
        hub={hub}
        leagues={leagues}
        onChanged={onChanged}
        boxes={boxes}
        refreshRound={refreshRound}
      />
      <PlayerOfTheSeason awards={awards} onSeeMore={() => onGoTab('stats')} />
      <PowerTop seasonId={seasonId} onGo={() => onGoTab('power')} />
      <AdBanner testID="competition-overview-ad" />
      <TeamOfTheSeason awards={awards} matchday={matchday} onMatchday={setMatchday} />
      {awards.status === 'error' ? (
        <Banner tone="danger" message={t('leagues.overview.awardsFailed')} action={{ label: t('ui.tryAgain'), onPress: awards.reload }} />
      ) : null}
      {competition.featured ? <Featured featured={competition.featured} /> : null}
      <Titles titles={competition.titles} />
    </ScrollView>
  );
}

/** The Overview's shape while the competition loads. */
export function OverviewSkeleton() {
  const styles = useStyles();
  return (
    <View testID="league-page-skeleton" style={styles.content}>
      <Card>
        <SkeletonText lines={2} />
      </Card>
      <SkeletonBlock width="100%" height={120} />
      <SkeletonBlock width="100%" height={200} />
    </View>
  );
}

const RANK = space.xxl;
const FEATURED_CIRCLE = space.xxl + space.lg;

const useStyles = makeStyles(({ colors }) => ({
  content: { gap: space.lg, padding: space.lg, paddingBottom: space.xxl * 3 },
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  end: { alignItems: 'flex-end' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  cardHead: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm },
  track: { height: space.sm, borderRadius: radius.pill, backgroundColor: colors.border, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: radius.pill, backgroundColor: colors.green },
  dates: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: space.xs },
  playerRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  playerMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: MIN_TOUCH },
  powerRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: MIN_TOUCH + space.lg },
  powerRows: { gap: space.sm },
  powerMain: { flex: 1, gap: space.xs },
  powerBelow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs },
  pushRight: { marginLeft: 'auto' },
  rank: { width: RANK, height: RANK, borderRadius: radius.pill, backgroundColor: colors.fill, alignItems: 'center', justifyContent: 'center' },
  points: {
    flexShrink: 0,
    minHeight: controlSize.pill.sm,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featuredRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, borderRadius: radius.card, backgroundColor: colors.fill },
  featuredSide: { flex: 1, alignItems: 'center' },
  featuredMiddle: { alignItems: 'center', gap: space.xs },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
}));
