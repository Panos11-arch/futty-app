// The Filter sheet (Playtomic 12): venues without free times, Area, Type,
// Format, Players per side (5-a-side where 6 v 6 is allowed), Game length
// (the lengths the server offers), "See N results" with the live count, and
// Reset.
//
// R5a (decided by Panos): Area is one pill per town, from the where-picker's
// towns in the same order, one at a time; it is the search bar's place, both
// ways (a single venue picked there shows no area). Type is one row of pills
// (both can be on); venues without free times is a switch row.
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Switch, View } from 'react-native';

import { Button, Chip, SectionHeader, Sheet, Text } from '@/components/ui';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { space } from '@/constants/futty-theme';
import { PITCH_FORMATS } from '@/lib/booking';
import { showPlayersPerSide, type BookSearchQuery, type PitchType } from '@/lib/booking-search';
import { makeStyles, useTheme } from '@/lib/theme';

export type FilterSheetProps = {
  visible: boolean;
  onClose: () => void;
  value: BookSearchQuery;
  /** What Reset goes back to (only the filter fields are taken). */
  defaults: BookSearchQuery;
  lengths: number[];
  sixOnFiveAllowed: boolean;
  /** The draft's live result count; null while counting. */
  count: number | null;
  /** The where-picker's towns, in its order (the server's search places). */
  towns: string[];
  onDraftChange: (draft: BookSearchQuery) => void;
  onApply: (draft: BookSearchQuery) => void;
};

const TYPES: { id: PitchType; label: string }[] = [
  { id: 'indoor', label: 'Indoor' },
  { id: 'outdoor', label: 'Outdoor' },
];

export function FilterSheet({
  visible,
  onClose,
  value,
  defaults,
  lengths,
  sixOnFiveAllowed,
  count,
  towns,
  onDraftChange,
  onApply,
}: FilterSheetProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    if (visible) setDraft(value);
    // Start again from the search each time the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const change = (next: BookSearchQuery) => {
    setDraft(next);
    onDraftChange(next);
  };

  const area = draft.place.kind === 'town' ? draft.place.town : null;
  const reset = () =>
    change({
      ...draft,
      // A town is the Area filter's; a single venue stays as it was picked.
      place: draft.place.kind === 'town' ? { kind: 'all' } : draft.place,
      includeUnavailable: defaults.includeUnavailable,
      types: defaults.types,
      format: defaults.format,
      playersPerSide: defaults.playersPerSide,
      minutes: defaults.minutes,
    });

  const label = count === null ? 'See results' : `See ${count} ${count === 1 ? 'result' : 'results'}`;

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Filter"
      primaryAction={{ label, testID: 'book-filter-see-results', onPress: () => onApply(draft) }}>
      <ScrollView testID="book-filter-scroll" style={styles.scroll} contentContainerStyle={styles.content}>
        <View style={styles.reset}>
          <Button testID="book-filter-reset" label="Reset" variant="plain" size="compact" onPress={reset} />
        </View>
        <Pressable
          testID="book-filter-unavailable"
          accessibilityRole="switch"
          accessibilityLabel="Show venues without free times"
          accessibilityState={{ checked: draft.includeUnavailable }}
          onPress={() => change({ ...draft, includeUnavailable: !draft.includeUnavailable })}
          style={styles.switchRow}>
          <Text variant="body" style={styles.grow}>
            Show venues without free times
          </Text>
          <Switch
            testID="book-filter-unavailable-switch"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            value={draft.includeUnavailable}
            onValueChange={(on) => change({ ...draft, includeUnavailable: on })}
            trackColor={{ true: colors.brand, false: colors.border }}
            thumbColor={colors.surface}
          />
        </Pressable>

        {towns.length > 0 ? (
          <>
            <SectionHeader title="Area" />
            <View style={styles.wrap}>
              {towns.map((town) => (
                <Chip
                  key={town}
                  testID={`book-filter-area-${town}`}
                  label={town}
                  selected={town === area}
                  onPress={() => change({ ...draft, place: town === area ? { kind: 'all' } : { kind: 'town', town } })}
                />
              ))}
            </View>
          </>
        ) : null}

        <SectionHeader title="Type" />
        <View style={styles.wrap}>
          {TYPES.map((t) => {
            const on = draft.types.includes(t.id);
            return (
              <Chip
                key={t.id}
                testID={`book-filter-type-${t.id}`}
                label={t.label}
                selected={on}
                onPress={() => change({ ...draft, types: on ? draft.types.filter((x) => x !== t.id) : [...draft.types, t.id] })}
              />
            );
          })}
        </View>

        <SectionHeader title="Format" />
        <View style={styles.wrap}>
          {PITCH_FORMATS.map((f) => (
            <Chip
              key={f}
              testID={`book-filter-format-${f}`}
              label={f}
              selected={f === draft.format}
              onPress={() => change({ ...draft, format: f, playersPerSide: f === draft.format ? draft.playersPerSide : 5 })}
            />
          ))}
        </View>

        {showPlayersPerSide(draft.format, sixOnFiveAllowed) ? (
          <>
            <SectionHeader title="Players per side" />
            <View style={styles.wrap}>
              {([5, 6] as const).map((n) => (
                <Chip
                  key={n}
                  testID={`book-filter-pps-${n}`}
                  label={`${n} v ${n}`}
                  selected={n === draft.playersPerSide}
                  onPress={() => change({ ...draft, playersPerSide: n })}
                />
              ))}
            </View>
          </>
        ) : null}

        <SectionHeader title="Game length" />
        <View style={styles.wrap}>
          {lengths.map((m) => (
            <Chip
              key={m}
              testID={`book-length-${m}`}
              label={`${m} min`}
              tabular
              selected={m === draft.minutes}
              onPress={() => change({ ...draft, minutes: m })}
            />
          ))}
        </View>
      </ScrollView>
    </Sheet>
  );
}

const useStyles = makeStyles(() => ({
  // As tall as the options, up to what the sheet has room for (it stops
  // below the status bar); then it shrinks and scrolls above "See N
  // results". A fixed 460pt cut Game length off at the button on phones
  // that had room for it (e2e, 1 December).
  scroll: { flexShrink: 1 },
  content: { gap: space.sm, paddingBottom: space.md },
  reset: { alignItems: 'flex-end' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: MIN_TOUCH },
  grow: { flex: 1 },
}));
