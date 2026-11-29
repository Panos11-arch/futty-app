// S7b: the founders' queue (admins only: Account → Moderation; every call is
// checked on the server). Reported, auto-hidden and flagged items, urgent
// first then oldest, each with its age; anything over 12 hours is
// highlighted, because we act within 24.
import { router, Stack } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Banner } from '@/components/ui/banner';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { useIsAppAdmin } from '@/lib/match/use-tournament';
import { moderationItemHref } from '@/lib/posts/links';
import { ageLabel, fetchModerationQueue, queueItemTitle, type QueueItem } from '@/lib/posts/moderation-admin';
import { makeStyles } from '@/lib/theme';

type State = { status: 'loading' } | { status: 'error' } | { status: 'ready'; items: QueueItem[] };

export function useModerationQueue(enabled: boolean) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const requestId = useRef(0);
  const load = useCallback(async () => {
    const id = ++requestId.current;
    const { data } = await fetchModerationQueue();
    if (id !== requestId.current) return;
    setState(data ? { status: 'ready', items: data } : { status: 'error' });
  }, []);
  useEffect(() => {
    if (enabled) load();
    return () => {
      requestId.current += 1;
    };
  }, [enabled, load]);
  return { state, load };
}

function Tag({ label, danger }: { label: string; danger?: boolean }) {
  const styles = useStyles();
  return (
    <View style={[styles.tag, danger ? styles.tagDanger : styles.tagNeutral]}>
      <Text variant="caption" tone={danger ? 'danger' : 'inkMuted'}>
        {label}
      </Text>
    </View>
  );
}

function QueueRow({ item }: { item: QueueItem }) {
  const styles = useStyles();
  const title = queueItemTitle(item);
  const age = ageLabel(item.age_hours);
  const reports = item.report_count === 1 ? '1 report' : `${item.report_count} reports`;
  const meta = [item.subject_name, item.report_count > 0 ? reports : null, age].filter(Boolean).join(' · ');
  return (
    <Card
      testID={`moderation-queue-row-${item.target_id}`}
      style={[styles.row, item.over_12h && styles.late]}
      onPress={() => router.push(moderationItemHref(item.target_kind, item.target_id))}
      accessibilityLabel={`${item.urgent ? 'Urgent. ' : ''}${title}. ${meta}${item.over_12h ? '. Over 12 h' : ''}`}>
      <View style={styles.top}>
        <Text variant="headline" style={styles.flex}>
          {title}
        </Text>
        {item.urgent ? <Tag label="Urgent" danger /> : null}
        {item.hidden ? <Tag label="Hidden" /> : null}
      </View>
      {item.preview ? (
        <Text variant="body" numberOfLines={2}>
          {item.preview}
        </Text>
      ) : null}
      <Text variant="caption" tone={item.over_12h ? 'warning' : 'inkMuted'} testID={`moderation-queue-age-${item.target_id}`}>
        {meta}
      </Text>
    </Card>
  );
}

export default function ModerationQueueScreen() {
  const styles = useStyles();
  const { admin } = useIsAppAdmin();
  const { state, load } = useModerationQueue(admin);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  // Not an admin: nothing here (the server refuses every call anyway).
  if (!admin) {
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']} testID="moderation-queue-none">
        <Stack.Screen options={{ title: 'Moderation' }} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']} testID="moderation-queue">
      <Stack.Screen options={{ title: 'Moderation' }} />
      {state.status === 'loading' ? (
        <View style={styles.content} testID="moderation-queue-skeleton">
          <Card>
            <SkeletonText lines={3} />
          </Card>
          <Card>
            <SkeletonText lines={3} />
          </Card>
        </View>
      ) : state.status === 'error' ? (
        <View style={styles.content}>
          <Banner tone="danger" message="Couldn't load the queue." action={{ label: 'Try again', onPress: load }} />
        </View>
      ) : (
        <FlatList
          testID="moderation-queue-list"
          data={state.items}
          keyExtractor={(i) => `${i.target_kind}:${i.target_id}`}
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
          renderItem={({ item }) => <QueueRow item={item} />}
          ListEmptyComponent={<EmptyState icon="checkmark.circle.fill" message="Nothing to review." />}
        />
      )}
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { gap: space.md, padding: space.lg, paddingBottom: space.xxl },
  row: { gap: space.xs },
  late: { borderColor: colors.warning, backgroundColor: colors.warningLight },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  flex: { flex: 1 },
  tag: { paddingHorizontal: space.sm, paddingVertical: space.xs, borderRadius: radius.pill },
  tagDanger: { backgroundColor: colors.dangerLight },
  tagNeutral: { backgroundColor: colors.canvas },
}));
