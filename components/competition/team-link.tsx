// A team's circle and name; tapping opens the team page. (S22: players open
// through useOpenPlayer, components/friends/profile-sheet.tsx.) Futty
// Redesign 2 (R4b): the name wraps on whole words and is never cut; stacked
// puts the circle above the name (a match card's sides).
import { router } from 'expo-router';
import { Pressable } from 'react-native';

import { Avatar } from '@/components/ui/avatar';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { Text, type TextTone } from '@/components/ui/text';
import { controlSize, space } from '@/constants/futty-theme';
import { keepLastWords } from '@/lib/community-feed';
import { teamHref } from '@/lib/messages';
import { makeStyles } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';

export const openTeam = (teamId: string) => router.push(teamHref(teamId));

export function TeamLink({
  teamId,
  name,
  size = controlSize.circle.md,
  bold = false,
  tone = 'ink',
  stacked = false,
  testID,
}: {
  teamId: string;
  name: string;
  size?: number;
  bold?: boolean;
  tone?: TextTone;
  /** The circle above the name, centred. */
  stacked?: boolean;
  testID?: string;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <Pressable
      testID={testID ?? `team-link-${teamId}`}
      accessibilityRole="link"
      accessibilityLabel={t('leagues.open', { name })}
      onPress={() => openTeam(teamId)}
      style={({ pressed }) => [styles.team, stacked && styles.stacked, pressed && styles.pressed]}>
      <Avatar name={name} size={size} />
      <Text variant={bold ? 'headline' : 'body'} tone={tone} style={[styles.name, stacked && styles.center]}>
        {keepLastWords(name)}
      </Text>
    </Pressable>
  );
}

const useStyles = makeStyles(() => ({
  team: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: MIN_TOUCH, flexShrink: 1 },
  stacked: { flexDirection: 'column', flex: 1, justifyContent: 'center' },
  name: { flexShrink: 1 },
  center: { textAlign: 'center' },
  pressed: { opacity: 0.7 },
}));
