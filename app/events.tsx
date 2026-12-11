// S10B: Events ("Join an event" on Home; Playtomic 06). Search, then the chips
// Format, Day and Type; a card per event with date | time, name,
// "Tournament", format, teams "9/16", venue and "€12 per player", all from
// the server (list_tournaments). A card opens the tournament page, where
// Register team is while sign-up is open. Futty Redesign 2 (R4b): a card per
// event with a trophy circle, its facts as grey pills (one fact each), and a
// small "Join" pill while sign-up is open that opens the same page.
//
// La Rouleta (moved to Anghelo, 10 December): the public La Rouletas
// (la_rouleta_open_list) are mixed in by date, with their own card facts
// (lib/events laRouletaCard) and the Type filter's "La Rouleta". A La Rouleta
// card and its Join open the La Rouleta join page.
//
// 9A Futty Night (spec 15 section 0.2.1): a La Rouleta's icon is in the
// events colour; a tournament's icon and its "Tournament" label are in the
// leagues colour. The other facts stay grey and the cards stay neutral.
import { router, Stack } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, ScrollView, TextInput, View } from 'react-native';

import { useTextScale } from '@/lib/use-text-scale';
import { FeaturePill, TintCircle } from '@/components/home/tint-circle';
import { Button, Card, Chip, EmptyState, ListRow, Sheet, SkeletonBlock, StatusPill, Text } from '@/components/ui';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { keepLastWords } from '@/lib/community-feed';
import {
  eventItemCard,
  eventItemDay,
  eventItemFormat,
  eventItemRoute,
  eventItems,
  type EventCard,
  type EventFilters,
  type EventItem,
  filterEventItems,
  listOpenLaRouletas,
} from '@/lib/events';
import { useLoad } from '@/lib/booking-search';
import { signUpLabel, tournamentStatusLabel, type TournamentHeader } from '@/lib/match/tournament-api';
import { useTournaments } from '@/lib/match/use-tournament';
import { makeStyles, useTheme } from '@/lib/theme';
import { keyboardListProps, keyboardScrollProps, searchInputProps, useKeyboardInset } from '@/lib/keyboard';
import { useTranslation } from '@/lib/i18n';
import { formatDate } from '@/lib/i18n/format';
import { byFormatSize } from '@/lib/i18n/game-format';
import { formatLabel } from '@/lib/match/league-directory';

type Open = 'format' | 'day' | 'type' | null;

const NO_FILTERS: EventFilters = { query: '', format: null, day: null, type: null };

/** A La Rouleta's name is its type: a type pill would only repeat the heading. */
const typeFact = (card: EventCard) => (card.type === card.name ? null : card.type);

/** The card's facts, one per pill: the day and the time are two ("Sun 6 Dec | 10:00"). */
export function eventFacts(card: EventCard): string[] {
  return [...card.when.split(' | '), typeFact(card), card.format, card.teams, card.place, card.price, card.deadline].filter(
    (f): f is string => !!f && !!f.trim(),
  );
}

/** Join shows on a tournament open for sign-up, and on every listed La Rouleta
 *  (the server lists only those still taking teams). */
function itemCanJoin(item: EventItem): boolean {
  return item.kind === 'la_rouleta' || canJoin(item.tournament);
}

async function loadOpenLaRouletas() {
  const { rows, error } = await listOpenLaRouletas();
  if (error) throw new Error(error);
  return rows;
}

/** Join shows only while the tournament says "Sign-up open" (its sign-up status, never a guess). */
export function canJoin(t: Pick<TournamentHeader, 'status' | 'signUp'>): boolean {
  return tournamentStatusLabel(t) === signUpLabel('open');
}

const dayLabel = (day: string) =>
  formatDate(new Date(`${day}T12:00:00Z`), { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });

