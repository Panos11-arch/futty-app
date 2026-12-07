// E1 decisions 5-7 (image 20, phone 3): Invite players. The captain shares
// his team link (the same futty.app/i link and share sheet as every Futty
// invite: Copy, Instagram, WhatsApp, Messages, More), sees "[n] invites left"
// and how many joined and wait, and invites friends from Futty: Invite,
// Invited, or In a team (already in an EFEK team: no button). Players and
// open invites count against the 18; at 18 invites close. Done opens the team.
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTextScale } from '@/components/games/use-text-scale';
import { EfekHeader } from '@/components/match/efek-header';
import { EfekRow, EndPill } from '@/components/match/efek-row';
import { Avatar } from '@/components/ui/avatar';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { IconButton } from '@/components/ui/icon-button';
import type { IconSymbolName } from '@/components/ui/icon-symbol';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import {
  describeEfekError,
  efekTeamHref,
  efekTeamLink,
  inviteToEfekTeam,
  invitesLeft,
  shareEfekLink,
  type EfekFriend,
  type ShareTarget,
} from '@/lib/match/efek-api';
import { useEfekFriends, useEfekTeam } from '@/lib/match/use-efek';
import { makeStyles } from '@/lib/theme';

const TARGETS: { target: Exclude<ShareTarget, 'copy'>; icon: IconSymbolName }[] = [
  { target: 'instagram', icon: 'camera.fill' },
  { target: 'whatsapp', icon: 'bubble.left.fill' },
  { target: 'messages', icon: 'bubble.left' },
  { target: 'more', icon: 'ellipsis' },
];

