// The venue dashboard's "Set up your venue" card (S5A): Photos, Amenities,
// Food & drink, Opening hours, Phone and website, Pitches and Prices, each
// with a tick once the venue has entered it (the server works this out:
// venue_setup_status) and opening its setup screen. Hidden once complete.
// R5b: a card on the warning light colour; each step a pill row with its
// tick in a circle.
import { useCallback } from 'react';
import { View } from 'react-native';

import { Banner, IconSymbol, ListRow, SectionHeader } from '@/components/ui';
import { ICON } from '@/components/ui/foundation';
import { NoticeCard } from '@/components/venue/venue-parts';
import { useLoad, type LoadState } from '@/lib/booking-search';
import { useTranslation } from '@/lib/i18n';
import { useReloadOnReturn } from '@/lib/use-owed';
import { fetchSetupStatus, setupSteps, type SetupPathname, type SetupStatus } from '@/lib/venue-checklist';
import { useTheme } from '@/lib/theme';

export function SetupChecklist({ venueId, onOpen }: { venueId: string; onOpen: (pathname: SetupPathname) => void }) {
  const load = useCallback(() => fetchSetupStatus(venueId), [venueId]);
  const { state, reload } = useLoad(`setup:${venueId}`, load);
  // Back from a setup screen: the ticks again.
  useReloadOnReturn(reload);
  return <SetupChecklistView state={state} onOpen={onOpen} onRetry={reload} />;
}

export function SetupChecklistView({
  state,
  onOpen,
  onRetry,
}: {
  state: LoadState<SetupStatus>;
  onOpen: (pathname: SetupPathname) => void;
  onRetry: () => void;
}) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  if (state.status === 'loading') return null;
  if (state.status === 'error') {
    return <Banner tone="danger" message={state.message} action={{ label: t('venueToday.sheet.tryAgain'), onPress: onRetry }} />;
  }
  if (state.data.complete) return null;
  return (
    <View testID="venue-setup-checklist">
      <SectionHeader title={t('venueToday.dashboard.setup.title')} />
      <NoticeCard tone="warning" icon="list.clipboard.fill">
        {setupSteps(state.data).map((step) => (
          <ListRow
            variant="pill"
            key={step.key}
            testID={`venue-setup-step-${step.key}`}
            title={step.label}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: step.done }}
            chevron
            onPress={() => onOpen(step.pathname)}
            trailing={
              <IconSymbol
                name={step.done ? 'checkmark.circle.fill' : 'circle'}
                size={ICON.regular}
                color={step.done ? colors.positive : colors.inkMuted}
              />
            }
          />
        ))}
      </NoticeCard>
    </View>
  );
}
