// The match screen: one match's result, entered and answered with A2's
// functions (docs/specs/match-record.md section 5.2), and the match page
// from A4a's get_match_page (section 5.3): score, scorers and assists, man of
// the match, lineups, venue and date. Opened from Home, the notifications
// list, recent matches and a tapped push (lib/push-tap.tsx).
//
// Members of the match see it at any time; everyone signed in once it is
// confirmed (the server decides; "Match not found" otherwise). The result
// panel and the post-match offers are for members only, as before.
//
// A5b (decision 1f): the game type, Competitive or Friendly (members; a captain switches it
// before kickoff), balance teams (a pickup's booker, before sides lock) and
// player ratings (after confirmation; ratings show only as the server
// returns them).
//
// A6: Share, for a confirmed match with a score only (MatchShare hides
// itself otherwise): the result and man-of-the-match cards as PNGs.
//
// S13B (decision 1l): the score is logged by a captain on the after-game
// screens ("Log the score", shown while he can), and corrected there for 24
// hours ("Edit stats"). Scorers, assists and the S13B ratings are read-only
// here; the 1–10 rating votes are gone.
//
// Decided by Panos, 30 November: logging opens at the end of the match, so
// before then a captain reads "Log the score from 17:00" (the server's time,
// Cyprus). While the man of the match vote is open to a player who played,
// a "Vote for man of the match" card sits at the top. QR check-in is gone.
// Android bug hunt 12 Dec (bug 30): the small "You played" line that stood
// alone above Share is gone too.
//
// Android bug hunt 12 Dec (bug 18): the format pill reads in the app's
// language (gameFormatLabel) and a pickup's stored "Bibs" / "Non-bibs" read
// through sideName (lib/match/side-name.ts).
//
// R4c (Futty Redesign 2, 04 to 06 as the example): one night hero panel with
// both sides' circles and names, the score in the night score pill R4b uses
// for results ("4 : 0"), the match's status as a small pill (the same words
// as a match row) and the day, time, venue and format as translucent pills.
// Every section below is a white card with its existing title.
//
// P4b: a La Rouleta game has a "Games and table" row under the hero that
// opens its La Rouleta page (the round, the finals and the table).
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AdBanner } from '@/components/ads/ad-banner';
import { ProfileSheetHost } from '@/components/friends/profile-sheet';
import { BalanceTeams } from '@/components/match/balance-teams';
import { CheckScoreCard } from '@/components/match/check-score-card';
import { ScorePill } from '@/components/competition/score-pill';
import { MatchCompetitive } from '@/components/match/match-competitive';
import { MatchLineup } from '@/components/match/match-lineup';
import { MatchMotm } from '@/components/match/match-motm';
import { MatchRatingsList } from '@/components/match/match-ratings';
import { MatchScorers } from '@/components/match/match-scorers';
import { TeamNameLink } from '@/components/match/name-links';
import { HeroFacts } from '@/components/match/night-header';
import { gameFormatLabel } from '@/lib/i18n/game-format';
import { sideName } from '@/lib/match/side-name';
import { forfeitCaption, statusCaption } from '@/components/match/score-line';
import { TeamBadge } from '@/components/match/team-badge';
import { VoteMotmCard } from '@/components/match/vote-motm-card';
import { MatchShare } from '@/components/match/match-share';
import { MatchPageSection } from '@/components/match/page-section';
import { useReloadOnRefocus } from '@/components/home/refresh';
import { useReloadOnReconnect } from '@/lib/use-reload-on-reconnect';
import { PostMatchOffers } from '@/components/offers/post-match-offers';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ListRow } from '@/components/ui/list-row';
import { EmptyState } from '@/components/ui/empty-state';
import { SkeletonBlock, SkeletonText } from '@/components/ui/skeleton';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';
import { t, useTranslation } from '@/lib/i18n';
import { formatKickoff, formatMatchDate, formatMatchWhen } from '@/lib/match/format';
import { formatScore, scoreSpeech } from '@/lib/match/score-format';
import type { MatchStatus, Side } from '@/lib/match/types';
import { canBalanceTeams } from '@/lib/match/levels';
import { lineupEditable, motmView, playedMatch, sideOf, writerSides, type MatchPage } from '@/lib/match/page';
import { useFormationPresets, useMatchPage, useMatchRoster } from '@/lib/match/use-match-page';
import { captainSideOf } from '@/lib/match/result';
import { useMatchLaRouleta } from '@/lib/match/use-match-la-rouleta';
import { useMatchLog } from '@/lib/match/use-match-log';
import { useResultMatch } from '@/lib/match/use-match-result';
import { scoreEntered } from '@/lib/post-match-offers';
import { useMyCaptainTeamIds } from '@/lib/use-fixtures';

