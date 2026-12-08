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
import { i18n, useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

/** The reasons, in order (community.report.reasons.*). */
export const REPORT_REASON_IDS = [
  'harassment',
  'hate',
  'sexualContent',
  'threat',
  'selfHarm',
  'childSafety',
  'privateInformation',
  'spam',
  'somethingElse',
] as const;

export type ReportReasonId = (typeof REPORT_REASON_IDS)[number];

/** What the report sends: the reason's English word, as before N4b-3a, on
 *  any phone (my call: the server and the moderators read one language). */
export function reportReasonSent(id: ReportReasonId): string {
  return i18n.t(`community.report.reasons.${id}`, { lng: 'en' });
}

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
  const { t } = useTranslation();
  const [reason, setReason] = useState<ReportReasonId | null>(null);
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
    const result = await onSend(reportReasonSent(reason));
    setBusy(false);
    if (result) setError(result);
    else onClose();
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('community.report.title')}
      primaryAction={{
        label: t('community.report.send'),
        onPress: send,
        loading: busy,
        disabled: !reason,
        testID: 'report-sheet-submit',
      }}
      secondaryAction={{ label: t('community.cancel'), testID: 'report-sheet-cancel' }}>
      <View style={styles.chips} accessibilityRole="radiogroup">
        {REPORT_REASON_IDS.map((id) => (
          <Chip
            key={id}
            testID={`report-reason-${reportReasonSent(id).toLowerCase().replace(/[^a-z]+/g, '-')}`}
            label={t(`community.report.reasons.${id}`)}
            selected={reason === id}
            onPress={() => setReason(id)}
          />
        ))}
      </View>
      <Card padded={false}>
        <ListRow
          testID="report-sheet-child-safety"
          title={t('community.report.childSafety')}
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
