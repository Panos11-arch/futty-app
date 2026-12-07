// S7b: one item in the founders' queue: the content, its reports and what
// was done before, then an action with a required reason (logged with who and
// when; remove, warn, suspend and ban send the player the statement of
// reasons). Suspend needs an end date.
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PostPhotos } from '@/components/community/post-photos';
import { Banner } from '@/components/ui/banner';
import { Card } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { ListRow } from '@/components/ui/list-row';
import { SectionHeader } from '@/components/ui/section-header';
import { SkeletonText } from '@/components/ui/skeleton';
import { StickyActionBar } from '@/components/ui/sticky-action-bar';
import { Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import { space } from '@/constants/futty-theme';
import { haptic } from '@/lib/haptics';
import { useIsAppAdmin } from '@/lib/match/use-tournament';
import {
  ACTION_LABEL,
  REASON_HINT,
  actionsFor,
  adminModerate,
  fetchModerationItem,
  queueItemTitle,
  type ModerationAction,
  type ModerationItem,
} from '@/lib/posts/moderation-admin';
import { makeStyles } from '@/lib/theme';

const when = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Nicosia',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Nicosia', weekday: 'short', day: 'numeric', month: 'short' });

/** The end of a suspension: the picked day, at the time it is now. */
export function suspensionEnd(picked: Date, now: Date = new Date()): string {
  const end = new Date(picked);
  end.setHours(now.getHours(), now.getMinutes(), 0, 0);
  return end.toISOString();
}

function EndDate({ value, onChange }: { value: Date | null; onChange: (d: Date) => void }) {
  const [showIOS, setShowIOS] = useState(false);
  const tomorrow = new Date(Date.now() + 86_400_000);
  function open() {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: value ?? tomorrow,
        mode: 'date',
        minimumDate: tomorrow,
        onChange: (event, picked) => {
          if (event.type === 'set' && picked) onChange(picked);
        },
      });
    } else setShowIOS((v) => !v);
  }
  return (
    <Card padded={false}>
      <ListRow
        testID="moderation-until"
        title="Ends"
        subtitle={value ? day.format(value) : 'Pick a date'}
        leading={{ icon: 'clock.fill' }}
        onPress={open}
      />
      {Platform.OS === 'ios' && showIOS ? (
        <DateTimePicker
          testID="moderation-until-picker"
          value={value ?? tomorrow}
          mode="date"
          display="inline"
          minimumDate={tomorrow}
          onChange={(event, picked) => {
            if (event.type === 'set' && picked) {
              onChange(picked);
              setShowIOS(false);
            }
          }}
        />
      ) : null}
    </Card>
  );
}

function Content({ item, kind }: { item: ModerationItem; kind: string }) {
  const styles = useStyles();
  const text =
    (item.post?.body as string | null | undefined) ??
    (item.comment?.body as string | undefined) ??
    (item.review?.comment as string | null | undefined) ??
    (item.reply?.body as string | undefined) ??
    (typeof item.flag?.details?.text === 'string' ? (item.flag.details.text as string) : null);
  const photos = (item.post?.photoPaths as string[] | undefined) ?? [];
  const flagPath = typeof item.flag?.details?.path === 'string' ? [item.flag.details.path as string] : [];
  return (
    <Card style={styles.gap} testID="moderation-content">
      <Text variant="headline">{queueItemTitle({ target_kind: kind, source: (item.flag?.kind as string) ?? 'report' })}</Text>
      {item.review?.venueName || item.reply?.venueName ? (
        <Text variant="callout" tone="inkMuted" testID="moderation-venue">
          {item.review?.venueName ?? item.reply?.venueName}
        </Text>
      ) : null}
      {typeof item.review?.stars === 'number' ? (
        <View style={styles.gap} testID="moderation-review-stars">
          <Text variant="caption" tone="inkMuted">
            Stars
          </Text>
          <Text variant="callout" tabular>
            {String(item.review.stars)}
          </Text>
        </View>
      ) : null}
      {text ? <Text variant="body">{text}</Text> : null}
      {item.reply?.reviewComment ? (
        <View style={styles.gap} testID="moderation-reply-review">
          <Text variant="caption" tone="inkMuted">
            In reply to
          </Text>
          <Text variant="callout" tone="inkMuted">
            {item.reply.reviewComment}
          </Text>
        </View>
      ) : null}
      {photos.length + flagPath.length > 0 ? <PostPhotos paths={[...photos, ...flagPath]} testID="moderation-photos" /> : null}
      {kind === 'flag' && item.flag?.details && !text ? (
        <Text variant="callout" tone="inkMuted">
          {Object.entries(item.flag.details)
            .map(([k, v]) => `${k}: ${String(v)}`)
            .join(' · ')}
        </Text>
      ) : null}
    </Card>
  );
}

