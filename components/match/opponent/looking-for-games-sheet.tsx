// S20C: a captain's "Looking for games" (Playtomic 12, 13 and 14 as
// reference): formats, cities or venues, days and a time window, all in one
// sheet. Save sends them to set_looking_for_games, which checks every field.
import { useEffect, useState } from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';

import { TimeWindowPicker } from '@/components/booking/book-search/time-sheet';
import { Chip, Sheet, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { PITCH_FORMATS } from '@/lib/booking';
import { TIME_PRESETS, type TimeWindow } from '@/lib/booking-search';
import { useTranslation } from '@/lib/i18n';
import { areaLabel, formatLabel } from '@/lib/match/league-directory';
import { hhmm, ISO_DAYS, type LookingForGames, type LookingForGamesInput } from '@/lib/match/opponent';
import { makeStyles } from '@/lib/theme';

export type LookingForGamesSheetProps = {
  visible: boolean;
  onClose: () => void;
  saved: LookingForGames | null;
  cities: string[];
  venues: { id: string; name: string }[];
  saving: boolean;
  error: string | null;
  onSave: (input: LookingForGamesInput) => void;
};

function windowOf(saved: LookingForGames | null): TimeWindow {
  const from = saved ? hhmm(saved.time_from) : '00:00';
  const to = saved ? hhmm(saved.time_to) : '24:00';
  const preset = TIME_PRESETS.find((p) => p.from === from && p.to === to);
  return { preset: preset?.id ?? 'specific', from, to };
}

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

export function LookingForGamesSheet({ visible, onClose, saved, cities, venues, saving, error, onSave }: LookingForGamesSheetProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { height } = useWindowDimensions();
  const [formats, setFormats] = useState<string[]>([]);
  const [places, setPlaces] = useState<string[]>([]);
  const [venueIds, setVenueIds] = useState<string[]>([]);
  const [days, setDays] = useState<number[]>([]);
  const [time, setTime] = useState<TimeWindow>(windowOf(null));

  useEffect(() => {
    if (!visible) return;
    setFormats(saved?.formats ?? []);
    setPlaces(saved?.cities ?? []);
    setVenueIds(saved?.venue_ids ?? []);
    setDays(saved?.days ?? []);
    setTime(windowOf(saved));
    // Start again from the saved settings each time the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('stats.opponent.looking.title')}
      primaryAction={{
        label: t('stats.opponent.looking.save'),
        loading: saving,
        disabled: saving,
        testID: 'team-looking-for-games-save',
        onPress: () =>
          onSave({
            enabled: true,
            formats: PITCH_FORMATS.filter((f) => formats.includes(f)),
            cities: places,
            venueIds,
            days: [...days].sort((a, b) => a - b),
            timeFrom: time.from,
            timeTo: time.to,
          }),
      }}>
      <ScrollView style={{ maxHeight: height * SHEET_SHARE }} contentContainerStyle={styles.sections}>
        <Section title={t('stats.opponent.looking.formats')}>
          {PITCH_FORMATS.map((f) => (
            <Chip key={f} label={formatLabel(f)} selected={formats.includes(f)} onPress={() => setFormats((l) => toggle(l, f))} testID={`team-looking-format-${f}`} />
          ))}
        </Section>
        {cities.length > 0 ? (
          <Section title={t('stats.opponent.looking.cities')}>
            {cities.map((c) => (
              <Chip key={c} label={areaLabel(c)} selected={places.includes(c)} onPress={() => setPlaces((l) => toggle(l, c))} testID={`team-looking-city-${c}`} />
            ))}
          </Section>
        ) : null}
        {venues.length > 0 ? (
          <Section title={t('stats.opponent.looking.venues')}>
            {venues.map((v) => (
              <Chip key={v.id} label={v.name} selected={venueIds.includes(v.id)} onPress={() => setVenueIds((l) => toggle(l, v.id))} testID={`team-looking-venue-${v.id}`} />
            ))}
          </Section>
        ) : null}
        <Section title={t('stats.opponent.looking.days')}>
          {ISO_DAYS.map((d) => (
            <Chip key={d.day} label={d.label} selected={days.includes(d.day)} onPress={() => setDays((l) => toggle(l, d.day))} testID={`team-looking-day-${d.day}`} />
          ))}
        </Section>
        <View style={styles.section}>
          <Text variant="headline" accessibilityRole="header">
            {t('stats.opponent.looking.time')}
          </Text>
          <TimeWindowPicker value={time} onChange={setTime} />
        </View>
        {error ? (
          <Text variant="callout" tone="danger" accessibilityLiveRegion="polite" testID="team-looking-for-games-error">
            {error}
          </Text>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.section}>
      <Text variant="headline" accessibilityRole="header">
        {title}
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {children}
      </ScrollView>
    </View>
  );
}

/** The body scrolls within part of the screen, so Save stays in reach on an iPhone SE. */
const SHEET_SHARE = 0.6;

const useStyles = makeStyles(() => ({
  sections: { gap: space.lg },
  section: { gap: space.sm },
  row: { gap: space.sm },
}));
