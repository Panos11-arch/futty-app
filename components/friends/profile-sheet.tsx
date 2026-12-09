// S20: another player's sheet, from Scan, a futty.app/p/<username> link or a
// friend row. The S19 card (image 20) without the QR and without Share,
// Scan and Edit; then this season's stats; then one main button for the
// friendship (Add friend / Requested / Accept / Friends) and, for a friend,
// "Message <first name>". Their favourite player (free text, S19) can be
// reported. The server decides everything shown
// (player_profile_card): nothing for a blocked player or, for an adult, a
// minor; no Add friend between an adult and a minor (A5).
//
// S22 (tappable everywhere): every player name or avatar in a list opens
// this sheet through useOpenPlayer() and the screen's one ProfileSheetHost.
// The sheet adds "View full profile"; anything that leaves the sheet waits
// for it to slide away (onDismissed, note 5). From a list, the server
// refusing the card reads "This player isn't available." with Back.
//
// R8 (Futty Redesign 2, R8.jpeg used as image 22): the top is one night
// hero (profile-hero.tsx) with the friendship buttons as pills inside it;
// "This season" stays the R4c rings; "Teams" are pill rows that open the
// team. Same server calls, testIDs and states as before.
//
// R8 core (Panos, 7 December 2026): the city is a fact pill in the hero and a
// grey pill on each team row, when the server sends it; Follow / Following
// (FollowToggle) for the player and for each team, only where the server's
// can_follow says so (never on your own profile, never between an adult and
// an under-18). At large text a team's Follow moves under its name (my call).
import { router, type Href } from 'expo-router';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { FollowToggle } from '@/components/community/follow-toggle';
import { FriendActions } from '@/components/friends/friend-actions';
import { useTextScale } from '@/components/games/use-text-scale';
import { HERO_AVATAR, ProfileHero } from '@/components/friends/profile-hero';
import { ReportSheet } from '@/components/messages/report-sheet';
import { CardSheetFrame } from '@/components/navigation/card-sheet-frame';
import { PlayerSeasonStatsView } from '@/components/match/season-stats';
import { Avatar, Button, IconSymbol, SectionHeader, SkeletonBlock, Text } from '@/components/ui';
import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { radius, space } from '@/constants/futty-theme';
import { type CardLookup, type ProfileCard, type ProfileCardTeam } from '@/lib/friends';
import { useAuth } from '@/lib/auth';
import { t as word, useTranslation } from '@/lib/i18n';
import { cyprusYear } from '@/lib/match/stats-api';
import { usePlayerSeasonStats } from '@/lib/match/use-stats';
import { profileHref, teamHref } from '@/lib/messages';
import { reportFavouritePlayer } from '@/lib/moderation';
import { cityLabel } from '@/lib/player-card';
import { makeStyles, useTheme } from '@/lib/theme';
import { useFollows } from '@/lib/use-follows';
import { useProfileCard } from '@/lib/use-friends';

/** Scan found no player for that code (read when shown, N4b-3b). */
export const playerNotFound = () => word('friends.errors.notFound');
/** S22: the server refused the card (blocked, the adult-minor rule, a deleted account). */
export const playerUnavailable = () => word('friends.sheet.unavailable');

const SHEET_IDS = {
  sheet: { testID: 'profile-sheet-sheet' },
  backdrop: { testID: 'profile-sheet-backdrop' },
  handle: { testID: 'profile-sheet-handle' },
};

export type ProfileSheetProps = {
  visible: boolean;
  /** Who to show; null shows nothing. */
  who: CardLookup | null;
  onClose: () => void;
  /** From Scan: the not-found line offers to scan again. */
  onScanAgain?: () => void;
  /** After the friendship changed here (the Friends list reloads). */
  onChanged?: () => void;
};

