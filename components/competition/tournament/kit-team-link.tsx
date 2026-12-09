// S10A: a tournament team's kit badge (its colour and initials) and name;
// tapping opens the team page. Before a knockout team is known, its source
// ("A1", "Winner QF1") shows instead, and nothing opens. Futty Redesign 2
// (R4b): the name wraps on whole words, never cut; stacked puts the circle
// above the name (a match card's sides).
import { Pressable, View } from 'react-native';

import { openTeam } from '@/components/competition/team-link';
import { TeamBadge } from '@/components/match/team-badge';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { Text, type TextTone } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { keepLastWords } from '@/lib/community-feed';
import { makeStyles } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';

export function KitTeamLink({
  teamId,
  name,
  kitColour,
  size = controlSize.circle.md,
  bold = false,
  tone = 'ink',
  stacked = false,
  testID,
}: {
  teamId: string | null;
  name: string;
  kitColour: string | null;
  size?: number;
  bold?: boolean;
  tone?: TextTone;
  /** The circle above the name, centred. */
  stacked?: boolean;
  testID?: string;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  if (!teamId) {
    return (
      <View style={[styles.team, stacked && styles.stacked]} testID={testID}>
        <View style={[styles.unknown, { width: size, height: size }]} />
        <Text variant="body" tone="inkMuted" style={[styles.name, stacked && styles.center]}>
          {name}
        </Text>
      </View>
    );
  }
  return (
    <Pressable
      testID={testID}
      accessibilityRole="link"
      accessibilityLabel={t('leagues.open', { name })}
      onPress={() => openTeam(teamId)}
      style={({ pressed }) => [styles.team, stacked && styles.stacked, pressed && styles.pressed]}>
      <TeamBadge name={name} kitColour={kitColour} size={size} />
      <Text variant={bold ? 'headline' : 'body'} tone={tone} style={[styles.name, stacked && styles.center]}>
        {keepLastWords(name)}
      </Text>
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  team: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: MIN_TOUCH, flexShrink: 1 },
  stacked: { flexDirection: 'column', flex: 1, justifyContent: 'center' },
  // A team not yet known: an empty circle where its kit will be.
  unknown: { borderRadius: radius.pill, backgroundColor: colors.fill },
  name: { flexShrink: 1 },
  center: { textAlign: 'center' },
  pressed: { opacity: 0.7 },
}));
