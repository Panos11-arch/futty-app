// S7b: report a post, comment or player. Pick a reason, Send report. The
// Child safety page is one tap away. The server ties the report to the
// item's author, drops a repeat, and hides an item 3 people report.
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Card } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { ListRow } from '@/components/ui/list-row';
import { Sheet } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { CHILD_SAFETY_HREF } from '@/lib/posts/links';
import { makeStyles } from '@/lib/theme';

export const REPORT_REASONS = [
  'Harassment',
  'Hate',
  'Sexual content',
  'Threat',
  'Self-harm',
  'Child safety',
  'Private information',
  'Spam',
  'Something else',
] as const;

export function PostReportSheet({
  visible,
  onClose,
  onSend,
}: {
  visible: boolean;
  onClose: () => void;
  /** Resolves with an error line, or null once sent. */
  onSend: (reason: string) => Promise<string | null>;
}) {
  const styles = useStyles();
  const [reason, setReason] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setReason(null);
      setError(null);
    }
  }, [visible]);

  async function send() {
    if (!reason || busy) return;
    setBusy(true);
    const result = await onSend(reason);
    setBusy(false);
    if (result) setError(result);
    else onClose();
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Report"
      primaryAction={{ label: 'Send report', onPress: send, loading: busy, disabled: !reason, testID: 'report-sheet-submit' }}
      secondaryAction={{ label: 'Cancel', testID: 'report-sheet-cancel' }}>
      <View style={styles.chips} accessibilityRole="radiogroup">
        {REPORT_REASONS.map((r) => (
          <Chip
            key={r}
            testID={`report-reason-${r.toLowerCase().replace(/[^a-z]+/g, '-')}`}
            label={r}
            selected={reason === r}
            onPress={() => setReason(r)}
          />
        ))}
      </View>
      <Card padded={false}>
        <ListRow
          testID="report-sheet-child-safety"
          title="Child safety"
          leading={{ icon: 'shield.fill' }}
          chevron
          onPress={() => {
            onClose();
            router.push(CHILD_SAFETY_HREF);
          }}
        />
      </Card>
      {error ? (
        <Text variant="callout" tone="danger" accessibilityLiveRegion="polite" testID="report-sheet-error">
          {error}
        </Text>
      ) : null}
    </Sheet>
  );
}

const useStyles = makeStyles(() => ({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
}));
