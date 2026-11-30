import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AdBanner } from '@/components/ads/ad-banner';
import { ContentMenu } from '@/components/community/content-menu';
import { DreamTeamsRow } from '@/components/dream-team/dream-teams-row';
import { FriendActions } from '@/components/friends/friend-actions';
import { PLAYER_UNAVAILABLE } from '@/components/friends/profile-sheet';
import { PlayerMatchSections } from '@/components/match/player-match-sections';
import { PlayerCardView } from '@/components/navigation/player-card-view';
import { StreakBadges } from '@/components/stats/streak-badges';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ListRow } from '@/components/ui/list-row';
import { SectionHeader } from '@/components/ui/section-header';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { useAuth } from '@/lib/auth';
import { teamHref } from '@/lib/messages';
import { fetchPlayerTeams, type PlayerTeam } from '@/lib/teams';
import { makeStyles } from '@/lib/theme';
import { useDreamTeamSummary } from '@/lib/use-dream-team';
import { useProfileCard } from '@/lib/use-friends';

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Another player's page (S22), opened from "View full profile" on the
 *  profile sheet or from a link. The server decides first whether the viewer
 *  may see this player at all (player_profile_card: blocks either way, the
 *  adult-minor rule, deleted accounts); when it refuses, the page is one line
 *  and Back, and nothing else is asked for. Then: the S19 card without its QR,
 *  the friend button (S20), the season, their teams (each opening the team
 *  page), dream teams (S21), form and recent matches, streak badges (A11) and
 *  the banner ad (G4a). */
export default function PlayerProfileScreen() {
  const styles = useStyles();
  const { profileId } = useLocalSearchParams<{ profileId: string }>();
  const { user } = useAuth();
  const who = useMemo(() => (profileId ? { profileId } : null), [profileId]);
  const { state, reload, setCard } = useProfileCard(who);
  const own = !!user && profileId === user.id;

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        {!profileId ? <Banner tone="danger" message="Missing player." /> : null}
        {profileId && state.status === 'loading' ? (
          <View testID="player-profile-skeleton">
            <SkeletonText lines={4} />
          </View>
        ) : null}
        {state.status === 'error' ? (
          <Banner tone="danger" message="Couldn’t load this player." action={{ label: 'Try again', onPress: reload }} />
        ) : null}
        {state.status === 'not_found' ? (
          <View style={styles.unavailable} testID="player-profile-unavailable">
            <Text accessibilityRole="alert">{PLAYER_UNAVAILABLE}</Text>
            <Button testID="player-profile-back" label="Back" variant="secondary" onPress={() => router.back()} />
          </View>
        ) : null}
        {state.status === 'ready' ? (
          <>
            {/* S7b: Report and Block on every profile but your own. */}
            {own ? null : (
              <View style={styles.menu}>
                <ContentMenu
                  testID="player-profile-menu"
                  target={{
                    kind: 'player',
                    id: state.card.profile_id,
                    authorId: state.card.profile_id,
                    authorName: state.card.full_name || state.card.username || 'Player',
                    mine: false,
                  }}
                  onBlocked={() => router.back()}
                />
              </View>
            )}
            <PlayerCardView
              card={state.card}
              testIDPrefix="player-profile-card"
              onOpenTeam={(teamId) => router.push(teamHref(teamId))}
            />
            {own ? null : (
              <FriendActions
                card={state.card}
                onCard={setCard}
                onLeave={(href) => router.push(href)}
                testIDPrefix="player-profile"
              />
            )}
            <PlayerMatchSections
              profileId={state.card.profile_id}
              own={own}
              afterSeason={
                <>
                  <PlayerTeams profileId={state.card.profile_id} />
                  <PlayerDreamTeams profileId={state.card.profile_id} own={own} />
                </>
              }
            />
            {/* A11: their streak badges, greyed unless they are Premium. Your own are on your Profile tab. */}
            {own ? null : <StreakBadges profileId={state.card.profile_id} />}
            {/* G4a: a banner ad on another player's profile, never your own. */}
            {own ? null : <AdBanner testID="player-profile-ad" />}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

/** S21: their dream teams; hidden when they have none. */
function PlayerDreamTeams({ profileId, own }: { profileId: string; own: boolean }) {
  const dreamTeams = useDreamTeamSummary(profileId);
  return <DreamTeamsRow state={dreamTeams} own={own} profileId={profileId} onRetry={dreamTeams.reload} />;
}

type TeamsState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; teams: PlayerTeam[] };

/** S22: the teams they play for, each opening its team page. Hidden when none. */
function PlayerTeams({ profileId }: { profileId: string }) {
  const styles = useStyles();
  const [state, setState] = useState<TeamsState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setState({ status: 'loading' });
    fetchPlayerTeams(profileId).then(
      (teams) => active && setState({ status: 'ready', teams }),
      (e: Error) => active && setState({ status: 'error', message: e.message }),
    );
    return () => {
      active = false;
    };
  }, [profileId, attempt]);

  if (state.status === 'loading' || (state.status === 'ready' && state.teams.length === 0)) return null;
  return (
    <View style={styles.section} testID="player-profile-teams">
      <SectionHeader title="Teams" />
      {state.status === 'error' ? (
        <View style={styles.row}>
          <Text variant="callout" tone="danger">
            {state.message}
          </Text>
          <Button
            label="Try again"
            variant="plain"
            onPress={() => setAttempt((n) => n + 1)}
            testID="player-profile-teams-retry"
          />
        </View>
      ) : (
        <Card padded={false}>
          {state.teams.map((team) => (
            <ListRow
              key={team.id}
              title={team.name}
              subtitle={capitalise(team.role)}
              leading={{ avatar: { name: team.name } }}
              chevron
              accessibilityLabel={`${team.name}, ${capitalise(team.role)}`}
              onPress={() => router.push(teamHref(team.id))}
              testID={`player-profile-team-${team.id}`}
            />
          ))}
        </Card>
      )}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: {
    padding: space.lg,
    gap: space.xl,
  },
  menu: { alignItems: 'flex-end', marginBottom: -space.xl },
  unavailable: { gap: space.md },
  section: { gap: space.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
}));
