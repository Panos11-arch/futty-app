// E1: the EFEK screens' header (image 20): a 44 pt back circle and the
// screen's title, below the status bar. The title wraps between words.
import { router } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton } from '@/components/ui/icon-button';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

/** Back, or the Leagues screen when this was the first screen. */
export function efekBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/leagues');
}

export function EfekHeader({ title, onBack = efekBack, testID }: { title: string; onBack?: () => void; testID?: string }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  return (
    <View style={[styles.header, { paddingTop: insets.top + space.sm }]} testID={testID}>
      <IconButton
        icon="chevron.left"
        variant="surface"
        accessibilityLabel={t('efek.back')}
        onPress={onBack}
        testID={testID ? `${testID}-back` : undefined}
      />
      <Text variant="title" accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingBottom: space.md,
    backgroundColor: colors.canvas,
  },
  title: { flex: 1 },
}));
