// E1 decisions 8 and 10 (image 20, phones 4 and 8): the team page, for its
// captain and players only (the server says not_found to anyone else). One
// night hero: "You have successfully signed up" (a player: "You joined
// [team]", my call), the "EFEK tournament coming soon" pill, the bar "[n] of
// 18 accepted" and "[n] more to reach 11"; at 18 "Team completed" and "No
// more invites". Then the players under the team name (Captain, Accepted,
// Remove for the captain, after a confirmation), "[n] invites waiting",
// Invite players for the captain and Leave team for a player.
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EfekHeader } from '@/components/match/efek-header';
import { EfekRow, EndPill } from '@/components/match/efek-row';
import { Avatar } from '@/components/ui/avatar';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ICON } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Sheet } from '@/components/ui/sheet';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import {
  acceptedShare,
  describeEfekError,
  efekInviteHref,
  leaveEfekTeam,
  moreToReach,
  removeEfekPlayer,
  type EfekPlayer,
} from '@/lib/match/efek-api';
import { useEfekTeam } from '@/lib/match/use-efek';
import { makeStyles, useTheme } from '@/lib/theme';

type Confirm = { kind: 'remove'; player: EfekPlayer } | { kind: 'leave' } | null;

export default function EfekTeamScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const { teamId = '' } = useLocalSearchParams<{ teamId?: string }>();
  const team = useEfekTeam(teamId);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // After leaving: back to Leagues once the sheet has gone (one Modal at a time).
  const [left, setLeft] = useState(false);

  const page = team.state.status === 'ready' ? team.state.data : null;
  const nameOf = (p: EfekPlayer) => p.name ?? t('efek.player');

  async function confirmed() {
    if (!confirm || busy) return;
    setBusy(true);
    setError(null);
    const r = confirm.kind === 'remove' ? await removeEfekPlayer(teamId, confirm.player.id) : await leaveEfekTeam(teamId);
    setBusy(false);
    if ('error' in r) {
      haptic.error();
      setError(describeEfekError(r.error));
      return;
    }
    haptic.success();
    setConfirm(null);
    // A player who left can't read the page any more: Leagues opens once the sheet has gone.
    if (confirm.kind === 'leave') setLeft(true);
    else team.reload();
  }

  const sheetTitle =
    confirm?.kind === 'remove'
      ? t('efek.removeTitle', { name: nameOf(confirm.player) })
      : page
        ? t('efek.leaveTitle', { team: page.team.name })
        : '';

  return (
    <View style={styles.screen} testID="efek-team-screen">
      <EfekHeader title={page?.team.name ?? ''} testID="efek-team-header" />
      <ScrollView contentContainerStyle={styles.content}>
        {team.state.status === 'loading' ? (
          <Card testID="efek-team-loading">
            <SkeletonText lines={6} />
          </Card>
        ) : team.state.status === 'error' || !page ? (
          <Banner
            tone="danger"
            message={
              team.state.status === 'error' && team.state.error === 'not_found'
                ? t('efek.errors.not_found')
                : t('efek.teamLoadFailed')
            }
            action={{ label: t('efek.tryAgain'), onPress: team.reload }}
          />
        ) : (
          <>
            <View style={styles.hero} testID="efek-team-hero">
              <View style={styles.tick} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                <IconSymbol name="checkmark" size={ICON.regular} color={colors.greenInk} />
              </View>
              <Text variant="title" tone="onNight" accessibilityRole="header" style={styles.center} testID="efek-team-hero-title">
                {page.complete
                  ? t('efek.teamCompleted')
                  : page.isCaptain
                    ? t('efek.signedUp')
                    : t('efek.youJoined', { team: page.team.name })}
              </Text>
              {page.tournament.comingSoon ? (
                <View style={styles.greenPill}>
                  <Text variant="caption" style={styles.onGreen}>
                    {t('efek.comingSoonPill')}
                  </Text>
                </View>
              ) : null}
              <View
                style={styles.track}
                accessible
                accessibilityRole="progressbar"
                accessibilityLabel={t('efek.acceptedOf', { accepted: page.accepted, max: page.maxPlayers })}
                accessibilityValue={{ min: 0, max: page.maxPlayers, now: page.accepted }}
                testID="efek-team-progress">
                <View style={[styles.fill, { width: `${acceptedShare(page) * 100}%` }]} />
              </View>
              <View style={styles.barLabels}>
                <Text variant="caption" tone="onNightMuted" testID="efek-team-accepted">
                  {t('efek.acceptedOf', { accepted: page.accepted, max: page.maxPlayers })}
                </Text>
                <Text variant="caption" tone="onNightMuted" testID="efek-team-more">
                  {page.complete
                    ? t('efek.noMoreInvites')
                    : moreToReach(page) > 0
                      ? t('efek.moreToReach', { count: moreToReach(page), min: page.minPlayers })
                      : ' '}
                </Text>
              </View>
            </View>

            <Card style={styles.card} testID="efek-team-players">
              <View style={styles.titleRow}>
                <Text variant="headline" accessibilityRole="header" style={styles.grow}>
                  {page.team.name}
                </Text>
                <Text variant="caption" tone="inkMuted">
                  {t('efek.playersCount', { count: page.accepted })}
                </Text>
              </View>
              {page.players.map((p) => (
                <EfekRow
                  key={p.id}
                  testID={`efek-player-${p.id}`}
                  leading={<Avatar name={nameOf(p)} size={controlSize.circle.md} />}
                  title={nameOf(p)}
                  end={
                    p.isCaptain ? (
                      <EndPill label={t('efek.captain')} tone="onNight" testID={`efek-player-${p.id}-captain`} />
                    ) : page.isCaptain ? (
                      <Button
                        testID={`efek-player-${p.id}-remove`}
                        label={t('efek.remove')}
                        accessibilityLabel={t('efek.removeName', { name: nameOf(p) })}
                        size="sm"
                        variant="secondary"
                        onPress={() => {
                          setError(null);
                          setConfirm({ kind: 'remove', player: p });
                        }}
                      />
                    ) : (
                      <EndPill label={t('efek.accepted')} tone="positive" testID={`efek-player-${p.id}-accepted`} />
                    )
                  }
                />
              ))}
              {page.waiting > 0 ? (
                <EfekRow
                  testID="efek-team-waiting"
                  leading={
                    <View style={styles.waitingCircle}>
                      <IconSymbol name="clock.fill" size={ICON.small} color={colors.inkMuted} />
                    </View>
                  }
                  title={t('efek.invitesWaiting', { count: page.waiting })}
                  end={<EndPill label={t('efek.invited')} />}
                />
              ) : null}
            </Card>
          </>
        )}
      </ScrollView>
      {page && !left ? (
        <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, space.lg) }]}>
          {page.isCaptain ? (
            page.complete ? null : (
              <Button
                testID="efek-team-invite"
                label={t('efek.invitePlayers')}
                size="lg"
                fullWidth
                onPress={() => router.push(efekInviteHref(teamId))}
              />
            )
          ) : (
            <Button
              testID="efek-team-leave"
              label={t('efek.leave')}
              size="lg"
              variant="secondary"
              fullWidth
              onPress={() => {
                setError(null);
                setConfirm({ kind: 'leave' });
              }}
            />
          )}
        </View>
      ) : null}
      <Sheet
        visible={!!confirm}
        title={sheetTitle}
        onClose={() => setConfirm(null)}
        onDismissed={() => {
          if (left) router.replace('/leagues');
        }}>
        <View style={styles.sheet} testID="efek-team-confirm">
          <Text variant="body" tone="inkMuted">
            {confirm?.kind === 'remove' ? t('efek.removeBody') : t('efek.leaveBody')}
          </Text>
          {error ? (
            <Text variant="callout" tone="danger" accessibilityLiveRegion="polite" testID="efek-team-confirm-error">
              {error}
            </Text>
          ) : null}
          <Button
            testID="efek-team-confirm-yes"
            label={confirm?.kind === 'remove' ? t('efek.remove') : t('efek.leave')}
            variant="destructive"
            size="lg"
            fullWidth
            loading={busy}
            onPress={() => void confirmed()}
          />
          <Button
            testID="efek-team-confirm-cancel"
            label={t('efek.cancel')}
            variant="secondary"
            fullWidth
            disabled={busy}
            onPress={() => setConfirm(null)}
          />
        </View>
      </Sheet>
    </View>
  );
}

const TICK = controlSize.circle.quick;

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: space.lg, gap: space.md, paddingBottom: space.xxl },
  hero: { backgroundColor: colors.night, borderRadius: radius.hero, padding: space.lg, gap: space.md, alignItems: 'center' },
  tick: {
    width: TICK,
    height: TICK,
    borderRadius: radius.pill,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: { textAlign: 'center' },
  greenPill: { backgroundColor: colors.green, borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: space.xs },
  onGreen: { color: colors.greenInk },
  track: { alignSelf: 'stretch', height: space.sm, borderRadius: radius.pill, backgroundColor: colors.onNightPill, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: colors.green, borderRadius: radius.pill },
  barLabels: { alignSelf: 'stretch', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: space.sm },
  card: { gap: space.xs },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  grow: { flexShrink: 1, flexGrow: 1 },
  waitingCircle: {
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bar: { paddingHorizontal: space.lg, paddingTop: space.sm, backgroundColor: colors.canvas },
  sheet: { gap: space.md },
}));