export function ProfileSheet({ visible, who, onClose, onScanAgain, onChanged }: ProfileSheetProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { state, reload, setCard } = useProfileCard(visible ? who : null);
  // Where to go once the sheet has gone (iOS shows one Modal at a time, PR 283).
  const pending = useRef<Href | null>(null);
  const leave = useCallback(
    (href: Href) => {
      pending.current = href;
      onClose();
    },
    [onClose],
  );
  const onDismissed = useCallback(() => {
    const href = pending.current;
    pending.current = null;
    if (href) router.push(href);
  }, []);

  return (
    <CardSheetFrame
      visible={visible}
      onClose={onClose}
      onDismissed={onDismissed}
      ids={SHEET_IDS}
      closeLabel={t('friends.sheet.close')}>
      {state.status === 'loading' ? (
        <View testID="profile-sheet-skeleton" style={styles.stack}>
          <SkeletonBlock width="100%" height={HERO_AVATAR + space.xxl * 3} />
          <SkeletonBlock width="100%" height={space.xxl * 3} />
        </View>
      ) : null}
      {state.status === 'not_found' ? (
        <View testID="profile-sheet-not-found" style={styles.stack}>
          <Text accessibilityRole="alert">{onScanAgain ? playerNotFound() : playerUnavailable()}</Text>
          {onScanAgain ? (
            <Button testID="profile-sheet-scan-again" label={t('friends.sheet.scanAgain')} onPress={onScanAgain} />
          ) : (
            <Button testID="profile-sheet-done" label={t('profile.back')} variant="secondary" onPress={onClose} />
          )}
        </View>
      ) : null}
      {state.status === 'error' ? (
        <View testID="profile-sheet-error" style={styles.stack}>
          <Text accessibilityRole="alert">{state.message}</Text>
          <Button testID="profile-sheet-retry" label={t('profile.tryAgain')} variant="secondary" onPress={reload} />
        </View>
      ) : null}
      {state.status === 'ready' ? (
        <Ready card={state.card} onLeave={leave} onCard={setCard} onChanged={onChanged} />
      ) : null}
    </CardSheetFrame>
  );
}

