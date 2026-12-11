import { View } from 'react-native';

import { TinaAvatar } from '@/components/futty-ai/tina-avatar';
import { Chip } from '@/components/ui/chip';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { quickReplies } from '@/lib/futty-ai';
import { makeStyles } from '@/lib/theme';

/** An empty chat: Tina's avatar, one line, and the quick replies; tapping one sends it. */
export function QuickReplies({ onPick, disabled = false }: { onPick: (text: string) => void; disabled?: boolean }) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <View style={styles.wrap} testID="ai-quick-replies">
      <TinaAvatar size={space.xxl * 1.5} />
      <Text variant="headline">{t('ai.ask')}</Text>
      <View style={styles.chips}>
        {quickReplies().map((q) => (
          <Chip
            key={q.id}
            testID={`ai-quick-${q.id}`}
            label={q.text}
            disabled={disabled}
            onPress={() => onPick(q.text)}
          />
        ))}
      </View>
    </View>
  );
}

const useStyles = makeStyles(() => ({
  wrap: { alignItems: 'center', gap: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm },
}));
