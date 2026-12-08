// S7b: New post. Text (up to 1000 characters), up to 4 photos (Take photo,
// Choose photo) or a result from the player's own confirmed matches, and
// "Who can see this". What's offered is the server's (my_post_defaults):
// under-18s get no photo buttons and no My city. Guidelines first; then the
// photos are resized, stripped and uploaded, and community-post checks and
// publishes. Each refusal is one line. Invite friends (Panos, 1 December):
// friends picked while writing get their invites once the post is posted.
import { Image } from 'expo-image';
import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { InviteFriendsSheet } from '@/components/community/invite-friends-sheet';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { IconButton } from '@/components/ui/icon-button';
import { ListRow } from '@/components/ui/list-row';
import { SectionHeader } from '@/components/ui/section-header';
import { Sheet } from '@/components/ui/sheet';
import { SkeletonBlock, SkeletonText } from '@/components/ui/skeleton';
import { StickyActionBar } from '@/components/ui/sticky-action-bar';
import { Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import { radius, space } from '@/constants/futty-theme';
import { useAuth } from '@/lib/auth';
import { cyprusDayTime, dayTitle } from '@/lib/find-match';
import { haptic } from '@/lib/haptics';
import { t as word, useTranslation } from '@/lib/i18n';
import { scoreLine } from '@/lib/match/score-format';
import { requestGuidelines } from '@/lib/posts/guidelines-gate';
import { pickPhotos, preparePhoto, uploadPendingPhoto, type PickedPhoto } from '@/lib/posts/photos';
import { sendPostInvites } from '@/lib/posts/post-invites';
import {
  AUDIENCE_LABEL,
  MAX_PHOTOS,
  POST_MAX,
  createPost,
  fetchShareableMatches,
  postErrorMessage,
  postProblem,
  type Audience,
  type PostDefaults,
  type ShareableMatch,
} from '@/lib/posts/posts';
import { markFeedChanged, usePostDefaults } from '@/lib/posts/use-posts';
import { makeStyles } from '@/lib/theme';

/** The refusals when the phone says no to photos or the camera, in the app's language now. */
export function photoDenied(): string {
  return word('community.composer.photoDenied');
}
export function cameraDenied(): string {
  return word('community.composer.cameraDenied');
}

function matchLine(m: ShareableMatch): string {
  return scoreLine(m.side_a_label, m.side_a_score, m.side_b_score, m.side_b_label);
}

function matchWhen(m: ShareableMatch): string {
  const { day, time } = cyprusDayTime(m.kickoff_at);
  const today = cyprusDayTime(new Date().toISOString()).day;
  return [dayTitle(day, today), time, m.format].filter(Boolean).join(' · ');
}

type PickerState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; rows: ShareableMatch[] };

function ResultPicker({
  visible,
  onClose,
  onPick,
}: {
  visible: boolean;
  onClose: () => void;
  onPick: (m: ShareableMatch) => void;
}) {
  const { t } = useTranslation();
  const [state, setState] = useState<PickerState>({ status: 'idle' });

  async function load() {
    setState({ status: 'loading' });
    const { data } = await fetchShareableMatches();
    setState(data ? { status: 'ready', rows: data } : { status: 'error' });
  }

  useEffect(() => {
    if (visible && state.status === 'idle') load();
  }, [visible, state.status]);

  return (
    <Sheet visible={visible} onClose={onClose} title={t('community.composer.shareResult')}>
      {state.status === 'loading' || state.status === 'idle' ? (
        <SkeletonText lines={3} />
      ) : state.status === 'error' ? (
        <Banner
          tone="danger"
          message={t('community.composer.matchesFailed')}
          action={{ label: t('community.tryAgain'), onPress: load }}
        />
      ) : state.rows.length === 0 ? (
        <Text variant="body" tone="inkMuted" testID="post-result-none">
          {t('community.composer.noMatches')}
        </Text>
      ) : (
        <Card padded={false}>
          {state.rows.map((m) => (
            <ListRow
              key={m.match_id}
              testID={`post-result-pick-${m.match_id}`}
              title={matchLine(m)}
              subtitle={matchWhen(m)}
              onPress={() => {
                onPick(m);
                onClose();
              }}
            />
          ))}
        </Card>
      )}
    </Sheet>
  );
}

