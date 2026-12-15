// S8 Profile tab, the night panel (Futty Redesign 2, 06 Profile; spec 15
// "Dark top with level, My card and Edit profile"): Share, the avatar (opens
// Edit avatar), name, then @handle, area, position, foot, followers and
// following as pills, the level bar, My card and Edit profile. Account is in
// the shared header's menu (Panos, 2 December). Every number comes from the
// server.
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { FactPill } from '@/components/booking/booking-pills';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { ICON } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { avatarLook } from '@/lib/avatar';
import { useTranslation } from '@/lib/i18n';
import { formatLevel, startingLevelOffered, type PlayerLevel } from '@/lib/match/levels';
import {
  followFacts,
  levelProgress,
  levelRightLabel,
  levelRightSpoken,
  profileFacts,
  type ProfileSummary,
} from '@/lib/match/profile-summary-api';
import type { Loadable } from '@/lib/match/use-match-result';
import { STARTING_LEVEL_ROUTE } from '@/lib/match/use-levels';
import { makeStyles, useTheme } from '@/lib/theme';
import type { Profile } from '@/lib/use-profile';
import { useTextScale } from '@/lib/use-text-scale';

/** The ringed avatar at the top of the panel. */
export const TOP_AVATAR = space.xxl * 3;

export type ProfileTopProps = {
  profile: Profile;
  summary: Loadable<{ summary: ProfileSummary }>;
  level: Loadable<{ level: PlayerLevel | null }>;
  /** Off for a minor or a player without a username (my_player_card's show_qr). */
  canShare: boolean;
  onShare: () => void;
  onMyCard: () => void;
};

function LevelRow({ level, change }: { level: Loadable<{ level: PlayerLevel | null }>; change: number | null }) {
  const styles = useStyles();
  const { t } = useTranslation();
  if (level.status === 'loading') {
    return (
      <View testID="player-level-skeleton" style={styles.levelBlock}>
        <SkeletonText lines={1} />
      </View>
    );
  }
  if (level.status === 'error') return null;

  const value = level.level;
  const offer = startingLevelOffered(value) ? (
    <Button
      label={t('stats.profile.top.setStartingLevel')}
      variant="dark"
      onPress={() => router.push(STARTING_LEVEL_ROUTE)}
      fullWidth
      testID="set-starting-level"
    />
  ) : null;

  if (!value) {
    return (
      <View testID="player-level" style={styles.levelBlock}>
        <Text variant="callout" tone="onNightMuted">
          {t('stats.profile.top.noLevel')}
        </Text>
        {offer}
      </View>
    );
  }

  const shown = formatLevel(value.level);
  const right = levelRightLabel(change);
  return (
    <View testID="player-level" style={styles.levelBlock}>
      <View
        style={styles.levelRow}
        accessible
        accessibilityLabel={t(value.provisional ? 'stats.profile.top.levelProvisionalLabel' : 'stats.profile.top.levelLabel', {
          level: shown,
          right: levelRightSpoken(change),
        })}>
        <View style={styles.levelLeft}>
          <Text variant="headline" tone="onNight" tabular testID="player-level-value">
            {t('profile.level', { level: shown })}
          </Text>
          {value.provisional ? (
            <View style={styles.tag} testID="player-level-provisional">
              <Text variant="caption" tone="onNightMuted">
                {t('stats.profile.top.provisional')}
              </Text>
            </View>
          ) : null}
        </View>
        <Text variant="callout" tone="onNightMuted" tabular testID="player-level-change">
          {right}
        </Text>
      </View>
      <View style={styles.track}>
        <View style={styles.trackBg} />
        <View style={[styles.fill, { width: `${Math.round(levelProgress(value.level) * 100)}%` }]} />
      </View>
      {offer}
    </View>
  );
}

