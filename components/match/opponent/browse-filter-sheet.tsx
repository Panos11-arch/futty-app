// S20C: Browse teams' filters (Playtomic 12 as reference): format, area,
// day and level, in one sheet. "See results" applies them; "Reset" clears.
import { useEffect, useState } from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';

import { Chip, Sheet, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { PITCH_FORMATS } from '@/lib/booking';
import { useTranslation } from '@/lib/i18n';
import { areaLabel, formatLabel } from '@/lib/match/league-directory';
import { ISO_DAYS, LEVEL_MAX, LEVEL_MIN, type BrowseFilters } from '@/lib/match/opponent';
import { makeStyles } from '@/lib/theme';

export type BrowseFilterSheetProps = {
  visible: boolean;
  onClose: () => void;
  value: BrowseFilters;
  /** The server's cities (city_centres). */
  cities: string[];
  onApply: (filters: BrowseFilters) => void;
};

const LEVELS = Array.from({ length: LEVEL_MAX - LEVEL_MIN + 1 }, (_, i) => LEVEL_MIN + i);

export function BrowseFilterSheet({ visible, onClose, value, cities, onApply }: BrowseFilterSheetProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { height } = useWindowDimensions();
  const [draft, setDraft] = useState<BrowseFilters>(value);
  useEffect(() => {
    if (visible) setDraft(value);
    // Start again from the filters each time the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const toggle = <K extends keyof BrowseFilters>(key: K, v: BrowseFilters[K]) =>
    setDraft((d) => ({ ...d, [key]: d[key] === v ? null : v }));

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('stats.opponent.filter.title')}
      // R5a fix 5: a drag over the filters scrolls them and never closes the sheet.
      closeOnSwipe="handle"
      primaryAction={{ label: t('stats.opponent.filter.seeResults'), onPress: () => onApply(draft), testID: 'browse-teams-see-results' }}
      secondaryAction={{ label: t('stats.opponent.filter.reset'), onPress: () => onApply({}), testID: 'browse-teams-reset' }}>
      <ScrollView style={{ maxHeight: height * SHEET_SHARE }} contentContainerStyle={styles.sections}>
        <Section title={t('stats.opponent.filter.format')}>
          {PITCH_FORMATS.map((f) => (
            <Chip key={f} label={formatLabel(f)} selected={draft.format === f} onPress={() => toggle('format', f)} testID={`browse-teams-format-${f}`} />
          ))}
        </Section>
        {cities.length > 0 ? (
          <Section title={t('stats.opponent.filter.area')}>
            {cities.map((c) => (
              <Chip key={c} label={areaLabel(c)} selected={draft.city === c} onPress={() => toggle('city', c)} testID={`browse-teams-city-${c}`} />
            ))}
          </Section>
        ) : null}
        <Section title={t('stats.opponent.filter.day')}>
          {ISO_DAYS.map((d) => (
            <Chip key={d.day} label={d.label} selected={draft.day === d.day} onPress={() => toggle('day', d.day)} testID={`browse-teams-day-${d.day}`} />
          ))}
        </Section>
        <Section title={t('stats.opponent.filter.levelFrom')}>
          {LEVELS.map((l) => (
            <Chip
              key={l}
              label={String(l)}
              tabular
              selected={draft.levelMin === l}
              disabled={draft.levelMax != null && l > draft.levelMax}
              onPress={() => toggle('levelMin', l)}
              testID={`browse-teams-level-min-${l}`}
            />
          ))}
        </Section>
        <Section title={t('stats.opponent.filter.levelTo')}>
          {LEVELS.map((l) => (
            <Chip
              key={l}
              label={String(l)}
              tabular
              selected={draft.levelMax === l}
              disabled={draft.levelMin != null && l < draft.levelMin}
              onPress={() => toggle('levelMax', l)}
              testID={`browse-teams-level-max-${l}`}
            />
          ))}
        </Section>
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