export default function ModerationItemScreen() {
  const styles = useStyles();
  const { kind = '', id = '' } = useLocalSearchParams<{ kind: string; id: string }>();
  const { admin } = useIsAppAdmin();
  const [state, setState] = useState<{ status: 'loading' | 'error' } | { status: 'ready'; item: ModerationItem }>({
    status: 'loading',
  });
  const [action, setAction] = useState<ModerationAction | null>(null);
  const [reason, setReason] = useState('');
  const [until, setUntil] = useState<Date | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    const { data } = await fetchModerationItem(kind, id);
    setState(data ? { status: 'ready', item: data } : { status: 'error' });
  }, [kind, id]);

  useEffect(() => {
    if (admin) load();
  }, [admin, load]);

  if (!admin) {
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']} testID="moderation-item-none">
        <Stack.Screen options={{ title: 'Review' }} />
      </SafeAreaView>
    );
  }

  const item = state.status === 'ready' ? state.item : null;
  const subjectId =
    (item?.post?.author_id as string | undefined) ??
    (item?.comment?.author_id as string | undefined) ??
    (item?.flag?.profile_id as string | undefined) ??
    (item?.review?.profile_id as string | undefined) ??
    (item?.reply?.written_by as string | undefined) ??
    null;
  const ready = !!action && !!reason.trim() && (action !== 'suspend' || !!until);

  async function act() {
    if (!action || busy) return;
    setBusy(true);
    setError(null);
    const { error: refused } = await adminModerate({
      kind,
      id,
      subjectId,
      action,
      reason,
      until: action === 'suspend' && until ? suspensionEnd(until) : null,
    });
    setBusy(false);
    if (refused) {
      setError(refused);
      haptic.error();
      return;
    }
    haptic.success();
    if (router.canGoBack()) router.back();
  }

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']} testID="moderation-item">
      <Stack.Screen options={{ title: 'Review' }} />
      {state.status === 'loading' ? (
        <View style={styles.content} testID="moderation-item-skeleton">
          <Card>
            <SkeletonText lines={4} />
          </Card>
        </View>
      ) : state.status === 'error' || !item ? (
        <View style={styles.content}>
          <Banner tone="danger" message="Couldn't load this item." action={{ label: 'Try again', onPress: load }} />
        </View>
      ) : (
        <>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <Content item={item} kind={kind} />

            {item.reports.length > 0 ? (
              <>
                <SectionHeader title="Reports" />
                <Card padded={false}>
                  {item.reports.map((r) => (
                    <ListRow
                      key={r.id}
                      testID={`moderation-report-${r.id}`}
                      title={r.reason}
                      subtitle={`${r.urgent ? 'Urgent · ' : ''}${when.format(new Date(r.createdAt))}`}
                    />
                  ))}
                </Card>
              </>
            ) : null}

            {item.actions.length > 0 ? (
              <>
                <SectionHeader title="History" />
                <Card padded={false}>
                  {item.actions.map((a, i) => (
                    <ListRow
                      key={`${a.createdAt}-${i}`}
                      testID={`moderation-history-${i}`}
                      title={`${ACTION_LABEL[a.action as ModerationAction] ?? a.action}: ${a.reason}`}
                      subtitle={[when.format(new Date(a.createdAt)), a.until ? `until ${when.format(new Date(a.until))}` : null]
                        .filter(Boolean)
                        .join(' · ')}
                    />
                  ))}
                </Card>
              </>
            ) : null}

            <SectionHeader title="Action" />
            <View style={styles.chips} accessibilityRole="radiogroup">
              {actionsFor(kind).map((a) => (
                <Chip
                  key={a}
                  testID={`moderation-action-${a}`}
                  label={ACTION_LABEL[a]}
                  selected={action === a}
                  onPress={() => setAction(a)}
                />
              ))}
            </View>
            {action === 'suspend' ? <EndDate value={until} onChange={setUntil} /> : null}
            <TextField
              testID="moderation-reason"
              label="Reason"
              value={reason}
              onChangeText={setReason}
              multiline
              helper={REASON_HINT}
            />
            {error ? (
              <Text variant="callout" tone="danger" accessibilityLiveRegion="polite" testID="moderation-error">
                {error}
              </Text>
            ) : null}
          </ScrollView>
          <StickyActionBar
            actionLabel={action ? ACTION_LABEL[action] : 'Pick an action'}
            onPress={act}
            loading={busy}
            disabled={!ready}
            actionTestID="moderation-submit"
          />
        </>
      )}
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { gap: space.md, padding: space.lg, paddingBottom: space.xxl },
  gap: { gap: space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
}));
