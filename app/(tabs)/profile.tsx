import { router, useFocusEffect } from 'expo-router';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Share, View } from 'react-native';

import { ProfileSheetHost } from '@/components/friends/profile-sheet';
import { PlayerLevelSummary } from '@/components/match/player-level';
import { ProfilePeoplePlaces } from '@/components/match/profile-people-places';
import { ProfileMyTeams } from '@/components/match/profile-my-teams';
import { ProfileRecentGames } from '@/components/match/profile-recent-games';
import { ProfileSeasonCard } from '@/components/match/profile-season-card';
import { ProfileTop, TOP_AVATAR } from '@/components/match/profile-top';
import { DreamTeamsRow } from '@/components/dream-team/dream-teams-row';
import { MyCardSheet } from '@/components/navigation/my-card-sheet';
import { Avatar } from '@/components/ui/avatar';
import { Banner } from '@/components/ui/banner';
import { Card } from '@/components/ui/card';
import { IconButton } from '@/components/ui/icon-button';
import { SkeletonBlock, SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';
import { useAuth } from '@/lib/auth';
import { avatarLook } from '@/lib/avatar';
import { usePlayerLevel } from '@/lib/match/use-levels';
import { useMyTeammates } from '@/lib/match/use-profile-matches';
import { useMyProfileRecent, useMyProfileSeason, useMyProfileSummary, useMyVenues } from '@/lib/match/use-profile-summary';
import { useTranslation } from '@/lib/i18n';
import { byFormatSize } from '@/lib/i18n/game-format';
import { cardLink, fetchMyPlayerCard, positionLabel } from '@/lib/player-card';
import { type Profile, useProfile } from '@/lib/use-profile';
import { useDreamTeamSummary } from '@/lib/use-dream-team';
import { useMyTeams } from '@/lib/use-my-teams';

/** Recent games shown on Profile (image 19); "All games" opens the rest. */
const RECENT_GAMES = 3;
/** The rows under This season name only the top teammate and venue. */
const TOP_ONE = 1;

// A5b (docs/specs/match-record.md decision 1f.6): the skill level from
// player_levels replaces the XP bar and tier. Games, wins and goals below are
// real (supabase/scores.sql fans confirmed match results out to every player
// on both rosters).

/** 56 points: above the 44-point touch minimum, so the avatar is its own button. */
const AVATAR_SIZE = space.xxl * 2 - space.sm;

function StatTile({ label, value }: { label: string; value: string | number }) {
  const styles = useStyles();
  return (
    <View style={styles.statTile} accessible accessibilityLabel={`${label} ${value}`}>
      <Text variant="headline" tabular>
        {String(value)}
      </Text>
      <Text variant="caption" tone="inkMuted">
        {label}
      </Text>
    </View>
  );
}

export function ProfileCard({ profile, editable = true }: { profile: Profile; editable?: boolean }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const name = profile.full_name || profile.username || t('profile.player');
  const winRate = profile.played > 0 ? Math.round((profile.won / profile.played) * 100) : 0;

  return (
    <Card style={styles.card}>
      <View style={styles.cardHeader}>
        {editable ? (
          <Pressable
            accessibilityRole="button"
            testID="profile-edit-avatar"
            accessibilityLabel={t('profile.editAvatar')}
            onPress={() => router.push('/edit-avatar')}
            style={({ pressed }) => pressed && styles.pressed}>
            <Avatar name={name} kit={avatarLook(profile)} size={AVATAR_SIZE} />
          </Pressable>
        ) : (
          <Avatar name={name} kit={avatarLook(profile)} size={AVATAR_SIZE} />
        )}
        <View style={styles.identity}>
          <Text variant="headline">{name}</Text>
          {profile.username && profile.full_name ? (
            <Text variant="callout" tone="inkMuted">
              @{profile.username}
            </Text>
          ) : null}
          {profile.position ? (
            <Text variant="callout" tone="inkMuted">
              {positionLabel(profile.position)}
            </Text>
          ) : null}
        </View>
        {editable ? (
          <IconButton icon="pencil" accessibilityLabel={t('nav.titles.editProfile')} onPress={() => router.push('/edit-profile')} />
        ) : null}
      </View>

      <View style={styles.statsRow}>
        <StatTile label={t('profile.stats.games')} value={profile.played} />
        <StatTile label={t('profile.stats.winRate')} value={`${winRate}%`} />
        <StatTile label={t('profile.stats.goals')} value={profile.goals} />
      </View>

      <PlayerLevelSummary profileId={profile.id} own={editable} />
    </Card>
  );
}

/** The Profile tab's skeleton while the profile loads: the dark top's shape. */
function ProfileSkeleton() {
  const styles = useStyles();
  return (
    <View testID="profile-skeleton" style={styles.skeletonTop}>
      <SkeletonBlock width={TOP_AVATAR} height={TOP_AVATAR} rounded="pill" />
      <View style={styles.skeletonText}>
        <SkeletonText lines={3} />
      </View>
      <SkeletonBlock width="100%" height={controlSize.pill.md} rounded="pill" />
    </View>
  );
}

/**
 * S8 (Futty Redesign 2, 06 Profile): the night panel with level, My card
 * and Edit profile, then This season (with Showed up), People you play with
 * most and Your venues (Panos, 26 November), Recent games, My teams and
 * (S21) Dream teams. There is no banner ad on your own profile (Panos, 26
 * November). What the old Profile held lives in the Account menu
 * (bookings, payments, settings, help, Premium, venue dashboard, sign out,
 * streak, leaderboards).
 */
export default function ProfileScreen() {
  return (
    <ProfileSheetHost>
      <ProfileScreenContent />
    </ProfileSheetHost>
  );
}

/** S22: the screen inside its profile sheet host. */
function ProfileScreenContent() {
  const styles = useStyles();
  const { t } = useTranslation();
  const { user } = useAuth();
  const profile = useProfile();
  const userId = user?.id ?? null;
  const [format, setFormat] = useState<string | null>(null);
  const [formats, setFormats] = useState<string[]>([]);
  const [cardOpen, setCardOpen] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const summary = useMyProfileSummary(userId);
  const level = usePlayerLevel(userId);
  const season = useMyProfileSeason(userId, format);
  const recent = useMyProfileRecent(userId, RECENT_GAMES);
  const teams = useMyTeams();
  const teammates = useMyTeammates(TOP_ONE);
  const venues = useMyVenues(userId, TOP_ONE);
  const dreamTeams = useDreamTeamSummary(userId);

  // The picker keeps every format played, even while one is picked. Keyed
  // on the list's text: the hook's object is new on every render. The server
  // sorts them as text (11-a-side first): by player count here (WORDS-GREEK-GAMES).
  const playedKey = format === null && season.status === 'ready' ? season.season.formats.join('|') : null;
  useEffect(() => {
    if (playedKey !== null) setFormats(playedKey ? playedKey.split('|').sort(byFormatSize) : []);
  }, [playedKey]);

  // Share follows the player card: off for a minor or a player without a
  // username (my_player_card's show_qr).
  const loadShare = useCallback(async () => {
    const card = await fetchMyPlayerCard();
    setCanShare(card.status === 'ready' && card.card.show_qr && Boolean(card.card.username));
  }, []);

  const reloadAll = useCallback(async () => {
    await Promise.all([
      profile.reload(),
      summary.reload(),
      level.reload(),
      season.reload(),
      recent.reload(),
      teams.reload(),
      teammates.reload(),
      venues.reload(),
      dreamTeams.reload(),
      loadShare(),
    ]);
    // Each reload is stable; the objects around them are new every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadShare]);

  // Back from Edit profile, Edit avatar or a match: show what changed. On
  // the first focus every hook has just loaded, so only Share is asked for
  // (step A: nothing loads twice when the tab opens).
  const focusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focusedOnce.current) reloadAll();
      else void loadShare();
      focusedOnce.current = true;
    }, [reloadAll, loadShare])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await reloadAll();
    setRefreshing(false);
  }, [reloadAll]);

  const share = useCallback(async () => {
    if (profile.status !== 'ready' || !profile.profile.username) return;
    const username = profile.profile.username;
    await Share.share({ message: t('profile.shareMessage', { username, link: cardLink(username) }) });
  }, [profile, t]);

  let body: ReactNode;
  if (profile.status === 'loading') {
    body = <ProfileSkeleton />;
  } else if (profile.status === 'missing' || profile.status === 'error') {
    body = (
      <Banner
        tone="danger"
        message={t('profile.tabLoadFailed')}
        action={{ label: t('ui.tryAgain'), onPress: reloadAll }}
      />
    );
  } else {
    body = (
      <>
        <ProfileTop
          profile={profile.profile}
          summary={summary}
          level={level}
          canShare={canShare}
          onShare={share}
          onMyCard={() => setCardOpen(true)}
        />
        <ProfileSeasonCard
          state={season}
          format={format}
          formats={formats}
          onFormat={setFormat}
          onRetry={season.reload}
        />
        <ProfilePeoplePlaces teammates={teammates} venues={venues} />
        <ProfileRecentGames state={recent} onRetry={recent.reload} />
        <ProfileMyTeams state={teams} onRetry={teams.reload} />
        <DreamTeamsRow state={dreamTeams} own onRetry={dreamTeams.reload} />
      </>
    );
  }

  return (
    <View testID="profile-screen" style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <View testID="profile-content" style={styles.content}>
          {body}
        </View>
      </ScrollView>
      <MyCardSheet visible={cardOpen} onClose={() => setCardOpen(false)} onOpenProfile={() => setCardOpen(false)} />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  scroll: { flexGrow: 1, paddingBottom: space.xxl },
  // The shared header is above: the panel starts one gutter under it.
  content: { gap: space.xl, padding: space.lg },
  skeletonTop: {
    backgroundColor: colors.night,
    borderRadius: radius.hero,
    padding: space.xl,
    gap: space.lg,
    alignItems: 'center',
  },
  skeletonText: { alignSelf: 'stretch' },
  card: { gap: space.lg },
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  identity: { flex: 1, gap: space.xs },
  statsRow: { flexDirection: 'row', gap: space.sm },
  pressed: { opacity: 0.8 },
  statTile: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: space.sm,
    borderRadius: radius.control,
    backgroundColor: colors.canvas,
  },
}));
