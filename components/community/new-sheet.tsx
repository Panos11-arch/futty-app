// S7: what the + button opens: New post (squad posts are made from a
// booking, so this opens My bookings) and New team. S7b: while posts are on,
// New post opens the composer and Squad post keeps the My bookings path.
import { router } from 'expo-router';
import { useRef } from 'react';

import { useTranslation } from '@/lib/i18n';
import { NEW_POST_HREF } from '@/lib/posts/links';

import { Card } from '@/components/ui/card';
import { ListRow } from '@/components/ui/list-row';
import { Sheet } from '@/components/ui/sheet';

export function NewSheet({
  visible,
  onClose,
  onNewTeam,
  postsOn = false,
}: {
  visible: boolean;
  onClose: () => void;
  onNewTeam: () => void;
  /** The server's posts switch. */
  postsOn?: boolean;
}) {
  // Each row closes this sheet and acts once it has left the screen: iOS
  // can't show New team's Modal while this one is still up (29 November),
  // and nothing else runs mid-slide either.
  const { t } = useTranslation();
  const next = useRef<(() => void) | null>(null);
  const closeThen = (action: () => void) => {
    next.current = action;
    onClose();
  };
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      onDismissed={() => {
        const action = next.current;
        next.current = null;
        action?.();
      }}
      title={t('community.newSheet.title')}>
      <Card padded={false}>
        <ListRow
          testID="community-new-post"
          title={t('community.newSheet.newPost')}
          leading={{ icon: 'bubble.left' }}
          chevron
          onPress={() => closeThen(() => router.push(postsOn ? NEW_POST_HREF : '/my-bookings'))}
        />
        {postsOn ? (
          <ListRow
            testID="community-new-squad-post"
            title={t('community.newSheet.squadPost')}
            leading={{ icon: 'sportscourt.fill' }}
            chevron
            onPress={() => closeThen(() => router.push('/my-bookings'))}
          />
        ) : null}
        <ListRow
          testID="community-new-team"
          title={t('community.newSheet.newTeam')}
          leading={{ icon: 'person.2.fill' }}
          chevron
          onPress={() => closeThen(onNewTeam)}
        />
      </Card>
    </Sheet>
  );
}