export default function EventsScreen() {
  const { t } = useTranslation();
  const keyboardInset = useKeyboardInset();
  const styles = useStyles();
  const { colors, maxFontSizeMultiplier } = useTheme();
  const { large } = useTextScale();
  const list = useTournaments();
  const loadRouletas = useCallback(loadOpenLaRouletas, []);
  const rouletas = useLoad('la-rouleta-open', loadRouletas, { keepOnReload: true });
  const [filters, setFilters] = useState<EventFilters>(NO_FILTERS);
  const [open, setOpen] = useState<Open>(null);
  const [refreshing, setRefreshing] = useState(false);

  const status =
    list.status === 'error' || rouletas.state.status === 'error'
      ? 'error'
      : list.status === 'loading' || rouletas.state.status === 'loading'
        ? 'loading'
        : 'ready';
  const all = useMemo(
    () =>
      list.status === 'ready' && rouletas.state.status === 'ready' ? eventItems(list.tournaments, rouletas.state.data) : [],
    [list, rouletas.state],
  );
  const shown = useMemo(() => filterEventItems(all, filters), [all, filters]);
  // By player count, never as text: 5×5 before 11×11 (WORDS-GREEK-GAMES).
  const formats = useMemo(() => [...new Set(all.map(eventItemFormat))].sort(byFormatSize), [all]);
  const days = useMemo(() => [...new Set(all.flatMap((e) => eventItemDay(e) ?? []))].sort(), [all]);

  async function reloadAll() {
    await Promise.all([list.reload(), rouletas.reload()]);
  }

  async function refresh() {
    setRefreshing(true);
    await reloadAll();
    setRefreshing(false);
  }

  const pick = (change: Partial<EventFilters>) => {
    setFilters((f) => ({ ...f, ...change }));
    setOpen(null);
  };

  let body;
  if (status === 'loading') {
    body = (
      <View testID="events-loading" style={styles.list}>
        <SkeletonBlock width="100%" height={space.xxl * 4} />
        <SkeletonBlock width="100%" height={space.xxl * 4} />
      </View>
    );
  } else if (status === 'error') {
    body = (
      <EmptyState
        icon="exclamationmark.circle.fill"
        message={t('leagues.events.loadFailed')}
        action={{ label: t('ui.tryAgain'), onPress: () => void reloadAll() }}
      />
    );
  } else if (all.length === 0) {
    body = (
      <EmptyState
        icon="flag.fill"
        message={t('leagues.events.empty')}
        feature="events"
        action={{ label: t('leagues.events.viewLeagues'), onPress: () => router.push('/leagues') }}
      />
    );
  } else {
    body = (
      <FlatList
        testID="events-list"
        data={shown}
        keyExtractor={(e) => `${e.kind}-${e.id}`}
        contentContainerStyle={styles.list}
        {...keyboardListProps}
        {...keyboardScrollProps}
        style={{ marginBottom: keyboardInset }}
        onRefresh={refresh}
        refreshing={refreshing}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text variant="headline">{t('leagues.events.noneFound')}</Text>
            <Button testID="events-clear" label={t('leagues.events.clearFilters')} variant="secondary" onPress={() => setFilters(NO_FILTERS)} />
          </View>
        }
        renderItem={({ item }) => {
          const card = eventItemCard(item);
          const open = () => router.push(eventItemRoute(item));
          const join = itemCanJoin(item) ? (
            <Button
              testID={`events-join-${card.id}`}
              label={t('leagues.events.join')}
              accessibilityLabel={t('leagues.events.joinName', { name: card.name })}
              size="sm"
              onPress={open}
            />
          ) : null;
          return (
            <Card
              testID={`events-card-${card.id}`}
              onPress={open}
              accessibilityLabel={[card.name, card.when, card.place, card.price].filter(Boolean).join(', ')}>
              <View style={styles.card}>
                <View style={styles.head}>
                  {item.kind === 'la_rouleta' ? (
                    <TintCircle icon="soccerball" tone="events" />
                  ) : (
                    <TintCircle icon="trophy.fill" tone="leagues" />
                  )}
                  <Text variant="headline" style={styles.flex}>
                    {keepLastWords(card.name)}
                  </Text>
                  {large ? null : join}
                </View>
                <View style={styles.facts}>
                  {eventFacts(card).map((fact, i) =>
                    // A tournament's type is a leagues label (a La Rouleta has none).
                    item.kind === 'tournament' && fact === typeFact(card) ? (
                      <FeaturePill key={`${i}-${fact}`} label={fact} feature="leagues" testID={`events-fact-${card.id}`} />
                    ) : (
                      <StatusPill key={`${i}-${fact}`} label={fact} size="sm" testID={`events-fact-${card.id}`} />
                    ),
                  )}
                </View>
                {large && join ? (
                  <View testID={`events-below-${card.id}`} style={styles.below}>
                    {join}
                  </View>
                ) : null}
              </View>
            </Card>
          );
        }}
      />
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: t('leagues.events.title') }} />
      <View style={styles.screen} testID="events-screen">
        <View style={styles.top}>
          <TextInput
            testID="events-search"
            accessibilityLabel={t('leagues.events.search')}
            placeholder={t('leagues.events.searchPlaceholder')}
            placeholderTextColor={colors.inkMuted}
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            value={filters.query}
            onChangeText={(query) => setFilters((f) => ({ ...f, query }))}
            autoCorrect={false}
            {...searchInputProps}
            style={styles.search}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            <Chip
              testID="events-chip-format"
              label={filters.format ? formatLabel(filters.format) : t('leagues.events.format')}
              selected={filters.format !== null}
              onPress={() => setOpen('format')}
            />
            <Chip
              testID="events-chip-day"
              label={filters.day ? dayLabel(filters.day) : t('leagues.events.day')}
              selected={filters.day !== null}
              onPress={() => setOpen('day')}
            />
            <Chip
              testID="events-chip-type"
              label={t(
                filters.type === 'la_rouleta'
                  ? 'laRouleta.title'
                  : filters.type
                    ? 'leagues.events.tournament'
                    : 'leagues.events.type',
              )}
              selected={filters.type !== null}
              onPress={() => setOpen('type')}
            />
          </ScrollView>
        </View>
        {body}
      </View>

      <Sheet visible={open === 'format'} onClose={() => setOpen(null)} title={t('leagues.events.format')}>
        <ListRow testID="events-format-any" title={t('leagues.events.anyFormat')} onPress={() => pick({ format: null })} />
        {formats.map((f) => (
          <ListRow key={f} testID={`events-format-${f}`} title={formatLabel(f)} onPress={() => pick({ format: f })} />
        ))}
      </Sheet>
      <Sheet visible={open === 'day'} onClose={() => setOpen(null)} title={t('leagues.events.day')}>
        <ListRow testID="events-day-any" title={t('leagues.events.anyDay')} onPress={() => pick({ day: null })} />
        {days.map((d) => (
          <ListRow key={d} testID={`events-day-${d}`} title={dayLabel(d)} onPress={() => pick({ day: d })} />
        ))}
      </Sheet>
      <Sheet visible={open === 'type'} onClose={() => setOpen(null)} title={t('leagues.events.type')}>
        <ListRow testID="events-type-any" title={t('leagues.events.anyType')} onPress={() => pick({ type: null })} />
        <ListRow testID="events-type-tournament" title={t('leagues.events.tournament')} onPress={() => pick({ type: 'tournament' })} />
        <ListRow testID="events-type-la-rouleta" title={t('laRouleta.title')} onPress={() => pick({ type: 'la_rouleta' })} />
      </Sheet>
    </>
  );
}

const useStyles = makeStyles(({ colors, type, hairline }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  top: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.md },
  search: {
    ...type.body,
    minHeight: controlSize.input,
    borderRadius: radius.pill,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: space.lg,
    color: colors.ink,
  },
  chips: { gap: space.sm },
  list: { padding: space.lg, paddingTop: 0, gap: space.md, paddingBottom: space.xxl * 3 },
  card: { gap: space.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  below: { flexDirection: 'row', justifyContent: 'flex-end' },
  flex: { flex: 1 },
  empty: { alignItems: 'center', gap: space.md, paddingVertical: space.xxl },
}));