/** The score card: a member's keeps the old result panel's id. */
const SCORE_IDS = { member: { testID: 'match-result-panel' }, stranger: { testID: 'match-page-score' } } as const;

/** "No score yet": a dash, not a score. */
const DASH = '–';

type HeroSide = { side: Side; label: string; teamId: string | null; score: number | null };

export type MatchHeroData = {
  a: HeroSide;
  b: HeroSide;
  status: MatchStatus;
  forfeit: MatchPage['forfeit'];
  kickoffAt: string;
  venueName: string | null;
  format: string | null;
};

/** The hero's middle: the score, "Forfeit", the kickoff time, or a dash. */
function heroCentre(d: MatchHeroData): string {
  if (d.forfeit) return t('match.forfeit');
  if (d.a.score !== null && d.b.score !== null) return formatScore(d.a.score, d.b.score);
  if (d.status === 'scheduled' || d.status === 'void') return formatKickoff(d.kickoffAt);
  return DASH;
}

/** The status pill: who forfeited, or why there is no score (a match row's words). */
function heroStatus(d: MatchHeroData): string | null {
  if (d.forfeit) return forfeitCaption(d.forfeit.side === 'a' ? d.a.label : d.b.label, d.forfeit.reason);
  if (d.a.score !== null && d.b.score !== null) return null;
  return statusCaption(d.status);
}

function HeroTeam({ side, testID }: { side: HeroSide; testID: string }) {
  const styles = useStyles();
  return (
    <View style={styles.heroTeam}>
      <TeamBadge name={side.label} size={controlSize.circle.md} />
      {/* S22: a named side's name opens its team; names wrap, never cut. */}
      <TeamNameLink
        teamId={side.teamId}
        name={side.label}
        variant="headline"
        tone="onNight"
        numberOfLines={0}
        textStyle={styles.heroName}
        testID={testID}
      />
    </View>
  );
}

/** The one night hero: both sides, the score pill, the status and the facts. */
export function MatchHero({ data, testID }: { data: MatchHeroData; testID?: string }) {
  useTranslation();
  const styles = useStyles();
  const centre = heroCentre(data);
  const status = heroStatus(data);
  const scored = !data.forfeit && data.a.score !== null && data.b.score !== null;
  const facts = [
    formatMatchDate(data.kickoffAt),
    formatKickoff(data.kickoffAt),
    data.venueName,
    data.format ? gameFormatLabel(data.format) : null,
  ].filter(
    (f): f is string => Boolean(f),
  );
  return (
    <View testID="match-hero" style={styles.hero}>
      <View testID={testID} style={styles.heroRow}>
        <HeroTeam side={data.a} testID="match-score-team-a" />
        <ScorePill
          text={centre}
          accessibilityLabel={scored ? scoreSpeech(data.a.label, data.a.score!, data.b.score!, data.b.label) : undefined}
          testID="match-hero-score"
        />
        <HeroTeam side={data.b} testID="match-score-team-b" />
      </View>
      {status ? (
        <View style={styles.heroCentred}>
          <StatusPill label={status} tone="onNight" size="sm" testID="match-hero-status" />
        </View>
      ) : null}
      <View style={styles.heroCentred}>
        <HeroFacts facts={facts} testID="match-hero-facts" />
      </View>
    </View>
  );
}

function heroFromPage(page: MatchPage): MatchHeroData {
  const side = (s: Side): HeroSide => {
    const x = sideOf(page, s);
    return { side: s, label: x.label, teamId: x.teamId, score: x.score };
  };
  return {
    a: side('a'),
    b: side('b'),
    status: page.status,
    forfeit: page.forfeit,
    kickoffAt: page.kickoffAt,
    venueName: page.venue?.name ?? null,
    format: page.format,
  };
}

export default function MatchScreen() {
  return (
    <ProfileSheetHost>
      <MatchPageScreen />
    </ProfileSheetHost>
  );
}

