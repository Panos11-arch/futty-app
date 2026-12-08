// S21: a dream team, read-only: yours or someone else's (from their
// Profile, or the futty.app/p/<username>/dream/<n> link). Tapping a player
// shows their name, nationality, position and years active. The owner gets
// Edit (the main action) and Share: the team as an image, with the link for
// an adult; a minor shares the image only (A5, decided 28 November).
import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { SkeletonBlock } from '@/components/ui/skeleton';
import { StickyActionBar } from '@/components/ui/sticky-action-bar';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { shareDreamTeam } from '@/lib/dream-team-share';
import {
  type DreamFormat,
  dreamTeamLink,
  type Footballer,
  formatTitle,
  lineupFromPlayers,
} from '@/lib/dream-teams';
import { useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';
import { type DreamOwner, useDreamTeam } from '@/lib/use-dream-team';

import { DreamBoard } from './dream-board';
import { FootballerSheet } from './footballer-sheet';

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

function back() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

export function DreamTeamView({ owner, format }: { owner: DreamOwner; format: DreamFormat | null }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors, type } = useTheme();
  const team = useDreamTeam(owner, format);
  const [shown, setShown] = useState<Footballer | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const capture = useRef<View>(null);
  const { reload } = team;

  // Back from Edit: show what was saved.
  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  }, [reload]);

  const ready = team.status === 'ready' ? team.team : null;
  const title = format && ready ? formatTitle(format, ready.mine ? null : firstName(ready.ownerName)) : t('games.dream.title');
  const lineup = ready ? lineupFromPlayers(ready.players) : {};
  const hasBench = ready ? ready.players.some((p) => p.slot.startsWith('B')) : false;
  const built = format !== null && ready !== null && ready.formation !== null;

  const edit = () => format && router.push({ pathname: '/dream-team/edit/[format]', params: { format: String(format), from: 'view' } });

  const share = async () => {
    if (!ready || !format) return;
    setSharing(true);
    setShareError(null);
    const link = ready.canShareLink && ready.ownerUsername ? dreamTeamLink(ready.ownerUsername, format) : null;
    const result = await shareDreamTeam(capture, link);
    setSharing(false);
    if (result.status === 'error') setShareError(result.message);
  };

  return (
    <View style={styles.screen} testID="dream-team-view">
      <Stack.Screen
        options={{
          title,
          headerShown: true,
          headerStyle: { backgroundColor: colors.canvas },
          headerTintColor: colors.ink,
          headerTitleStyle: { fontFamily: type.headline.fontFamily, color: colors.ink },
          headerBackButtonDisplayMode: 'minimal',
        }}
      />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        {team.status === 'loading' ? (
          <View testID="dream-team-view-skeleton">
            <SkeletonBlock width="100%" height={space.xxl * 12} />
          </View>
        ) : team.status === 'error' ? (
          <Banner tone="danger" message={team.message} action={{ label: t('games.tryAgain'), onPress: reload }} />
        ) : team.status === 'missing' || format === null ? (
          <EmptyState icon="person.fill" message={t('games.dream.notFound')} action={{ label: t('games.dream.goBack'), onPress: back }} />
        ) : !built ? (
          ready?.mine ? (
            <EmptyState icon="tshirt.fill" message={t('games.dream.noTeam')} action={{ label: t('games.dream.build'), onPress: edit }} />
          ) : (
            <EmptyState icon="tshirt.fill" message={t('games.dream.noTeam')} action={{ label: t('games.dream.goBack'), onPress: back }} />
          )
        ) : (
          <>
            {/* What Share captures: the title and the pitch. */}
            <View ref={capture} collapsable={false} style={styles.capture} testID="dream-team-capture">
              <Text variant="title" tone="onNight">
                {title}
              </Text>
              <DreamBoard
                format={format!}
                formation={ready!.formation}
                lineup={lineup}
                showBench={hasBench}
                onPressSlot={(slot) => {
                  const f = lineup[slot];
                  if (f) setShown(f);
                }}
              />
            </View>
            {shareError ? <Banner tone="danger" message={shareError} /> : null}
            {ready!.mine ? (
              <Button
                label={t('ui.icons.share')}
                variant="secondary"
                icon="square.and.arrow.up"
                loading={sharing}
                onPress={share}
                testID="dream-team-share"
              />
            ) : null}
          </>
        )}
      </ScrollView>
      {built && ready?.mine ? <StickyActionBar actionLabel={t('games.dream.edit')} onPress={edit} actionTestID="dream-team-edit" /> : null}
      <FootballerSheet footballer={shown} onClose={() => setShown(null)} />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl },
  capture: { gap: space.md, padding: space.md, backgroundColor: colors.night, borderRadius: radius.card },
}));
