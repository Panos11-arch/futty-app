// A card's one-line info with a close button (SofaScore's "i" line). Closed
// lines stay closed while the page is open. Futty Redesign 2 (R4b): a pill
// that keeps its whole line (never cut) and a circle close button.
import { useState } from 'react';
import { View } from 'react-native';

import { ICON } from '@/components/ui/foundation';
import { IconButton } from '@/components/ui/icon-button';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';

export function InfoLine({ text, testID }: { text: string; testID: string }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <View testID={testID} style={styles.line}>
      <IconSymbol name="info.circle.fill" size={ICON.small} color={colors.muted} />
      <Text variant="caption" tone="inkMuted" style={styles.text}>
        {text}
      </Text>
      <IconButton icon="xmark" size="small" tone="inkMuted" accessibilityLabel={t('leagues.hideLine')} onPress={() => setOpen(false)} testID={`${testID}-close`} />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingLeft: space.lg,
    paddingVertical: space.xs,
    borderRadius: radius.card,
    backgroundColor: colors.fill,
  },
  text: { flex: 1 },
}));