function Ready({
  card,
  onLeave,
  onCard,
  onChanged,
}: {
  card: ProfileCard;
  onLeave: (href: Href) => void;
  onCard: (card: ProfileCard) => void;
  onChanged?: () => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const season = useMemo(() => ({ kind: 'year' as const, year: cyprusYear() }), []);
  const stats = usePlayerSeasonStats(card.profile_id, season);
  const [reporting, setReporting] = useState(false);
  const userId = useAuth().user?.id ?? null;
  const follows = useFollows();
  // S19: the favourite player is free text, so another player's can be reported.
  const canReport = !!card.favourite_player && card.friend_status !== 'self' && !!userId;
  const openProfile = () => onLeave(profileHref(card.profile_id));

  async function sendReport(reason: string): Promise<string | null> {
    if (!userId) return null;
    const { error } = await reportFavouritePlayer(userId, card.profile_id, reason);
    return error ? t('friends.sheet.reportFailed') : null;
  }

  const moreTeams = card.team_count - card.teams.length;
  const name = card.full_name?.trim() || card.username || t('profile.player');

  return (
    <>
      <ProfileHero
        card={card}
        onOpenProfile={openProfile}
        actions={
          <>
            {card.can_follow && userId ? (
              <FollowToggle
                look="hero"
                targetType="player"
                targetId={card.profile_id}
                name={name}
                follows={follows}
                testID="profile-sheet-follow"
              />
            ) : null}
            <FriendActions card={card} onCard={onCard} onChanged={onChanged} onLeave={onLeave} look="hero" />
          </>
        }
      />

      <View style={styles.stack} testID="profile-sheet-season">
        <SectionHeader title={t('friends.sheet.thisSeason')} />
        <PlayerSeasonStatsView
          state={stats.status === 'ready' ? { status: 'ready', stats: stats.stats } : stats}
          pick="year"
          onRetry={stats.reload}
        />
      </View>

      {card.teams.length > 0 ? (
        <View style={styles.stack} testID="profile-sheet-teams">
          <SectionHeader title={t('nav.card.teams')} />
          {card.teams.map((team) => (
            <TeamRow
              key={team.id}
              team={team}
              id={`profile-card-team-${team.id}`}
              onPress={() => onLeave(teamHref(team.id))}
              follow={
                team.can_follow && userId ? (
                  <FollowToggle
                    compact
                    targetType="team"
                    targetId={team.id}
                    name={team.name}
                    follows={follows}
                    testID={`profile-card-team-${team.id}-follow`}
                  />
                ) : null
              }
            />
          ))}
          {moreTeams > 0 ? (
            <View style={styles.morePill}>
              <Text variant="caption" tone="inkMuted">
                {`+${moreTeams}`}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}

      <View style={styles.centre}>
        <Button testID="profile-sheet-full-profile" label={t('friends.sheet.fullProfile')} variant="secondary" onPress={openProfile} />
      </View>

      {canReport ? (
        <>
          <Button
            testID="profile-sheet-report"
            label={t('friends.sheet.report')}
            variant="plain"
            accessibilityHint={t('friends.sheet.reportHint')}
            onPress={() => setReporting(true)}
          />
          <ReportSheet visible={reporting} onClose={() => setReporting(false)} onSend={sendReport} />
        </>
      ) : null}
    </>
  );
}

/** R8: a team as a pill row: its circle, the name (wrapping, never cut) and
 *  a circle chevron. Opens the team once the sheet has gone. R8 core: the
 *  team's city as a grey pill under the name, and Follow before the chevron
 *  (under the name at large text). */
function TeamRow({
  team,
  id,
  onPress,
  follow,
}: {
  team: ProfileCardTeam;
  id: string;
  onPress: () => void;
  follow: ReactNode;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const { large } = useTextScale();
  const { name } = team;
  // N4b-3b: one of Edit profile's four cities shows in the player's language; any other town as written.
  const city = team.city ? cityLabel(team.city) : null;
  return (
    <Pressable
      testID={id}
      accessibilityRole="button"
      accessibilityLabel={city ? t('profileSheet.openTeamWithCity', { name, city }) : t('profileSheet.openTeam', { name })}
      onPress={onPress}
      style={({ pressed }) => [styles.teamRow, pressed && styles.pressed]}>
      <Avatar name={name} size={space.xxl + space.md} />
      <View style={styles.teamText}>
        <Text variant="headline">{name}</Text>
        {city ? (
          <View testID={`${id}-city`} style={styles.cityPill}>
            <Text variant="caption" tone="inkMuted">
              {city}
            </Text>
          </View>
        ) : null}
        {large && follow ? <View testID={`${id}-follow-under`}>{follow}</View> : null}
      </View>
      {!large && follow ? follow : null}
      <View testID={`${id}-chevron`} style={styles.chevron}>
        <IconSymbol name="chevron.right" size={ICON.small} color={colors.ink} />
      </View>
    </Pressable>
  );
}

/** S22: opens a player from any list. Inside a ProfileSheetHost it shows
 *  this sheet; elsewhere it opens the player page. No id (a guest, a pickup
 *  side, a former player) does nothing. */
export type OpenPlayer = (profileId: string | null | undefined) => void;

const OpenPlayerContext = createContext<OpenPlayer | null>(null);

export function useOpenPlayer(): OpenPlayer {
  const host = useContext(OpenPlayerContext);
  return useCallback(
    (profileId) => {
      if (!profileId) return;
      if (host) host(profileId);
      else router.push(profileHref(profileId));
    },
    [host],
  );
}

/** One profile sheet for a whole screen: wrap the screen's content in it. */
export function ProfileSheetHost({ children }: { children: ReactNode }) {
  const [who, setWho] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);
  const open = useCallback<OpenPlayer>((profileId) => {
    if (!profileId) return;
    setWho(profileId);
    setVisible(true);
  }, []);
  const lookup = useMemo(() => (who ? { profileId: who } : null), [who]);

  return (
    <OpenPlayerContext.Provider value={open}>
      {children}
      {/* Mounted from the first tap on, so a screen pays nothing until then. */}
      {lookup ? <ProfileSheet visible={visible} who={lookup} onClose={() => setVisible(false)} /> : null}
    </OpenPlayerContext.Provider>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  stack: { gap: space.md },
  centre: { alignItems: 'center' },
  teamRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: MIN_TOUCH + space.lg,
    paddingVertical: space.sm,
    paddingLeft: space.sm,
    paddingRight: space.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  teamText: { flex: 1, gap: space.xs, alignItems: 'flex-start' },
  // One fact per grey pill (R8 core: the team's city).
  cityPill: {
    backgroundColor: colors.fill,
    borderRadius: radius.pill,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs / 2,
  },
  chevron: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.fill,
  },
  morePill: {
    alignSelf: 'flex-start',
    backgroundColor: colors.fill,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
  },
  pressed: { opacity: 0.8 },
}));