function Composer({ defaults, markAgreed }: { defaults: PostDefaults; markAgreed: () => void }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { user } = useAuth();
  const [body, setBody] = useState('');
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [match, setMatch] = useState<ShareableMatch | null>(null);
  const [audience, setAudience] = useState<Audience>(defaults.defaultAudience);
  const [picking, setPicking] = useState(false);
  // Friends to invite, sent once the post is posted (rules from Dimitris, 2 December).
  const [invitees, setInvitees] = useState<string[]>([]);
  const [inviting, setInviting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const left = MAX_PHOTOS - photos.length;
  const problem = postProblem({ body, photos: photos.length, matchId: match?.match_id ?? null });

  async function addPhotos(source: 'camera' | 'library') {
    setError(null);
    const result = await pickPhotos(source, left);
    if (result.status === 'denied') setError(source === 'camera' ? cameraDenied() : photoDenied());
    if (result.status === 'picked') setPhotos((p) => [...p, ...result.assets].slice(0, MAX_PHOTOS));
  }

  async function send() {
    if (busy || problem || !user) return;
    setError(null);
    if (!defaults.agreed) {
      const agreed = await requestGuidelines();
      if (!agreed) return;
      markAgreed();
    }
    setBusy(true);
    const paths: string[] = [];
    for (const photo of defaults.photos ? photos : []) {
      let uploaded: { path: string | null; error: string | null };
      try {
        uploaded = await uploadPendingPhoto(user.id, await preparePhoto(photo));
      } catch {
        uploaded = { path: null, error: 'upload_failed' };
      }
      if (!uploaded.path) {
        setBusy(false);
        setError(postErrorMessage(uploaded.error ?? 'upload_failed'));
        haptic.error();
        return;
      }
      paths.push(uploaded.path);
    }
    const { postId, error: refused } = await createPost({
      body,
      audience,
      matchId: match?.match_id ?? null,
      photoPaths: paths,
    });
    setBusy(false);
    if (refused || !postId) {
      setError(refused ?? postErrorMessage('unknown'));
      haptic.error();
      return;
    }
    if (invitees.length > 0) await sendPostInvites(postId, invitees);
    haptic.success();
    markFeedChanged();
    if (router.canGoBack()) router.back();
  }

  return (
    <>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <TextField
          testID="post-composer-input"
          label={t('community.composer.field')}
          value={body}
          onChangeText={setBody}
          multiline
          maxLength={POST_MAX}
          helper={`${body.length}/${POST_MAX}`}
          accessibilityHint={t('community.composer.upTo', { max: POST_MAX })}
        />

        {defaults.photos ? (
          <View style={styles.gap}>
            {photos.length > 0 ? (
              <View style={styles.thumbs}>
                {photos.map((p, i) => (
                  <View key={`${p.uri}-${i}`} style={styles.thumb}>
                    <Image source={{ uri: p.uri }} style={styles.thumbImage} contentFit="cover" accessibilityLabel={t('community.composer.photo', { n: i + 1 })} />
                    <View style={styles.thumbRemove}>
                      <IconButton
                        testID={`post-photo-remove-${i}`}
                        icon="trash.fill"
                        accessibilityLabel={t('community.composer.removePhoto', { n: i + 1 })}
                        onPress={() => setPhotos((all) => all.filter((_, n) => n !== i))}
                      />
                    </View>
                  </View>
                ))}
              </View>
            ) : null}
            <View style={styles.row}>
              <View style={styles.flex}>
                <Button
                  testID="post-take-photo"
                  label={t('community.composer.takePhoto')}
                  variant="secondary"
                  fullWidth
                  disabled={left <= 0}
                  onPress={() => addPhotos('camera')}
                />
              </View>
              <View style={styles.flex}>
                <Button
                  testID="post-choose-photo"
                  label={t('community.composer.choosePhoto')}
                  variant="secondary"
                  fullWidth
                  disabled={left <= 0}
                  onPress={() => addPhotos('library')}
                />
              </View>
            </View>
          </View>
        ) : null}

        {match ? (
          <Card padded={false}>
            <ListRow
              testID="post-result-picked"
              title={matchLine(match)}
              subtitle={matchWhen(match)}
              trailing={
                <IconButton
                  testID="post-result-remove"
                  icon="trash.fill"
                  accessibilityLabel={t('community.composer.removeResult')}
                  onPress={() => setMatch(null)}
                />
              }
            />
          </Card>
        ) : (
          <Button
            testID="post-share-result"
            label={t('community.composer.shareResult')}
            variant="secondary"
            fullWidth
            onPress={() => setPicking(true)}
          />
        )}

        <SectionHeader title={t('community.composer.whoSees')} />
        <View style={styles.row} accessibilityRole="radiogroup">
          {defaults.audiences.map((a) => (
            <Chip
              key={a}
              testID={`post-audience-${a === 'city' ? 'my-city' : a}`}
              label={AUDIENCE_LABEL[a]}
              selected={audience === a}
              onPress={() => setAudience(a)}
            />
          ))}
        </View>

        <Button
          testID="post-composer-invite-friends"
          label={
            invitees.length > 0
              ? t('community.composer.inviteFriendsPicked', { n: invitees.length })
              : t('community.composer.inviteFriends')
          }
          variant="secondary"
          fullWidth
          onPress={() => setInviting(true)}
        />

        {error ? (
          <Text variant="callout" tone="danger" accessibilityLiveRegion="polite" testID="post-composer-error">
            {error}
          </Text>
        ) : null}
      </ScrollView>
      <StickyActionBar actionLabel={t('community.composer.post')} onPress={send} loading={busy} disabled={!!problem} actionTestID="post-submit" />
      <ResultPicker visible={picking} onClose={() => setPicking(false)} onPick={setMatch} />
      <InviteFriendsSheet
        visible={inviting}
        onClose={() => setInviting(false)}
        target={{
          kind: 'draft',
          audience,
          picked: invitees,
          onToggle: (profileId) =>
            setInvitees((ids) => (ids.includes(profileId) ? ids.filter((x) => x !== profileId) : [...ids, profileId])),
        }}
      />
    </>
  );
}

export default function NewPostScreen() {
  const styles = useStyles();
  const { t } = useTranslation();
  const { state, reload, markAgreed } = usePostDefaults(true);

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']} testID="post-composer">
      <Stack.Screen options={{ title: t('community.composer.title') }} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {state.status === 'loading' ? (
          <View style={styles.content} testID="post-composer-skeleton">
            <SkeletonBlock width="100%" height={space.xxl * 3} rounded="control" />
            <SkeletonText lines={2} />
          </View>
        ) : state.status === 'error' ? (
          <View style={styles.content}>
            <Banner
              tone="danger"
              message={postErrorMessage(state.code)}
              action={
                state.code === 'posts_disabled'
                  ? { label: t('community.composer.goBack'), onPress: () => router.back() }
                  : { label: t('community.tryAgain'), onPress: reload }
              }
            />
          </View>
        ) : (
          <Composer defaults={state.defaults} markAgreed={markAgreed} />
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  content: { gap: space.lg, padding: space.lg },
  gap: { gap: space.md },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  thumbs: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  thumb: { width: '23%', aspectRatio: 1, borderRadius: radius.control, overflow: 'hidden', backgroundColor: colors.surface },
  thumbImage: { width: '100%', height: '100%' },
  thumbRemove: { position: 'absolute', top: 0, right: 0, backgroundColor: colors.surface, borderRadius: radius.pill },
}));