export default function EfekInviteScreen() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const { large } = useTextScale();
  const { teamId = '' } = useLocalSearchParams<{ teamId?: string }>();
  const team = useEfekTeam(teamId);
  const friends = useEfekFriends(teamId);
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const page = team.state.status === 'ready' ? team.state.data : null;
  const left = page ? invitesLeft(page) : 0;

  useEffect(() => {
    if (!page?.isCaptain) return;
    let live = true;
    void efekTeamLink(teamId).then((r) => {
      if (live && 'url' in r) setUrl(r.url);
    });
    return () => {
      live = false;
    };
  }, [teamId, page?.isCaptain]);

  const invite = useCallback(
    async (friend: EfekFriend) => {
      if (busyId) return;
      setBusyId(friend.id);
      setError(null);
      const r = await inviteToEfekTeam(teamId, friend.id);
      setBusyId(null);
      if ('error' in r) {
        haptic.error();
        setError(describeEfekError(r.error));
      } else {
        haptic.success();
      }
      team.reload();
      friends.reload();
    },
    [busyId, teamId, team, friends],
  );

  const done = () => router.replace(efekTeamHref(teamId));

  return (
    <View style={styles.screen} testID="efek-invite-screen">
      <EfekHeader title={t('efek.inviteTitle')} testID="efek-invite-header" />
      <ScrollView contentContainerStyle={styles.content}>
        {team.state.status === 'loading' ? (
          <Card testID="efek-invite-loading">
            <SkeletonText lines={5} />
          </Card>
        ) : team.state.status === 'error' || !page ? (
          <Banner
            tone="danger"
            message={t('efek.teamLoadFailed')}
            action={{ label: t('efek.tryAgain'), onPress: team.reload }}
          />
        ) : !page.isCaptain ? (
          <Banner tone="info" message={t('efek.errors.not_captain')} />
        ) : (
          <>
            <Card style={styles.card} testID="efek-invite-share">
              <View style={[styles.titleRow, large && styles.stack]}>
                <Text variant="headline" accessibilityRole="header" style={styles.grow}>
                  {t('efek.shareTitle')}
                </Text>
                <Text variant="caption" tone="inkMuted" testID="efek-invite-left">
                  {left > 0 ? t('efek.invitesLeft', { count: left }) : t('efek.noMoreInvites')}
                </Text>
              </View>
              {left > 0 ? (
                <>
                  <View style={[styles.link, large && styles.stack]}>
                    <Text variant="callout" style={styles.grow} testID="efek-invite-url" selectable>
                      {url ?? ' '}
                    </Text>
                    <Button
                      testID="efek-invite-copy"
                      label={t('efek.copy')}
                      size="sm"
                      variant="dark"
                      disabled={!url}
                      onPress={() => {
                        if (!url) return;
                        void shareEfekLink('copy', page.team.name, url);
                        setCopied(true);
                      }}
                    />
                  </View>
                  <Text variant="caption" tone="inkMuted" accessibilityLiveRegion="polite" testID="efek-invite-copied">
                    {copied ? t('efek.copied') : ' '}
                  </Text>
                  <View style={styles.targets}>
                    {TARGETS.map(({ target, icon }) => (
                      <View key={target} style={styles.target}>
                        <IconButton
                          testID={`efek-invite-share-${target}`}
                          icon={icon}
                          variant="night"
                          circle="quick"
                          accessibilityLabel={t(`efek.${target}`)}
                          disabled={!url}
                          onPress={() => url && void shareEfekLink(target, page.team.name, url)}
                        />
                        <Text variant="caption" tone="inkMuted" style={styles.center}>
                          {t(`efek.${target}`)}
                        </Text>
                      </View>
                    ))}
                  </View>
                </>
              ) : null}
            </Card>

            <Card style={styles.card} testID="efek-invite-counts">
              <View style={styles.pills}>
                <EndPill label={t('efek.joined', { count: page.accepted })} testID="efek-invite-joined" />
                <EndPill label={t('efek.waiting', { count: page.waiting })} testID="efek-invite-waiting" />
              </View>
              <Text variant="callout" tone="inkMuted">
                {t('efek.atMost', { most: page.maxPlayers - 1 })}
              </Text>
            </Card>

            <Card style={styles.card} testID="efek-invite-friends">
              <View style={[styles.titleRow, large && styles.stack]}>
                <Text variant="headline" accessibilityRole="header" style={styles.grow}>
                  {t('efek.fromFutty')}
                </Text>
                <Text variant="caption" tone="inkMuted">
                  {t('efek.friends')}
                </Text>
              </View>
              {error ? (
                <Text variant="callout" tone="danger" accessibilityLiveRegion="polite" testID="efek-invite-error">
                  {error}
                </Text>
              ) : null}
              {friends.state.status === 'loading' ? (
                <SkeletonText lines={3} />
              ) : friends.state.status === 'error' ? (
                <Banner
                  tone="danger"
                  message={t('efek.teamLoadFailed')}
                  action={{ label: t('efek.tryAgain'), onPress: friends.reload }}
                />
              ) : friends.state.data.length === 0 ? (
                <Text variant="callout" tone="inkMuted" testID="efek-invite-no-friends">
                  {t('efek.noFriends')}
                </Text>
              ) : (
                friends.state.data.map((friend) => (
                  <EfekRow
                    key={friend.id}
                    testID={`efek-friend-${friend.id}`}
                    leading={<Avatar name={friend.name} size={controlSize.circle.md} />}
                    title={friend.name}
                    subtitle={friend.username ? `@${friend.username}` : null}
                    end={
                      friend.state === 'in_team' ? (
                        <EndPill label={t('efek.inATeam')} tone="danger" testID={`efek-friend-${friend.id}-in-team`} />
                      ) : friend.state === 'invited' ? (
                        <EndPill label={t('efek.invited')} testID={`efek-friend-${friend.id}-invited`} />
                      ) : (
                        <Button
                          testID={`efek-friend-${friend.id}-invite`}
                          label={t('efek.invite')}
                          accessibilityLabel={t('efek.inviteName', { name: friend.name })}
                          size="sm"
                          variant="secondary"
                          loading={busyId === friend.id}
                          disabled={!!busyId || left === 0}
                          onPress={() => void invite(friend)}
                        />
                      )
                    }
                  />
                ))
              )}
            </Card>
          </>
        )}
      </ScrollView>
      <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, space.lg) }]}>
        <Button testID="efek-invite-done" label={t('efek.done')} size="lg" variant="dark" fullWidth onPress={done} />
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: space.lg, gap: space.md, paddingBottom: space.xxl },
  card: { gap: space.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  stack: { flexDirection: 'column', alignItems: 'flex-start' },
  grow: { flexShrink: 1, flexGrow: 1 },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    backgroundColor: colors.fill,
    borderRadius: radius.pill,
    paddingLeft: space.lg,
    paddingRight: space.xs,
    paddingVertical: space.xs,
  },
  targets: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: space.sm },
  target: { alignItems: 'center', gap: space.xs, minWidth: 64 },
  center: { textAlign: 'center' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  bar: { paddingHorizontal: space.lg, paddingTop: space.sm, backgroundColor: colors.canvas },
}));
