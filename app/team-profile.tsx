import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AdBanner } from '@/components/ads/ad-banner';
import { ProfileSheetHost, useOpenPlayer } from '@/components/friends/profile-sheet';
import { FollowButton } from '@/components/match/follow-button';
import { FormChips } from '@/components/match/form-chips';
import { TeamHeadToHead } from '@/components/match/head-to-head';
import { RecentMatches } from '@/components/match/recent-matches';
import { SeasonPicker, TeamRecordView, TeamSeasonStatsView, type SeasonPick } from '@/components/match/season-stats';
import { HeroFacts } from '@/components/match/night-header';
import { TeamBadge } from '@/components/match/team-badge';
import { TeamPowerRanking } from '@/components/match/team-power-ranking';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { ListRow } from '@/components/ui/list-row';
import { SectionHeader } from '@/components/ui/section-header';
import { SkeletonText } from '@/components/ui/skeleton';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';
import { cyprusYear } from '@/lib/match/stats-api';
import { useTeamForm } from '@/lib/match/use-profile-matches';
import { useTeamRecentMatches, useTeamSeasonStats } from '@/lib/match/use-stats';
import { supabase } from '@/lib/supabase';
import { fetchTeamCompetitions, getTeamRoster, type RosterMember, type Team, type TeamCompetition } from '@/lib/teams';
import { useMyTeams } from '@/lib/use-my-teams';
import { tierLabel, xpTier } from '@/lib/xp-tier';
import { avatarLook } from '@/lib/avatar';
import { t, useTranslation } from '@/lib/i18n';
import { formatLabel } from '@/lib/match/league-directory';
import { cityLabel } from '@/lib/player-card';

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; team: Team; roster: RosterMember[] };

const ROLE_KEYS: Record<string, string> = {
  captain: 'profile.roles.captain',
  player: 'profile.roles.player',
  substitute: 'profile.roles.substitute',
};

/** "Captain", "Player" or "Substitute" in the player's language; any other role as the server wrote it, capitalised. */
const roleLabel = (role: string) => (ROLE_KEYS[role] ? t(ROLE_KEYS[role]) : role.charAt(0).toUpperCase() + role.slice(1));

/** S22: the captain first, then everyone else in the server's order. Display
 *  only; the role is the server's. */
export function captainFirst(roster: RosterMember[]): RosterMember[] {
  return [...roster.filter((m) => m.role === 'captain'), ...roster.filter((m) => m.role !== 'captain')];
}

/** Read-only public stats for a team (item 5) — reachable by tapping a
 *  followed team in Community. teams and get_team_roster() are already
 *  public to any signed-in user (supabase/teams.sql). A3b-2b adds the team's
 *  form (team_form), a follow button for teams the viewer isn't in, and the
 *  head-to-head when the viewer captains another team. A7 replaces the old
 *  counters (teams.played/won/goals) with the season stats from confirmed
 *  matches and adds the team's recent matches. */
export default function TeamProfileScreen() {
  return (
    <ProfileSheetHost>
      <TeamProfile />
    </ProfileSheetHost>
  );
}

/** S22: players (captain first), record (P W D L), form and leagues come
 *  first; every player row opens the profile sheet. */
