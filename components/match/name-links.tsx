// S22 (tappable everywhere): a name in running text or a header that opens
// its team or player. Team names go to the team page (teamHref); player names
// open the screen's profile sheet (useOpenPlayer). Without an id (a guest, a
// pickup side such as Bibs / Non-bibs, a former player) the name is plain
// text: blocks and the adult-minor rule are the server's, shown when opened.
import { router } from 'expo-router';
import { Pressable, type StyleProp, type TextStyle } from 'react-native';

import { useOpenPlayer } from '@/components/friends/profile-sheet';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { Text, type TextTone, type TextVariant } from '@/components/ui/text';
import { FORMER_PLAYER, teamHref } from '@/lib/messages';
import { t, useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

type NameProps = {
  name: string;
  variant?: TextVariant;
  tone?: TextTone;
  numberOfLines?: number;
  testID?: string;
  textStyle?: StyleProp<TextStyle>;
};

function Name({ name, variant = 'body', tone = 'ink', numberOfLines = 1, textStyle }: NameProps) {
  return (
    <Text variant={variant} tone={tone} numberOfLines={numberOfLines} style={textStyle}>
      {name}
    </Text>
  );
}

export function TeamNameLink({ teamId, ...props }: NameProps & { teamId: string | null | undefined }) {
  const styles = useStyles();
  useTranslation();
  if (!teamId) return <Name {...props} />;
  return (
    <Pressable
      testID={props.testID}
      accessibilityRole="button"
      accessibilityLabel={t('nav.card.openTeam', { name: props.name })}
      onPress={() => router.push(teamHref(teamId))}
      style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
      <Name {...props} />
    </Pressable>
  );
}

export function PlayerNameLink({ profileId, ...props }: NameProps & { profileId: string | null | undefined }) {
  const styles = useStyles();
  const openPlayer = useOpenPlayer();
  useTranslation();
  if (!profileId || props.name === FORMER_PLAYER) return <Name {...props} />;
  return (
    <Pressable
      testID={props.testID}
      accessibilityRole="button"
      accessibilityLabel={t('nav.card.openProfile', { name: props.name })}
      onPress={() => openPlayer(profileId)}
      style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
      <Name {...props} />
    </Pressable>
  );
}

const useStyles = makeStyles(() => ({
  link: { minHeight: MIN_TOUCH, justifyContent: 'center', flexShrink: 1 },
  pressed: { opacity: 0.7 },
}));
