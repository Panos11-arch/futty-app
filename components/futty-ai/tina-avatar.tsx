import { Image } from 'expo-image';
import { Pressable } from 'react-native';

import { MIN_TOUCH } from '@/components/ui/foundation';
import { space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';

const TINA = require('@/assets/images/tina.png');

/**
 * Tina, Futty AI's face (Panos, 11 December): round, decoration only, so
 * screen readers skip it. Her name is always said beside it.
 */
export function TinaAvatar({ size = space.xl }: { size?: number }) {
  return (
    <Image
      testID="tina-avatar"
      source={TINA}
      contentFit="cover"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: size / 2 }}
    />
  );
}

/** "Ask Tina" as her face (the venue page and checkout): opens a new chat. */
export function AskTinaButton({
  testID,
  accessibilityLabel,
  onPress,
}: {
  testID: string;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  const styles = useStyles();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
      <TinaAvatar size={space.xxl} />
    </Pressable>
  );
}

const useStyles = makeStyles(() => ({
  button: { minWidth: MIN_TOUCH, minHeight: MIN_TOUCH, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.7 },
}));
