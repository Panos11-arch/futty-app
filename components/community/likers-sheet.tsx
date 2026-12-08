// S22: who liked a post, opened from the like count on a post. The list is
// exactly what post_likers returns: the server leaves out anyone blocked
// either way, the other age community and deleted accounts, so the app never
// filters it. A row closes this sheet and opens the profile sheet once this
// one has left the screen (iOS shows one Modal at a time, note 5).
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { useOpenPlayer } from '@/components/friends/profile-sheet';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ListRow } from '@/components/ui/list-row';
import { Sheet } from '@/components/ui/sheet';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { avatarLook } from '@/lib/avatar';
import { useTranslation } from '@/lib/i18n';
import { fetchPostLikers, type PostLiker } from '@/lib/posts/posts';
import { makeStyles } from '@/lib/theme';

type State = { status: 'loading' } | { status: 'error' } | { status: 'ready'; rows: PostLiker[] };

export function LikersSheet({ postId, visible, onClose }: { postId: string; visible: boolean; onClose: () => void }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const openPlayer = useOpenPlayer();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const pending = useRef<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    let live = true;
    setState({ status: 'loading' });
    fetchPostLikers(postId).then(({ data, error }) => {
      if (!live) return;
      setState(error || !data ? { status: 'error' } : { status: 'ready', rows: data });
    });
    return () => {
      live = false;
    };
  }, [postId, visible, attempt]);

  const onDismissed = useCallback(() => {
    const id = pending.current;
    pending.current = null;
    if (id) openPlayer(id);
  }, [openPlayer]);

  return (
    <Sheet visible={visible} onClose={onClose} onDismissed={onDismissed} title={t('community.likers.title')}>
      {state.status === 'loading' ? (
        <View testID="likers-skeleton">
          <SkeletonText lines={3} />
        </View>
      ) : null}
      {state.status === 'error' ? (
        <View style={styles.row}>
          <Text variant="callout" tone="danger" accessibilityRole="alert">
            {t('community.likers.loadFailed')}
          </Text>
          <Button label={t('community.tryAgain')} variant="plain" onPress={() => setAttempt((n) => n + 1)} testID="likers-retry" />
        </View>
      ) : null}
      {state.status === 'ready' && state.rows.length === 0 ? (
        <Text variant="callout" tone="inkMuted">
          {t('community.likers.none')}
        </Text>
      ) : null}
      {state.status === 'ready' && state.rows.length > 0 ? (
        <Card padded={false}>
          {state.rows.map((liker) => (
            <ListRow
              key={liker.profile_id}
              title={liker.name}
              leading={{ avatar: { name: liker.name, kit: avatarLook(liker as never) } }}
              accessibilityLabel={t('nav.card.openProfile', { name: liker.name })}
              onPress={() => {
                pending.current = liker.profile_id;
                onClose();
              }}
              testID={`likers-row-${liker.profile_id}`}
            />
          ))}
        </Card>
      ) : null}
    </Sheet>
  );
}

const useStyles = makeStyles(() => ({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
}));