function MatchPageScreen() {
  const { t } = useTranslation();
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const matchId = Array.isArray(id) ? id[0] : id;
  const result = useResultMatch(matchId);
  const page = useMatchPage(matchId);
  const captainTeamIds = useMyCaptainTeamIds();
  const member = result.status === 'ready' && result.match !== null;
  const roster = useMatchRoster(matchId, member);
  const pageData = page.status === 'ready' ? page.page : null;
  const now = Date.now();
  const log = useMatchLog(member ? matchId : undefined);
  const logData = log.status === 'ready' ? log.log : null;
  const presets = useFormationPresets(member && pageData && lineupEditable(pageData, now) ? pageData.playersPerSide : null);
  const rouleta = useMatchLaRouleta(matchId);

  const { reload } = result;
  const { reload: reloadPage } = page;
  const { reload: reloadRoster } = roster;
  const { reload: reloadLog } = log;
  const reloadAll = useCallback(() => {
    reload();
    reloadPage();
    reloadRoster();
    reloadLog();
  }, [reload, reloadPage, reloadRoster, reloadLog]);
  /** After balancing: the sides changed in the match, the page and the squad. */
  const reloadSides = useCallback(() => {
    reload();
    reloadPage();
    reloadRoster();
  }, [reload, reloadPage, reloadRoster]);

  // Each read loads when the screen opens; coming back to it reloads them
  // (step A: not a second time on the first focus).
  useReloadOnRefocus(reloadAll);
  useReloadOnReconnect(reloadAll);

  const skeleton = (
    <View testID="match-skeleton" style={styles.stack}>
      <SkeletonBlock width="100%" height={120} />
      <SkeletonText lines={2} />
    </View>
  );
  const loadError = (
    <Banner tone="danger" message={t('match.page.loadError')} action={{ label: t('ui.tryAgain'), onPress: reloadAll }} />
  );

  let content: React.ReactNode;
  if (result.status === 'loading') {
    content = skeleton;
  } else if (result.status === 'error') {
    content = loadError;
  } else if (!result.match && page.status === 'loading') {
    content = skeleton;
  } else if (!result.match && page.status === 'error') {
    content = loadError;
  } else if (!result.match && !pageData) {
    content = (
      <Card>
        <EmptyState icon="sportscourt.fill" message={t('match.page.notFound')} />
      </Card>
    );
  } else {
    const match = result.match;
    const when = match ? match.match.kickoff_at : pageData!.kickoffAt;
    const venueName = match ? match.venueName : (pageData?.venue?.name ?? null);
    const writable = match ? writerSides(match, result.viewerId, captainTeamIds) : [];
    const rosterState = member ? roster : null;
    const sectionStatus = page.status;
    // Sections wait for the page; once it is here, scorers and the vote exist only for a played match.
    const showPlayed = sectionStatus !== 'ready' || (pageData !== null && playedMatch(pageData));
    const hero: MatchHeroData = pageData
      ? heroFromPage(pageData)
      : {
          a: { side: 'a', label: sideName(match!.sides.a.label), teamId: match!.sides.a.team_id, score: null },
          b: { side: 'b', label: sideName(match!.sides.b.label), teamId: match!.sides.b.team_id, score: null },
          status: match!.match.status,
          forfeit: null,
          kickoffAt: when,
          venueName,
          format: match!.match.format,
        };
    // The member's score keeps the old result panel's id.
    const scoreShown = hero.forfeit !== null || (hero.a.score !== null && hero.b.score !== null);
    const rated = pageData !== null && playedMatch(pageData);
    const rosterReady = member && roster.status === 'ready' ? roster.roster : null;
    const vote = pageData && rosterReady ? motmView(pageData, rosterReady, result.viewerId, now) : null;
    const openAfterGame = (correct: boolean) =>
      router.push({ pathname: '/match/after-game', params: correct ? { id: match!.match.id, correct: '1' } : { id: match!.match.id } });

    content = (
      <View style={styles.stack}>
        <MatchHero data={hero} testID={scoreShown ? (match ? SCORE_IDS.member : SCORE_IDS.stranger).testID : undefined} />
        {rouleta ? (
          <ListRow
            variant="pill"
            title={t('laRouleta.games.row')}
            leading={{ icon: 'trophy.fill' }}
            chevron
            onPress={() => router.push({ pathname: '/la-rouleta-games', params: { bookingId: rouleta.bookingId } })}
            testID="match-la-rouleta-row"
          />
        ) : null}
        {/* Only to a player who played, while the vote is open and he hasn't voted. */}
        {vote?.kind === 'vote' && vote.nominees.length > 0 ? (
          <VoteMotmCard
            matchId={pageData!.matchId}
            line={t('match.page.votingOpenUntil', { when: formatMatchWhen(vote.closesAt) })}
            testID="match-vote-motm"
          />
        ) : null}
        {/* Levels like Playtomic: the other side's players accept or reject a pickup's score. */}
        {pageData?.scoreCheck ? (
          <CheckScoreCard
            score={{
              matchId: pageData.matchId,
              kickoffAt: pageData.kickoffAt,
              labelA: sideOf(pageData, 'a').label,
              labelB: sideOf(pageData, 'b').label,
              sideAScore: sideOf(pageData, 'a').score ?? 0,
              sideBScore: sideOf(pageData, 'b').score ?? 0,
              checkUntil: pageData.scoreCheck.checkUntil,
            }}
            canAnswer={pageData.scoreCheck.canAnswer && pageData.scoreCheck.state === 'pending'}
            onAnswered={reloadPage}
            now={now}
          />
        ) : null}
        {match && logData?.logOpensLocal ? (
          <Text variant="callout" tone="inkMuted" tabular testID="match-log-from">
            {t('match.page.logFrom', { time: logData.logOpensLocal })}
          </Text>
        ) : null}
        {/* Pills that fit their label: neither is the screen's one bottom action. */}
        {match && (logData?.canLog || logData?.canCorrect) ? (
          <View style={styles.actions}>
            {logData.canLog ? (
              <Button label={t('match.logTheScore')} onPress={() => openAfterGame(false)} testID="match-add-stats" />
            ) : null}
            {logData.canCorrect ? (
              <Button label={t('match.page.editStats')} variant="secondary" onPress={() => openAfterGame(true)} testID="match-edit-stats" />
            ) : null}
          </View>
        ) : null}
        {pageData ? <MatchShare page={pageData} /> : null}
        {match ? (
          <MatchPageSection
            title={t('match.page.gameType')}
            errorMessage={t('match.page.sectionErrors.gameType')}
            status="ready"
            onRetry={reload}
            testID="section-competitive">
            <MatchCompetitive
              match={match}
              captainSide={captainSideOf(match, result.viewerId, captainTeamIds)}
              onChanged={reload}
              now={now}
            />
          </MatchPageSection>
        ) : null}
        {match && canBalanceTeams(match, result.viewerId) ? (
          <MatchPageSection
            title={t('match.page.balanceTeams')}
            errorMessage={t('match.page.sectionErrors.balanceTeams')}
            status="ready"
            onRetry={reload}
            testID="section-balance">
            <BalanceTeams
              matchId={match.match.id}
              labels={{ a: sideName(match.sides.a.label), b: sideName(match.sides.b.label) }}
              onBalanced={reloadSides}
            />
          </MatchPageSection>
        ) : null}
        {sectionStatus === 'ready' && !pageData ? null : (
          <>
            {showPlayed ? (
              <MatchPageSection
                title={t('match.page.scorers')}
                errorMessage={t('match.page.sectionErrors.scorers')}
                status={sectionStatus}
                onRetry={reloadPage}
                testID="section-scorers">
                {pageData ? <MatchScorers page={pageData} /> : null}
              </MatchPageSection>
            ) : null}
            {showPlayed ? (
              <MatchPageSection
                title={t('match.motm.title')}
                errorMessage={t('match.page.sectionErrors.motm')}
                status={sectionStatus}
                onRetry={reloadPage}
                testID="section-motm">
                {pageData ? (
                  <MatchMotm
                    page={pageData}
                    roster={rosterState}
                    onRetryRoster={reloadRoster}
                    viewerId={result.viewerId}
                    onVoted={reloadPage}
                    now={now}
                  />
                ) : null}
              </MatchPageSection>
            ) : null}
            {rated ? (
              <MatchPageSection
                title={t('match.page.playerRatings')}
                errorMessage={t('match.page.sectionErrors.playerRatings')}
                status={sectionStatus}
                onRetry={reloadPage}
                testID="section-ratings">
                {pageData ? <MatchRatingsList page={pageData} /> : null}
              </MatchPageSection>
            ) : null}
            <MatchPageSection
              title={t('match.page.lineups')}
              errorMessage={t('match.page.sectionErrors.lineups')}
              status={sectionStatus}
              onRetry={reloadPage}
              testID="section-lineups">
              {pageData ? (
                <MatchLineup
                  page={pageData}
                  roster={rosterState}
                  onRetryRoster={reloadRoster}
                  writable={writable}
                  presets={presets}
                  onRetryPresets={presets.reload}
                  onSaved={reloadPage}
                  now={now}
                />
              ) : null}
            </MatchPageSection>
          </>
        )}
        {match && scoreEntered(match) ? <PostMatchOffers matchId={match.match.id} /> : null}
        {/* G4a: a banner ad once the game is played and confirmed (none on Premium Plus). */}
        {rated ? <AdBanner testID="match-ad" /> : null}
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.flex} edges={['bottom']}>
      <Stack.Screen options={{ title: t('match.page.title') }} />
      <ScrollView contentContainerStyle={styles.content}>{content}</ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  flex: { flex: 1, backgroundColor: colors.canvas },
  // The bottom padding keeps the last card clear of the home indicator and any floating bar.
  content: { padding: space.lg, paddingBottom: space.xxl * 2 },
  stack: { gap: space.md },
  hero: { backgroundColor: colors.night, borderRadius: radius.hero, padding: space.lg, gap: space.md },
  heroRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  heroTeam: { flex: 1, alignItems: 'center', gap: space.xs },
  heroName: { textAlign: 'center' },
  heroCentred: { alignItems: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' },
}));
