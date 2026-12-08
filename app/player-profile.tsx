import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AdBanner } from '@/components/ads/ad-banner';
import { ContentMenu } from '@/components/community/content-menu';
import { DreamTeamsRow } from '@/components/dream-team/dream-teams-row';
import { FriendActions } from '@/components/friends/friend-actions';
import { playerUnavailable } from '@/components/friends/profile-sheet';
import { PlayerMatchSections } from '@/components/match/player-match-sections';
import { TOP_AVATAR } from '@/components/match/profile-top';
import { StreakBadges } from '@/components/stats/streak-badges';
import { Avatar } from '@/components/ui/avatar';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { ListRow } from '@/components/ui/list-row';
import { SectionHeader } from '@/components/ui/section-header';
import { SkeletonText } from '@/components/ui/skeleton';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { useAuth } from '@/lib/auth';
import { avatarLook } from '@/lib/avatar';
import { teamHref } from '@/lib/messages';
import { t as word, useTranslation } from '@/lib/i18n';
import { cardLevelLabel, footLabel, memberSinceLabel, positionLabel, type PlayerCard } from '@/lib/player-card';
import { fetchPlayerTeams, type PlayerTeam } from '@/lib/teams';
import { makeStyles } from '@/lib/theme';
import { useDreamTeamSummary } from '@/lib/use-dream-team';
import { useProfileCard } from '@/lib/use-friends';

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const ROLE_KEYS: Record<string, string> = {
  captain: 'profile.roles.captain',
  player: 'profile.roles.player',
  substitute: 'profile.roles.substitute',
};
/** A team role in the player's language; an unknown one as the server sent it. */
const roleLabel = (role: string) => (Object.prototype.hasOwnProperty.call(ROLE_KEYS, role) ? word(ROLE_KEYS[role]) : capitalise(role));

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
  const { t } = useTranslation();
  const { profileId } = useLocalSearchParams<{ profileId: string }>();
  const { user } = useAuth();
  const who = useMemo(() => (profileId ? { profileId } : null), [profileId]);
  const { state, reload, setCard } = useProfileCard(who);
  const own = !!user && profileId === user.id;

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        {!profileId ? <Banner tone="danger" message={t('profile.page.missing')} /> : null}
        {profileId && state.status === 'loading' ? (
          <View testID="player-profile-skeleton">
            <SkeletonText lines={4} />
          </View>
        ) : null}
        {state.status === 'error' ? (
          <Banner tone="danger" message={t('profile.page.loadFailed')} action={{ label: t('profile.tryAgain'), onPress: reload }} />
        ) : null}
        {state.status === 'not_found' ? (
          <View style={styles.unavailable} testID="player-profile-unavailable">
            <Text accessibilityRole="alert">{playerUnavailable()}</Text>
            <Button testID="player-profile-back" label={t('profile.back')} variant="secondary" onPress={() => router.back()} />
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
                    authorName: state.card.full_name || state.card.username || t('profile.player'),
                    mine: false,
                  }}
                  onBlocked={() => router.back()}
                />
              </View>
            )}
            <PlayerHero card={state.card} onOpenTeam={(teamId) => router.push(teamHref(teamId))} />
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

/** R4c (Futty Redesign 2, 06 Profile): the player's night hero, the look of
 *  the viewer's own Profile top with this player's card: the ringed avatar,
 *  the name, then @username, position, foot, level, favourite player, teams
 *  (each opening its team page) and member since as translucent pills. The
 *  QR stays on the player's own card only (S20). */
