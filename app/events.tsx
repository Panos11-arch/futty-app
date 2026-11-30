// S10B: Events ("Join an event" on Home; Playtomic 06). Search, then the chips
// Format, Day and Type; a card per event with date | time, name,
// "Tournament", format, teams "9/16", venue and "€12 per player", all from
// the server (list_tournaments). A card opens the tournament page, where
// Register team is while sign-up is open.
import { router, Stack } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, ScrollView, TextInput, View } from 'react-native';

import { Button, Card, Chip, EmptyState, ListRow, Sheet, SkeletonBlock, Text } from '@/components/ui';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { radius, space } from '@/constants/futty-theme';
import { eventCard, eventRoute, type EventFilters, filterEvents, upcomingEvents } from '@/lib/events';
import { useTournaments } from '@/lib/match/use-tournament';
import { makeStyles, useTheme } from '@/lib/theme';
import { keyboardListProps, keyboardScrollProps, searchInputProps, useKeyboardInset } from '@/lib/keyboard';

type Open = 'format' | 'day' | 'type' | null;

const NO_FILTERS: EventFilters = { query: '', format: null, day: null, type: null };

const dayLabel = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });

export default function EventsScreen() {
  const keyboardInset = useKeyboardInset();
  const styles = useStyles();
  const { colors, maxFontSizeMultiplier } = useTheme();
  const list = useTournaments();
  const [filters, setFilters] = useState<EventFilters>(NO_FILTERS);
  const [open, setOpen] = useState<Open>(null);
  const [refreshing, setRefreshing] = useState(false);

  const all = useMemo(() => (list.status === 'ready' ? upcomingEvents(list.tournaments) : []), [list]);
  const shown = useMemo(() => filterEvents(all, filters), [all, filters]);
  const formats = useMemo(() => [...new Set(all.map((t) => t.format))].sort(), [all]);
  const days = useMemo(() => [...new Set(all.flatMap((t) => (t.startDate ? [t.startDate] : [])))].sort(), [all]);

  async function refresh() {
    setRefreshing(true);
    await list.reload();
    setRefreshing(false);
  }

  const pick = (change: Partial<EventFilters>) => {
    setFilters((f) => ({ ...f, ...change }));
    setOpen(null);
  };

  let body;
  if (list.status === 'loading') {
    body = (
      <View testID="events-loading" style={styles.list}>
        <SkeletonBlock width="100%" height={space.xxl * 4} />
        <SkeletonBlock width="100%" height={space.xxl * 4} />
      </View>
    );
  } else if (list.status === 'error') {
    body = (
      <EmptyState
        icon="exclamationmark.circle.fill"
        message="Couldn’t load events."
        action={{ label: 'Try again', onPress: () => void list.reload() }}
      />
    );
  } else if (all.length === 0) {
    body = <EmptyState icon="flag.fill" message="No events yet" action={{ label: 'View leagues', onPress: () => router.push('/leagues') }} />;
  } else {
    body = (
      <FlatList
        testID="events-list"
        data={shown}
        keyExtractor={(t) => t.id}
        contentContainerStyle={styles.list}
        {...keyboardListProps}
        {...keyboardScrollProps}
        style={{ marginBottom: keyboardInset }}
        onRefresh={refresh}
        refreshing={refreshing}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text variant="headline">No events found</Text>
            <Button testID="events-clear" label="Clear filters" variant="secondary" onPress={() => setFilters(NO_FILTERS)} />
          </View>
        }
        renderItem={({ item }) => {
          const card = eventCard(item);
          return (
            <Card
              testID={`events-card-${card.id}`}
              onPress={() => router.push(eventRoute(card.id))}
              accessibilityLabel={[card.name, card.when, card.place, card.price].filter(Boolean).join(', ')}>
              <View style={styles.card}>
                <Text variant="caption" tone="inkMuted" tabular>
                  {card.when}
                </Text>
                <Text variant="headline">{card.name}</Text>
                <View style={styles.facts}>
                  <Text variant="callout">{card.type}</Text>
                  <Text variant="callout">{card.format}</Text>
                  <Text variant="callout" tabular>
                    {card.teams}
                  </Text>
                </View>
                <View style={styles.facts}>
                  <Text variant="callout" tone="inkMuted" style={styles.flex}>
                    {card.place}
                  </Text>
                  {card.price ? (
                    <Text variant="callout" tabular>
                      {card.price}
                    </Text>
                  ) : null}
                </View>
              </View>
            </Card>
          );
        }}
      />
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: 'Events' }} />
      <View style={styles.screen} testID="events-screen">
        <View style={styles.top}>
          <TextInput
            testID="events-search"
            accessibilityLabel="Search events"
            placeholder="Search"
            placeholderTextColor={colors.inkMuted}
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            value={filters.query}
            onChangeText={(query) => setFilters((f) => ({ ...f, query }))}
            autoCorrect={false}
            {...searchInputProps}
            style={styles.search}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            <Chip testID="events-chip-format" label={filters.format ?? 'Format'} selected={filters.format !== null} onPress={() => setOpen('format')} />
            <Chip testID="events-chip-day" label={filters.day ? dayLabel(filters.day) : 'Day'} selected={filters.day !== null} onPress={() => setOpen('day')} />
            <Chip testID="events-chip-type" label={filters.type ? 'Tournament' : 'Type'} selected={filters.type !== null} onPress={() => setOpen('type')} />
          </ScrollView>
        </View>
        {body}
      </View>

      <Sheet visible={open === 'format'} onClose={() => setOpen(null)} title="Format">
        <ListRow testID="events-format-any" title="Any format" onPress={() => pick({ format: null })} />
        {formats.map((f) => (
          <ListRow key={f} testID={`events-format-${f}`} title={f} onPress={() => pick({ format: f })} />
        ))}
      </Sheet>
      <Sheet visible={open === 'day'} onClose={() => setOpen(null)} title="Day">
        <ListRow testID="events-day-any" title="Any day" onPress={() => pick({ day: null })} />
        {days.map((d) => (
          <ListRow key={d} testID={`events-day-${d}`} title={dayLabel(d)} onPress={() => pick({ day: d })} />
        ))}
      </Sheet>
      <Sheet visible={open === 'type'} onClose={() => setOpen(null)} title="Type">
        <ListRow testID="events-type-any" title="Any type" onPress={() => pick({ type: null })} />
        <ListRow testID="events-type-tournament" title="Tournament" onPress={() => pick({ type: 'tournament' })} />
      </Sheet>
    </>
  );
}

const useStyles = makeStyles(({ colors, type, hairline }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  top: {
    backgroundColor: colors.surface,
    padding: space.lg,
    gap: space.md,
    borderBottomWidth: hairline,
    borderBottomColor: colors.border,
  },
  search: {
    ...type.body,
    minHeight: MIN_TOUCH,
    borderRadius: radius.control,
    backgroundColor: colors.fill,
    paddingHorizontal: space.lg,
    color: colors.ink,
  },
  chips: { gap: space.sm },
  list: { padding: space.lg, gap: space.md, paddingBottom: space.xxl },
  card: { gap: space.xs },
  facts: { flexDirection: 'row', alignItems: 'baseline', gap: space.md },
  flex: { flex: 1 },
  empty: { alignItems: 'center', gap: space.md, paddingVertical: space.xxl },
}));
