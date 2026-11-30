// Pay fails without a word (30 November): a Pay error is one line right above
// the Pay button, outside the scrolling choices, so it's seen without
// scrolling. It says what happened and what to do (at most 10 words, see
// payErrorLine). A line with somewhere to go ("See My bookings") is a link.
import { Pressable, StyleSheet, View } from 'react-native';

import { MIN_TOUCH } from '@/components/ui/foundation';
import { Text } from '@/components/ui/text';

export function PayErrorLine({ message, onPress, testID }: { message: string; onPress?: () => void; testID: string }) {
  const line = (
    <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
      {message}
    </Text>
  );
  return (
    <View testID={testID}>
      {onPress ? (
        <Pressable accessibilityRole="link" accessibilityLabel={message} onPress={onPress} style={styles.link}>
          {line}
        </Pressable>
      ) : (
        line
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  link: { minHeight: MIN_TOUCH, justifyContent: 'center' },
});