function PlayerHero({ card, onOpenTeam }: { card: PlayerCard; onOpenTeam: (teamId: string) => void }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const name = card.full_name?.trim() || card.username || t('profile.player');
  const level = cardLevelLabel(card.level);
  const since = memberSinceLabel(card.member_since);
  // The same facts as profileFacts (lib/match/profile-summary-api.ts), with
  // position and foot shown in the player's language (N4b-3b).
  const foot = card.preferred_foot;
  const facts = [
    ...(card.username ? [`@${card.username}`] : []),
    ...(card.position ? [positionLabel(card.position)] : []),
    ...(foot ? [foot === 'Both' ? t('profile.facts.bothFeet') : t('profile.facts.foot', { foot: footLabel(foot) })] : []),
    ...(level ? [level] : []),
    ...(card.favourite_player ? [t('profile.facts.favourite', { name: card.favourite_player })] : []),
    ...(since ? [t('profile.facts.since', { since })] : []),
  ];
  const more = card.team_count - card.teams.length;
  return (
    <View testID="player-profile-card" style={styles.hero}>
      <View testID="player-profile-card-avatar" style={styles.avatar}>
        <Avatar name={name} kit={avatarLook(card)} size={TOP_AVATAR} />
      </View>
      <Text variant="title" tone="onNight" style={styles.centre} testID="player-profile-card-name" accessibilityRole="header">
        {name}
      </Text>
      {facts.length > 0 ? (
        <View style={styles.pills} testID="player-profile-card-details">
          {facts.map((fact, i) => (
            <StatusPill key={`${i}-${fact}`} label={fact} tone="onNight" size="sm" testID={`player-profile-card-fact-${i}`} />
          ))}
        </View>
      ) : null}
      {card.teams.length > 0 ? (
        <View style={styles.pills} testID="player-profile-card-teams">
          {card.teams.map((team) => (
            <Pressable
              key={team.id}
              testID={`player-profile-card-team-${team.id}`}
              accessibilityRole="button"
              accessibilityLabel={t('profileSheet.openTeam', { name: team.name })}
              hitSlop={space.sm}
              onPress={() => onOpenTeam(team.id)}
              style={({ pressed }) => pressed && styles.pressed}>
              <StatusPill label={team.name} tone="onNight" size="sm" icon="person.2.fill" testID={`player-profile-card-team-pill-${team.id}`} />
            </Pressable>
          ))}
          {more > 0 ? <StatusPill label={`+${more}`} tone="onNight" size="sm" /> : null}
        </View>
      ) : null}
    </View>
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
  const { t } = useTranslation();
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
      <SectionHeader title={t('nav.card.teams')} />
      {state.status === 'error' ? (
        <View style={styles.row}>
          <Text variant="callout" tone="danger">
            {state.message}
          </Text>
          <Button
            label={t('profile.tryAgain')}
            variant="plain"
            onPress={() => setAttempt((n) => n + 1)}
            testID="player-profile-teams-retry"
          />
        </View>
      ) : (
        <View style={styles.rows}>
          {state.teams.map((team) => (
            <ListRow
              key={team.id}
              variant="pill"
              title={team.name}
              subtitle={roleLabel(team.role)}
              leading={{ avatar: { name: team.name } }}
              chevron
              accessibilityLabel={t('profile.page.teamRole', { name: team.name, role: roleLabel(team.role) })}
              onPress={() => router.push(teamHref(team.id))}
              testID={`player-profile-team-${team.id}`}
            />
          ))}
        </View>
      )}
    </View>
  );
}

/** The green ring around the avatar, as on the viewer's own Profile. */
const AVATAR_RING = 3;

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: {
    padding: space.lg,
    gap: space.xl,
    // The last card clears the home indicator and any floating bar.
    paddingBottom: space.xxl * 2,
  },
  hero: { backgroundColor: colors.night, borderRadius: radius.hero, padding: space.xl, gap: space.md, alignItems: 'center' },
  avatar: { borderRadius: radius.pill, borderWidth: AVATAR_RING, borderColor: colors.green },
  centre: { textAlign: 'center' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.xs },
  pressed: { opacity: 0.7 },
  rows: { gap: space.sm },
  menu: { alignItems: 'flex-end', marginBottom: -space.xl },
  unavailable: { gap: space.md },
  section: { gap: space.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
}));
