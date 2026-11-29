import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ProfileCard } from '@/app/(tabs)/profile';
import { AdBanner } from '@/components/ads/ad-banner';
import { ContentMenu } from '@/components/community/content-menu';
import { DreamTeamsRow } from '@/components/dream-team/dream-teams-row';
import { PlayerMatchSections } from '@/components/match/player-match-sections';
import { StreakBadges } from '@/components/stats/streak-badges';
import { Banner } from '@/components/ui/banner';
import { SkeletonText } from '@/components/ui/skeleton';
import { space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';
import { useAuth } from '@/lib/auth';
import { useDreamTeamSummary } from '@/lib/use-dream-team';
import { getPublicProfile, publicProfileAsProfile, type PublicProfile } from '@/lib/use-profile';

type State = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; profile: PublicProfile };

/** Read-only public stats for another player (item 5) — reachable by
 *  tapping a matched contact. Only ever shows what
 *  supabase/public-profiles.sql's get_public_profile() returns (level,
 *  games played, goals, win rate, position) — never email, phone, gender or
 *  date of birth, which that RPC never selects in the first place. Below
 *  it, the player's form and recent matches from the A3b views; "Players
 *  you play with most" shows only on the viewer's own profile. */
export default function PlayerProfileScreen() {
  const styles = useStyles();
  const { profileId } = useLocalSearchParams<{ profileId: string }>();
  const { user } = useAuth();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const dreamTeams = useDreamTeamSummary(profileId ?? null);

  useEffect(() => {
    let active = true;
    if (!profileId) {
      setState({ status: 'error', message: 'Missing player.' });
      return;
    }
    setState({ status: 'loading' });
    getPublicProfile(profileId).then(({ data, error }) => {
      if (!active) return;
      if (error || !data) {
        setState({ status: 'error', message: error ? 'Couldn’t load this player.' : 'Player not found.' });
      } else {
        setState({ status: 'ready', profile: data });
      }
    });
    return () => {
      active = false;
    };
  }, [profileId, attempt]);

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        {state.status === 'loading' ? (
          <View testID="player-profile-skeleton">
            <SkeletonText lines={4} />
          </View>
        ) : null}
        {state.status === 'error' ? (
          <Banner tone="danger" message={state.message} action={{ label: 'Try again', onPress: retry }} />
        ) : null}
        {state.status === 'ready' ? (
          <>
            {/* S7b: Report and Block on every profile but your own. */}
            {state.profile.id === user?.id ? null : (
              <View style={styles.menu}>
                <ContentMenu
                  testID="player-profile-menu"
                  target={{
                    kind: 'player',
                    id: state.profile.id,
                    authorId: state.profile.id,
                    authorName: state.profile.full_name || state.profile.username || 'Player',
                    mine: false,
                  }}
                  onBlocked={() => router.back()}
                />
              </View>
            )}
            <ProfileCard profile={publicProfileAsProfile(state.profile)} editable={false} />
            {/* A11: their streak badges, greyed unless they are Premium. Your own are on your Profile tab. */}
            {state.profile.id === user?.id ? null : <StreakBadges profileId={state.profile.id} />}
            <PlayerMatchSections profileId={state.profile.id} own={state.profile.id === user?.id} />
            {/* S21: their dream teams; hidden when they have none. */}
            <DreamTeamsRow
              state={dreamTeams}
              own={state.profile.id === user?.id}
              profileId={state.profile.id}
              onRetry={dreamTeams.reload}
            />
            {/* G4a: a banner ad on another player's profile, never your own. */}
            {state.profile.id === user?.id ? null : <AdBanner testID="player-profile-ad" />}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  flex: {
    flex: 1,
  },
  content: {
    padding: space.lg,
    gap: space.xl,
  },
  menu: { alignItems: 'flex-end', marginBottom: -space.xl },
}));
