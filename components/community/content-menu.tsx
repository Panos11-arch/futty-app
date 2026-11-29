// S7b: the "..." on every post, comment and profile: Report and Block for
// someone else's, Delete for your own. Deleting asks first ("Delete this
// post?" with Delete and Cancel). After a block, both players disappear from
// each other everywhere at once (markBlocked; the server hides the rest).
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { PostReportSheet } from '@/components/community/post-report-sheet';
import { Card } from '@/components/ui/card';
import { IconButton } from '@/components/ui/icon-button';
import { ListRow } from '@/components/ui/list-row';
import { Sheet } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { useAuth } from '@/lib/auth';
import { haptic } from '@/lib/haptics';
import { blockUser, reportContent, submitReport } from '@/lib/moderation';
import { postErrorMessage } from '@/lib/posts/posts';
import { markBlocked } from '@/lib/posts/use-posts';

export type MenuTarget = {
  kind: 'post' | 'comment' | 'player';
  /** The post's, comment's or player's id. */
  id: string;
  authorId: string | null;
  authorName: string;
  mine: boolean;
};

const NOUN = { post: 'post', comment: 'comment', player: 'player' } as const;

/** Asks first; runs onConfirm only on Delete. */
export function confirmDelete(kind: 'post' | 'comment', onConfirm: () => void) {
  Alert.alert(`Delete this ${kind}?`, undefined, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: onConfirm },
  ]);
}

export function ContentMenu({
  target,
  onDelete,
  onBlocked,
  testID,
}: {
  target: MenuTarget;
  /** Your own post or comment: deletes it, resolving with an error line or null. */
  onDelete?: () => Promise<string | null>;
  onBlocked?: (profileId: string) => void;
  testID: string;
}) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  // The sheets are made on first use, not for every card in a feed.
  const [used, setUsed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const noun = NOUN[target.kind];
  const canDelete = target.mine && target.kind !== 'player' && !!onDelete;
  const canAct = !target.mine && !!user && !!target.authorId && target.authorId !== user.id;
  if (!canDelete && !canAct) return null;

  async function sendReport(reason: string): Promise<string | null> {
    if (!user) return postErrorMessage('unknown');
    const { error: refused } =
      target.kind === 'player'
        ? await submitReport({ reporterId: user.id, reportedUserId: target.id, context: 'player', reason })
        : await reportContent(user.id, target.kind, target.id, reason);
    if (refused) return postErrorMessage((refused as { message?: string }).message ?? 'unknown');
    haptic.success();
    return null;
  }

  function block() {
    const authorId = target.authorId;
    if (!user || !authorId) return;
    setOpen(false);
    Alert.alert(`Block ${target.authorName}?`, undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Block',
        style: 'destructive',
        onPress: async () => {
          const { error: refused } = await blockUser(user.id, authorId);
          // Already blocked counts as blocked.
          if (refused && (refused as { code?: string }).code !== '23505') {
            setError("Couldn't block. Try again.");
            return;
          }
          haptic.success();
          markBlocked(authorId);
          onBlocked?.(authorId);
        },
      },
    ]);
  }

  function remove() {
    if (!onDelete || target.kind === 'player') return;
    setOpen(false);
    confirmDelete(target.kind, async () => {
      const refused = await onDelete();
      if (refused) setError(refused);
      else haptic.success();
    });
  }

  return (
    <View>
      <IconButton
        testID={testID}
        icon="ellipsis"
        tone="inkMuted"
        accessibilityLabel={target.mine ? `More for your ${noun}` : `More for ${target.authorName}'s ${noun}`}
        onPress={() => {
          setError(null);
          setUsed(true);
          setOpen(true);
        }}
      />
      {error ? (
        <Text variant="caption" tone="danger" accessibilityLiveRegion="polite" testID={`${testID}-error`}>
          {error}
        </Text>
      ) : null}
      {used ? (
        <>
          <Sheet visible={open} onClose={() => setOpen(false)} title={target.kind === 'player' ? target.authorName : `This ${noun}`}>
            <Card padded={false}>
              {canDelete ? (
                <ListRow
                  testID={`${testID}-delete`}
                  title={`Delete ${noun}`}
                  leading={{ icon: 'trash.fill' }}
                  onPress={remove}
                />
              ) : null}
              {canAct ? (
                <>
                  <ListRow
                    testID={`${testID}-report`}
                    title={`Report ${noun}`}
                    leading={{ icon: 'flag.fill' }}
                    onPress={() => {
                      setOpen(false);
                      setReporting(true);
                    }}
                  />
                  <ListRow
                    testID={`${testID}-block`}
                    title={`Block ${target.authorName}`}
                    leading={{ icon: 'hand.wave.fill' }}
                    onPress={block}
                  />
            </>
              ) : null}
            </Card>
          </Sheet>
          <PostReportSheet visible={reporting} onClose={() => setReporting(false)} onSend={sendReport} />
        </>
      ) : null}
    </View>
  );
}
