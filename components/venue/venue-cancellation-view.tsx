// The venue's cancellation policy (P1b; spec 13 "Venue cancellation policy",
// decided by Panos, 7 December; the "Futty new features" canvas, row 1):
// when refunds stop, 6, 12 or 24 hours before kickoff, or until kickoff (0
// hours; spec 13 "Moving bookings, refunds until kickoff and phone numbers",
// section 2) (the server's choices and default), "What players see" for an example game, and Save
// (set_venue_refund_cutoff). A change applies only to bookings made after it.
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { CancelTimeline } from '@/components/booking/cancel-timeline';
import { Banner, Button, EmptyState, SectionHeader, SegmentedControl, SkeletonBlock, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { cancelTimeline, exampleMoments, momentLabel } from '@/lib/cancel-moments';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import { cutoffLabel, cutoffSavedLine, type Loaded, type VenueCancellationTerms } from '@/lib/venue-cancellation';

export type VenueCancellationViewProps = {
  state: { status: 'loading' } | Loaded<VenueCancellationTerms>;
  onRetry: () => void;
  /** set_venue_refund_cutoff; null once saved, or the refusal in words. */
  onSave: (hours: number) => Promise<string | null>;
  /** For tests; the screen uses the clock. */
  now?: Date;
};

export function VenueCancellationView({ state, onRetry, onSave, now }: VenueCancellationViewProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  if ('status' in state) {
    return (
      <View style={styles.content}>
        <SkeletonBlock width="100%" height={space.xxl * 6} />
      </View>
    );
  }
  if ('error' in state) {
    return <EmptyState icon="exclamationmark.circle.fill" message={state.error} action={{ label: t('ui.tryAgain'), onPress: onRetry }} />;
  }
  return <Ready terms={state.data} onSave={onSave} now={now ?? new Date()} />;
}

function Ready({ terms, onSave, now }: { terms: VenueCancellationTerms; onSave: (hours: number) => Promise<string | null>; now: Date }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [saved, setSaved] = useState(terms.refund_cutoff_hours);
  const [chosen, setChosen] = useState(terms.refund_cutoff_hours);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ ok: true; hours: number } | { ok: false; message: string } | null>(null);

  // The server's choices; the venue's own value is always one of them to pick.
  const choices = terms.refund_cutoff_choices.includes(saved) ? terms.refund_cutoff_choices : [...terms.refund_cutoff_choices, saved];
  const example = exampleMoments(terms, chosen, now);

  async function save() {
    if (saving || chosen === saved) return;
    setSaving(true);
    setResult(null);
    const refusal = await onSave(chosen);
    setSaving(false);
    if (refusal) {
      setResult({ ok: false, message: refusal });
    } else {
      setSaved(chosen);
      setResult({ ok: true, hours: chosen });
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.content} testID="venue-cancellation">
      <View style={styles.section}>
        <SectionHeader title={t('cancel.venue.choose')} />
        <SegmentedControl
          accessibilityLabel={t('cancel.venue.choose')}
          options={choices.map((h) => ({ value: String(h), label: cutoffLabel(h), testID: `venue-cancellation-${h}` }))}
          value={String(chosen)}
          onChange={(value) => {
            setChosen(Number(value));
            setResult(null);
          }}
        />
      </View>

      <CancelTimeline
        testID="venue-cancellation-example"
        title={t('cancel.venue.whatPlayersSee')}
        subtitle={t('cancel.venue.example', { when: momentLabel(example.kickoffAt, now) })}
        rows={cancelTimeline(example.moments, example.kickoffAt, now, { back: 'none' })}
      />

      <Text variant="callout" tone="inkMuted">
        {t('cancel.venue.appliesAfterSave')}
      </Text>

      {result?.ok ? (
        <View testID="venue-cancellation-saved">
          <Banner tone="info" message={cutoffSavedLine(result.hours)} />
        </View>
      ) : null}
      {result && !result.ok ? (
        <View testID="venue-cancellation-error">
          <Banner tone="danger" message={result.message} />
        </View>
      ) : null}

      <Button
        testID="venue-cancellation-save"
        label={t('cancel.venue.save')}
        onPress={save}
        loading={saving}
        disabled={chosen === saved}
        fullWidth
      />
    </ScrollView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl, backgroundColor: colors.canvas },
  section: { gap: space.sm },
}));