function TeamProfile() {
  const styles = useStyles();
  useTranslation();
  const { teamId } = useLocalSearchParams<{ teamId: string }>();
  const [pick, setPick] = useState<SeasonPick>('year');
  const stats = useTeamSeasonStats(teamId, pick === 'year' ? { kind: 'year', year: cyprusYear() } : { kind: 'all' });
  const statsState = stats.status === 'ready' ? { status: 'ready' as const, stats: stats.stats } : stats;
  const [state, setState] = useState<State>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const form = useTeamForm(teamId);
  const recent = useTeamRecentMatches(teamId);
  const myTeams = useMyTeams();

  useEffect(() => {
    let active = true;

    async function load() {
      if (!teamId) {
        setState({ status: 'error', message: t('stats.teams.profile.missing') });
        return;
      }
      setState({ status: 'loading' });

      const [{ data: team, error: teamError }, { data: roster, error: rosterError }] = await Promise.all([
        supabase
          .from('teams')
          .select('id, name, city, created_by, xp, played, won, drawn, lost, goals, roster_size, substitute_slots, created_at, kit_colour, deleted_at')
          .eq('id', teamId)
          .maybeSingle(),
        getTeamRoster(teamId),
      ]);

      if (!active) return;

      if (teamError || !team) {
        setState({ status: 'error', message: teamError ? t('stats.teams.profile.loadError') : t('stats.teams.profile.notFound') });
        return;
      }

      setState({ status: 'ready', team, roster: rosterError ? [] : (roster ?? []) });
    }

    load();
    return () => {
      active = false;
    };
  }, [teamId, attempt]);

  const mine = myTeams.status === 'ready' ? myTeams.teams : [];
  const isMember = mine.some(({ team }) => team.id === teamId);
  const captainOf = mine.filter(({ role, team }) => role === 'captain' && team.id !== teamId).map(({ team }) => team);

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        {state.status === 'loading' ? (
          <View testID="team-profile-skeleton">
            <SkeletonText lines={4} />
          </View>
        ) : null}
        {state.status === 'error' ? (
          <Banner tone="danger" message={state.message} action={{ label: t('match.tryAgain'), onPress: retry }} />
        ) : null}

        {state.status === 'ready' ? (
          <>
            {/* R4c: the one night hero: badge, name, facts as translucent pills, power ranking and Follow. */}
            <View style={styles.hero} testID="team-profile-hero">
              <TeamBadge name={state.team.name} kitColour={state.team.kit_colour} size={HERO_BADGE} />
              <Text variant="display" tone="onNight" accessibilityRole="header" style={styles.centre}>
                {state.team.name}
              </Text>
              <HeroFacts
                facts={
                  state.team.deleted_at
                    ? [t('stats.teams.profile.deleted')]
                    : [
                        state.team.city ? cityLabel(state.team.city) : t('stats.teams.profile.unknownCity'),
                        t('stats.teams.profile.tier', { tier: tierLabel(xpTier(state.team.xp)) }),
                      ]
                }
                testID="team-profile-facts"
              />
              {state.team.deleted_at ? null : <TeamPowerRanking teamId={state.team.id} />}
              {myTeams.status === 'ready' && !isMember && !state.team.deleted_at ? (
                <FollowButton targetType="team" targetId={state.team.id} name={state.team.name} />
              ) : null}
            </View>

            {/* Captains and members both; the management screen decides what each can do. */}
            {myTeams.status === 'ready' && isMember ? (
              <Button
                label={t('stats.teams.profile.manage')}
                testID="team-profile-manage"
                onPress={() => router.push({ pathname: '/(tabs)/team', params: { teamId: state.team.id } })}
              />
            ) : null}

            <Roster roster={state.roster} />

            <View style={styles.section} testID="team-profile-record">
              <SectionHeader title={t('stats.teams.profile.record')} />
              <SeasonPicker value={pick} onChange={setPick} />
              <TeamRecordView state={statsState} onRetry={stats.reload} />
            </View>

            <View style={styles.section}>
              <SectionHeader title={t('leagues.standings.form')} />
              <FormChips
                form={form.status === 'ready' ? form.form : []}
                loading={form.status === 'loading'}
                error={form.status === 'error'}
                onRetry={form.reload}
              />
            </View>

            {state.team.deleted_at ? null : <TeamLeagues teamId={state.team.id} />}

            {/* A7: the rest of the season; its Played and W-D-L are in the Record above. */}
            {statsState.status === 'ready' && !statsState.stats ? null : (
              <View style={styles.section} testID="team-season">
                <SectionHeader title={t('leagues.page.season')} />
                <TeamSeasonStatsView state={statsState} onRetry={stats.reload} omitRecord />
              </View>
            )}

            <View style={styles.section}>
              <SectionHeader title={t('stats.teams.profile.recentMatches')} />
              <RecentMatches state={recent} onRetry={recent.reload} />
            </View>

            {captainOf.length > 0 ? (
              <HeadToHeadSection captainOf={captainOf} opponent={state.team} />
            ) : null}

            {/* G4a: a banner ad on another team's page, never one you play for. */}
            {myTeams.status === 'ready' && !isMember ? <AdBanner testID="team-profile-ad" /> : null}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

type LeaguesState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; rows: TeamCompetition[] };

/** S20A: the leagues the team plays in; each opens its competition page. Hidden when none. */
function TeamLeagues({ teamId }: { teamId: string }) {
  const styles = useStyles();
  useTranslation();
  const [state, setState] = useState<LeaguesState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setState({ status: 'loading' });
    fetchTeamCompetitions(teamId).then(
      (rows) => active && setState({ status: 'ready', rows }),
      (e: Error) => active && setState({ status: 'error', message: e.message }),
    );
    return () => {
      active = false;
    };
  }, [teamId, attempt]);

  if (state.status === 'loading' || (state.status === 'ready' && state.rows.length === 0)) return null;
  return (
    <View style={styles.section} testID="team-leagues">
      <SectionHeader title={t('leagues.title')} />
      {state.status === 'error' ? (
        <View style={styles.chips}>
          <Text variant="callout" tone="danger">
            {state.message}
          </Text>
          <Button label={t('match.tryAgain')} variant="plain" onPress={() => setAttempt((n) => n + 1)} testID="team-leagues-retry" />
        </View>
      ) : (
        <View style={styles.rows}>
          {state.rows.map((league) => (
            <ListRow
              key={league.league_id}
              variant="pill"
              leading={{ icon: 'trophy.fill' }}
              title={league.name}
              subtitle={formatLabel(league.format)}
              chevron
              onPress={() => router.push({ pathname: '/leagues/[id]', params: { id: league.league_id } })}
              testID={`team-league-${league.league_id}`}
            />
          ))}
        </View>
      )}
    </View>
  );
}

