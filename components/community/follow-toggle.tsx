import { useState } from 'react';
import { View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import type { FollowTarget } from '@/lib/community';
import { haptic } from '@/lib/haptics';
import { t as word, useTranslation } from '@/lib/i18n';
import type { useFollows } from '@/lib/use-follows';
import { makeStyles } from '@/lib/theme';

/** The words for a refused follow. The server refuses an adult and a minor
 *  following each other (age_pair_refused). */
export function followErrorLine(error: { message?: string } | null): string | null {
  if (!error) return null;
  return error.message?.includes('age_pair_refused') ? word('community.follow.agePair') : word('community.follow.failed');
}

/** Follow / Following for one player or team, from the caller's own follows.
 *  R8 core: look 'hero' (the profile sheet's night hero) puts the error line
 *  on its light pill, so it reads on night, as FriendActions does. */
export function FollowToggle({
  targetType,
  targetId,
  name,
  follows,
  testID,
  compact = false,
  look = 'plain',
}: {
  targetType: FollowTarget;
  targetId: string;
  name: string;
  follows: ReturnType<typeof useFollows>;
  testID?: string;
  compact?: boolean;
  look?: 'plain' | 'hero';
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const following = follows.isFollowing(targetType, targetId);

  async function press() {
    if (!following) haptic.tap();
    setBusy(true);
    setError(null);
    const { error: toggleError } = await follows.toggle(targetType, targetId);
    setBusy(false);
    setError(followErrorLine(toggleError));
  }

  return (
    <View style={[styles.wrap, look === 'hero' && styles.heroWrap]}>
      <Button
        testID={testID}
        label={following ? t('community.follow.following') : t('community.follow.follow')}
        variant={following ? 'secondary' : 'primary'}
        size={compact ? 'compact' : 'regular'}
        accessibilityHint={following ? t('community.follow.stopHint', { name }) : t('community.follow.followHint', { name })}
        onPress={press}
        disabled={busy || follows.status !== 'ready'}
      />
      {error ? (
        <Text
          variant="caption"
          tone="danger"
          accessibilityLiveRegion="polite"
          testID={testID ? `${testID}-error` : undefined}
          style={look === 'hero' ? styles.heroError : undefined}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  wrap: { gap: space.xs },
  heroWrap: { alignItems: 'center' },
  heroError: {
    textAlign: 'center',
    overflow: 'hidden',
    backgroundColor: colors.dangerLight,
    borderRadius: radius.card,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
  },
}));