export function ProfileTop({ profile, summary, level, canShare, onShare, onMyCard }: ProfileTopProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const { large } = useTextScale();
  const name = profile.full_name || profile.username || t('profile.player');
  const facts = profileFacts(profile);
  const follows = summary.status === 'ready' ? followFacts(summary.summary) : [];
  const change = summary.status === 'ready' ? summary.summary.levelChangeMonth : null;

  return (
    <View testID="profile-top" style={styles.top}>
      <Pressable
        testID="profile-edit-avatar"
        accessibilityRole="button"
        accessibilityLabel={t('profile.editAvatar')}
        onPress={() => router.push('/edit-avatar')}
        style={({ pressed }) => [styles.avatar, pressed && styles.pressed]}>
        <Avatar name={name} kit={avatarLook(profile)} size={TOP_AVATAR} />
      </Pressable>
      <Text variant="title" tone="onNight" numberOfLines={2} style={styles.name} testID="profile-name">
        {name}
      </Text>
      {facts.length > 0 || !profile.city ? (
        <View style={styles.pills} testID="profile-subtitle">
          {facts.map((fact) => (
            <FactPill key={fact} label={fact} onNight />
          ))}
          {!profile.city ? (
            <Pressable
              testID="profile-add-area"
              accessibilityRole="button"
              accessibilityLabel={t('stats.profile.top.addArea')}
              onPress={() => router.push('/edit-profile')}
              hitSlop={space.sm}
              style={({ pressed }) => pressed && styles.pressed}>
              {/* Bug hunt 15 Dec, bug 21: wraps at 200%, never cut («Πρόσθεσε την περιοχή .»). */}
              <FactPill label={t('stats.profile.top.addArea')} onNight wrap />
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {summary.status === 'ready' ? (
        <View style={styles.pills} testID="profile-follow-line">
          {follows.map((fact) => (
            <FactPill key={fact} label={fact} onNight />
          ))}
        </View>
      ) : summary.status === 'loading' ? (
        <View style={styles.stretch}>
          <SkeletonText lines={1} />
        </View>
      ) : null}

      <LevelRow level={level} change={change} />

      {/* Bug hunt 15 Dec, bug 21: at large text the two stack, each the full
          width, so «Επεξεργασία προφίλ» never breaks mid-word. */}
      <View style={[styles.actions, large && styles.actionsStacked]} testID="profile-actions">
        <View style={large ? undefined : styles.action}>
          <Button label={t('nav.tabs.myCard')} onPress={onMyCard} fullWidth testID="profile-my-card" />
        </View>
        <Pressable
          testID="profile-edit"
          accessibilityRole="button"
          accessibilityLabel={t('nav.titles.editProfile')}
          onPress={() => router.push('/edit-profile')}
          style={({ pressed }) => [!large && styles.action, styles.outline, pressed && styles.pressed]}>
          <Text variant="headline" tone="onNight" style={styles.name}>
            {t('nav.titles.editProfile')}
          </Text>
        </Pressable>
      </View>
      {canShare ? (
        <Pressable
          testID="profile-share"
          accessibilityRole="button"
          accessibilityLabel={t('ui.icons.share')}
          onPress={onShare}
          style={({ pressed }) => [styles.share, pressed && styles.pressed]}>
          <IconSymbol name="square.and.arrow.up" size={ICON.small} color={colors.onNight} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** The green ring around the avatar. */
const RING = 3;

const useStyles = makeStyles(({ colors, hairline }) => ({
  top: {
    backgroundColor: colors.night,
    borderRadius: radius.hero,
    padding: space.xl,
    gap: space.md,
    alignItems: 'center',
  },
  share: {
    position: 'absolute',
    top: space.lg,
    right: space.lg,
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    backgroundColor: colors.onNightPill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatar: { borderRadius: radius.pill, borderWidth: RING, borderColor: colors.green },
  name: { textAlign: 'center' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm },
  stretch: { alignSelf: 'stretch' },
  levelBlock: { alignSelf: 'stretch', gap: space.sm },
  levelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  levelLeft: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  tag: {
    borderRadius: radius.pill,
    borderWidth: hairline,
    borderColor: colors.onNightMuted,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs / 2,
  },
  track: { height: space.sm, borderRadius: radius.pill, overflow: 'hidden' },
  trackBg: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.onNightMuted, opacity: 0.3 },
  fill: { height: '100%', borderRadius: radius.pill, backgroundColor: colors.green },
  actions: { alignSelf: 'stretch', flexDirection: 'row', gap: space.sm },
  actionsStacked: { flexDirection: 'column' },
  action: { flex: 1 },
  outline: {
    minHeight: controlSize.pill.md,
    borderRadius: radius.pill,
    backgroundColor: colors.onNightPill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.sm,
  },
  pressed: { opacity: 0.8 },
}));