/** S22: the captain first with a Captain badge, then players; each opens the profile sheet. */
function Roster({ roster }: { roster: RosterMember[] }) {
  const styles = useStyles();
  const openPlayer = useOpenPlayer();
  useTranslation();
  return (
    <View style={styles.section}>
      <SectionHeader title={t('stats.teams.profile.players')} />
      {roster.length === 0 ? (
        <Text variant="callout" tone="inkMuted">
          {t('stats.teams.profile.noPlayers')}
        </Text>
      ) : (
        <View style={styles.rows}>
          {captainFirst(roster).map((member) => {
            const name = member.full_name || member.username || t('match.player');
            const captain = member.role === 'captain';
            return (
              <ListRow
                key={member.profile_id}
                variant="pill"
                title={name}
                leading={{ avatar: { name, kit: avatarLook(member) } }}
                onPress={() => openPlayer(member.profile_id)}
                accessibilityLabel={t('stats.teams.profile.memberSpoken', { name, role: roleLabel(member.role) })}
                testID={`team-member-${member.profile_id}`}
                trailing={
                  captain ? (
                    <View testID="team-profile-captain-badge" style={styles.captainBadge}>
                      <Text variant="caption" tone="onNight">
                        {t('profile.roles.captain')}
                      </Text>
                    </View>
                  ) : (
                    <StatusPill label={roleLabel(member.role)} size="sm" />
                  )
                }
              />
            );
          })}
        </View>
      )}
    </View>
  );
}

/** The viewer's team against this one; a captain of several teams picks which. */
function HeadToHeadSection({ captainOf, opponent }: { captainOf: Team[]; opponent: Team }) {
  const styles = useStyles();
  const [pickedId, setPickedId] = useState(captainOf[0].id);
  useTranslation();
  const mine = captainOf.find((t) => t.id === pickedId) ?? captainOf[0];
  return (
    <View style={styles.section} testID="team-head-to-head">
      <SectionHeader title={t('stats.teams.profile.headToHead')} />
      {captainOf.length > 1 ? (
        <View style={styles.chips}>
          {captainOf.map((t) => (
            <Chip key={t.id} label={t.name} selected={t.id === mine.id} onPress={() => setPickedId(t.id)} />
          ))}
        </View>
      ) : null}
      <TeamHeadToHead teamId={mine.id} opponentTeamId={opponent.id} teamName={mine.name} opponentName={opponent.name} />
    </View>
  );
}

/** The team's badge circle on the hero. */
const HERO_BADGE = space.xxl * 2;

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  flex: {
    flex: 1,
  },
  content: {
    padding: space.lg,
    gap: space.xl,
    // The last card clears the home indicator and any floating bar.
    paddingBottom: space.xxl * 2,
  },
  hero: { backgroundColor: colors.night, borderRadius: radius.hero, padding: space.xl, gap: space.md, alignItems: 'center' },
  centre: { textAlign: 'center' },
  rows: { gap: space.sm },
  section: { gap: space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  // As 06 Profile's Captain pill: night with light text.
  captainBadge: {
    paddingHorizontal: space.md,
    paddingVertical: space.xs / 2,
    borderRadius: radius.pill,
    backgroundColor: colors.night,
  },
}));
