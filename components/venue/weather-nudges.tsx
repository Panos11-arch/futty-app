// The Today screen's weather nudge (P11, left out of P6; docs/specs/13-
// payments-bookings.md "Venue condition warning"): booked games whose
// forecast meets an app_rules threshold, while kickoff is at least
// weather_nudge_hours away, so warnings come early enough to use. One tap
// flags conditions for that slot (players are told, normal cancellation rules
// apply). The server picks the slots; this only lists them. R5b: a card on
// the warning light colour, Flag conditions a small dark pill.
import { StyleSheet, View } from 'react-native';

import { Button, SectionHeader, Text } from '@/components/ui';
import { NoticeCard } from '@/components/venue/venue-parts';
import { AppleWeatherMark } from '@/components/venue/weather-strip';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { nudgeTitle, warningWords, type WeatherNudge, type WeatherNudges } from '@/lib/weather';

export type WeatherNudgesListProps = {
  nudges: WeatherNudges | null;
  /** Today in Cyprus, for "Tomorrow" and the like. */
  today: string;
  /** The booking being flagged, if any. */
  busy: string | null;
  onFlag: (slot: WeatherNudge) => void;
};

export function WeatherNudgesList({ nudges, today, busy, onFlag }: WeatherNudgesListProps) {
  const { t } = useTranslation();
  if (!nudges || !nudges.attribution || nudges.slots.length === 0) return null;
  return (
    <View style={styles.section} testID="weather-nudges">
      <SectionHeader title={t('venueToday.weather.badForecast')} />
      {nudges.slots.map((slot) => (
        <NoticeCard key={slot.booking_id} tone="warning" icon="exclamationmark.triangle.fill" testID={`weather-nudge-${slot.booking_id}`}>
          <View style={styles.body}>
            <Text variant="headline">{nudgeTitle(slot, today)}</Text>
            <Text variant="callout" tone="warning">
              {warningWords(slot.forecast)}
            </Text>
            <View style={styles.action}>
              <Button
                label={t('venueToday.mark.flagTitle')}
                variant="dark"
                size="sm"
                loading={busy === slot.booking_id}
                onPress={() => onFlag(slot)}
                accessibilityHint={t('venueToday.weather.flagHint')}
              />
            </View>
          </View>
        </NoticeCard>
      ))}
      <AppleWeatherMark attribution={nudges.attribution} />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.sm },
  body: { gap: space.xs },
  action: { flexDirection: 'row', marginTop: space.xs },
});
