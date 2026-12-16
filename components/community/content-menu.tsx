// S7b: the "..." on every post, comment and profile: Report and Block for
// someone else's, Delete for your own. Deleting asks first ("Delete this
// post?" with Delete and Cancel). After a block, both players disappear from
// each other everywhere at once (markBlocked; the server hides the rest).
import { useRef, useState } from 'react';
import { Alert, View } from 'react-native';

import { PostReportSheet } from '@/components/community/post-report-sheet';
import { Card } from '@/components/ui/card';
import { IconButton } from '@/components/ui/icon-button';
import { ListRow } from '@/components/ui/list-row';
import { Sheet } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { useAuth } from '@/lib/auth';
import { haptic } from '@/lib/haptics';
import { t as word, useTranslation } from '@/lib/i18n';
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

/** Asks first; runs onConfirm only on Delete. */
export function confirmDelete(kind: 'post' | 'comment', onConfirm: () => void) {
  Alert.alert(word(`community.menu.confirmDelete.${kind}`), undefined, [
    { text: word('community.cancel'), style: 'cancel' },
    { text: word('community.menu.delete'), style: 'destructive', onPress: onConfirm },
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
  const { t } = useTranslation();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  // iOS can't present the report sheet while the menu's Modal is still up,
  // so Report closes the menu and the report sheet opens once it has gone.
  const reportNext = useRef(false);
  // The sheets are made on first use, not for every card in a feed.
  const [used, setUsed] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
    Alert.alert(t('community.menu.confirmBlock', { name: target.authorName }), undefined, [
      { text: t('community.cancel'), style: 'cancel' },
      {
        text: t('community.menu.block'),
        style: 'destructive',
        onPress: async () => {
          const { error: refused } = await blockUser(user.id, authorId);
          // Already blocked counts as blocked.
          if (refused && (refused as { code?: string }).code !== '23505') {
            setError(t('community.menu.blockFailed'));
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
        accessibilityLabel={
          target.mine
            ? t(`community.menu.moreMine.${target.kind}`)
            : t(`community.menu.moreOf.${target.kind}`, { name: target.authorName })
        }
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
          <Sheet
            visible={open}
            onClose={() => {
              reportNext.current = false;
              setOpen(false);
            }}
            onDismissed={() => {
              if (!reportNext.current) return;
              reportNext.current = false;
              setReporting(true);
            }}
            title={target.kind === 'player' ? target.authorName : t(`community.menu.this.${target.kind}`)}>
            <Card padded={false}>
              {canDelete ? (
                <ListRow
                  testID={`${testID}-delete`}
                  title={t(`community.menu.deleteItem.${target.kind}`)}
                  leading={{ icon: 'trash.fill' }}
                  onPress={remove}
                />
              ) : null}
              {canAct ? (
                <>
                  <ListRow
                    testID={`${testID}-report`}
                    title={t(`community.menu.reportItem.${target.kind}`)}
                    leading={{ icon: 'flag.fill' }}
                    onPress={() => {
                      reportNext.current = true;
                      setOpen(false);
                    }}
                  />
                  <ListRow
                    testID={`${testID}-block`}
                    title={t('community.menu.blockName', { name: target.authorName })}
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
