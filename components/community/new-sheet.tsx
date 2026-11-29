// S7: what the + button opens: New post (squad posts are made from a
// booking, so this opens My bookings) and New team. S7b: while posts are on,
// New post opens the composer and Squad post keeps the My bookings path.
import { router } from 'expo-router';
import { useRef } from 'react';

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
  // New team opens once this sheet has left the screen: iOS can't show its
  // Modal while this one is still up (29 November).
  const newTeamNext = useRef(false);
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      onDismissed={() => {
        if (!newTeamNext.current) return;
        newTeamNext.current = false;
        onNewTeam();
      }}
      title="Create">
      <Card padded={false}>
        <ListRow
          testID="community-new-post"
          title="New post"
          leading={{ icon: 'bubble.left.fill' }}
          chevron
          onPress={() => {
            onClose();
            router.push(postsOn ? NEW_POST_HREF : '/my-bookings');
          }}
        />
        {postsOn ? (
          <ListRow
            testID="community-new-squad-post"
            title="Squad post"
            leading={{ icon: 'sportscourt.fill' }}
            chevron
            onPress={() => {
              onClose();
              router.push('/my-bookings');
            }}
          />
        ) : null}
        <ListRow
          testID="community-new-team"
          title="New team"
          leading={{ icon: 'person.2.fill' }}
          chevron
          onPress={() => {
            newTeamNext.current = true;
            onClose();
          }}
        />
      </Card>
    </Sheet>
  );
}
