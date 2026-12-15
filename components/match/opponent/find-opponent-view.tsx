// S20C: Find me an opponent. Side A's captain picks one of his half-pitch
// bookings that still needs opposition, starts the search, and follows it:
// Searching, Offer out (opens the card), or none left ("Widen to ±2", "Post
// it publicly"). With no such booking: one line and Book a pitch, then a
// line pointing to Find a match for other people's games (bug hunt 15
// Dec, bug 6). Every state and rule comes from the server
// (opponent_request_status). R1 (Futty Redesign 2, 02 Find opponent): a
// night hero while searching, the booking as a card, pills for the actions.
import { FlatList, RefreshControl, ScrollView, View } from 'react-native';

import { FactPill, FactRow } from '@/components/booking/booking-pills';
import { Button, Card, EmptyState, IconSymbol, ListRow, SectionHeader, SkeletonBlock, SkeletonText, StatusPill, Text } from '@/components/ui';
import { ICON } from '@/components/ui/foundation';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { ChoiceRow } from '@/components/booking/book-search/choice-row';
import type { PlayAsTeam } from '@/lib/booking-opposition';
import type { PublishableBooking } from '@/lib/booking-posts';
import { slotLabel, type LoadState } from '@/lib/booking-search';
import { t as tNow, useTranslation } from '@/lib/i18n';
import { formatLabel } from '@/lib/match/league-directory';
import type { OpponentRequest } from '@/lib/match/opponent';
import { makeStyles, useTheme } from '@/lib/theme';

/** N4b-5c: the "none left" line, in the language shown now. */
export function noneLeftLine(): string {
  return tNow('stats.opponent.find.noneLeft');
}

/** The line as it was when the app started (tests/opponent pins its English);
 *  the screen shows noneLeftLine(), read when shown. */
export const NONE_LEFT_LINE = noneLeftLine();

export type FindOpponentViewProps = {
  bookings: LoadState<PublishableBooking[]>;
  /** The booking being matched; null while he picks one. */
  selectedId: string | null;
  /** Its summary, when it's in the list (a notification's booking may have left it). */
  selected: PublishableBooking | null;
  /** The search for the selected booking; null before one is picked. */
  status: LoadState<OpponentRequest> | null;
  busy: boolean;
  error: string | null;
  /** The booking's opposition is already posted publicly. */
  posted: boolean;
  /** More than one booking to choose from. */
  canChange: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  onRetry: () => void;
  onSelect: (bookingId: string) => void;
  onChange: () => void;
  onStart: () => void;
  onWiden: () => void;
  onPost: () => void;
  /** Asks "Stop looking?" first (the screen), then stop_looking. */
  onStop: () => void;
  /** Closed search: open the Play as picker before searching again. */
  onChangePlayAs: () => void;
  onOpenOffer: (offerId: string) => void;
  onOpenBooking: (bookingId: string) => void;
  onBook: () => void;
  /** Bug hunt 15 Dec, bug 6: other people's games (Find a match). */
  onFindMatch: () => void;
  /** PR 287 Play as: shown only once the server says side A has no team
   *  (request_opponent: no_side_a_team); the teams from my_play_as_teams. */
  playAs: LoadState<PlayAsTeam[]> | null;
  playAsTeamId: string | null;
  onSelectPlayAs: (teamId: string) => void;
  /** Set the team, then start the search. */
  onPlayAsStart: () => void;
  /** R1: he captains no team: open the new-team sheet (and come back here). */
  onMakeTeam?: () => void;
};

const bookingTitle = (b: PublishableBooking) => slotLabel(b.booking_day, b.start_time, b.end_time);
const bookingSubtitle = (b: PublishableBooking) => [b.venue_name, b.pitch_label, formatLabel(b.format)].filter(Boolean).join(' · ');
/** The selected booking's facts, one pill each: "Thu 3 Dec", "17:30–18:30",
 *  the venue, the pitch and the format. */
const bookingFacts = (b: PublishableBooking) =>
  [...bookingTitle(b).split(' · '), b.venue_name, b.pitch_label, formatLabel(b.format)].filter((f): f is string => Boolean(f));

export function FindOpponentView(props: FindOpponentViewProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const { bookings, selected, selectedId } = props;

  if (!selectedId && bookings.status === 'loading') {
    return (
      <View style={styles.screen} testID="find-opponent-skeleton">
        <View style={styles.content}>
          <SkeletonText lines={1} variant="headline" />
          <SkeletonBlock width="100%" height={72} />
          <SkeletonBlock width="100%" height={72} />
        </View>
      </View>
    );
  }
  if (!selectedId && bookings.status === 'error') {
    return (
      <View style={styles.screen} testID="find-opponent-error">
        <EmptyState icon="exclamationmark.circle.fill" message={bookings.message} action={{ label: t('ui.tryAgain'), onPress: props.onRetry }} />
      </View>
    );
  }
  if (!selectedId && bookings.status === 'ready' && bookings.data.length === 0) {
    return (
      <View style={styles.screen} testID="find-opponent-empty">
        <EmptyState icon="calendar" message={t('stats.opponent.noBooking')} action={{ label: t('nav.titles.book'), onPress: props.onBook }} />
        {/* Bug hunt 15 Dec, bug 6: this screen is only your own half pitches;
            other people's games that need a team are on Find a match. */}
        <View style={styles.others} testID="find-opponent-others">
          <Text variant="body" tone="inkMuted" style={styles.centerText}>
            {t('stats.opponent.othersGames')}
          </Text>
          <View style={styles.othersAction}>
            <Button label={t('home.actions.findMatch')} variant="secondary" onPress={props.onFindMatch} />
          </View>
        </View>
      </View>
    );
  }
  if (!selectedId && bookings.status === 'ready') {
    return (
      <View style={styles.screen}>
        <FlatList
          testID="find-opponent-bookings"
          data={bookings.data}
          keyExtractor={(b) => b.booking_id}
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={props.refreshing} onRefresh={props.onRefresh} />}
          ListHeaderComponent={
            <Text variant="title" accessibilityRole="header">
              {t('stats.opponent.find.pickBooking')}
            </Text>
          }
          renderItem={({ item }) => (
            <Card padded={false}>
              <ListRow
                title={bookingTitle(item)}
                subtitle={bookingSubtitle(item)}
                chevron
                onPress={() => props.onSelect(item.booking_id)}
                testID={`find-opponent-booking-${item.booking_id}`}
              />
            </Card>
          )}
        />
      </View>
    );
  }


  const searching = props.status?.status === 'ready' && props.status.data.status === 'searching' && !props.playAs;
  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={props.refreshing} onRefresh={props.onRefresh} />}>
        {searching ? <SearchingHero format={selected?.format ?? null} /> : null}
        {selected ? (
          <View testID="find-opponent-booking" style={styles.bookingCard}>
            <View style={styles.bookingIcon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <IconSymbol name="clock.fill" size={ICON.regular} color={colors.ink} />
            </View>
            {/* R5b: day, time, venue, pitch and format as fact pills that
                wrap, never cut (Panos's testing, 3 December). */}
            <View
              testID="find-opponent-booking-facts"
              accessible
              accessibilityLabel={[bookingTitle(selected), selected.venue_name, selected.pitch_label, formatLabel(selected.format)]
                .filter(Boolean)
                .join(', ')}
              style={[styles.grow, styles.row]}>
              {bookingFacts(selected).map((fact) => (
                <View key={fact} style={styles.fact}>
                  <Text variant="callout" tabular>
                    {fact}
                  </Text>
                </View>
              ))}
            </View>
            {props.canChange ? (
              <Button label={t('stats.opponent.find.change')} variant="secondary" size="sm" onPress={props.onChange} testID="find-opponent-change" />
            ) : null}
          </View>
        ) : null}
        {props.playAs ? <PlayAsPicker {...props} /> : <SearchState {...props} />}
        {props.error ? (
          <Text variant="callout" tone="danger" accessibilityLiveRegion="polite" testID="find-opponent-error-line">
            {props.error}
          </Text>
        ) : null}
      </ScrollView>
    </View>
  );
}

/** The one night hero while searching (02 Find opponent): rings round a
 *  green circle, "Searching" and the booking's format as a translucent pill. */
function SearchingHero({ format }: { format: string | null }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  return (
    <View testID="find-opponent-searching" style={styles.hero}>
      <View style={styles.rings} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={[styles.ring, styles.ringOuter]} />
        <View style={[styles.ring, styles.ringMiddle]} />
        <View style={styles.core}>
          <IconSymbol name="magnifyingglass" size={ICON.large} color={colors.greenInk} />
        </View>
      </View>
      <Text variant="display" tone="onNight" accessibilityRole="header" accessibilityLiveRegion="polite">
        {t('stats.opponent.find.searching')}
      </Text>
      {format ? (
        <FactRow>
          <FactPill onNight label={formatLabel(format)} />
        </FactRow>
      ) : null}
    </View>
  );
}

function PlayAsPicker({ playAs, playAsTeamId, busy, onSelectPlayAs, onPlayAsStart, onMakeTeam }: FindOpponentViewProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  if (!playAs || playAs.status === 'loading') return <SkeletonBlock width="100%" height={96} />;
  if (playAs.status === 'error') {
    return (
      <Text variant="callout" tone="danger" testID="find-opponent-play-as-error">
        {playAs.message}
      </Text>
    );
  }
  if (playAs.data.length === 0) {
    // R1: who may look for an opponent stays the server's rule; this only
    // opens the existing new-team sheet and comes back here.
    return (
      <View style={styles.group}>
        <Text variant="callout" tone="danger" testID="find-opponent-play-as-none">
          {t('stats.opponent.find.captainFirst')}
        </Text>
        {onMakeTeam ? (
          <View style={styles.row}>
            <Button label={t('leagues.register.makeTeam')} icon="plus" onPress={onMakeTeam} testID="find-opponent-make-team" />
          </View>
        ) : null}
      </View>
    );
  }
  return (
    <View style={styles.group} testID="find-opponent-play-as">
      <SectionHeader title={t('stats.opponent.playAs')} />
      <View style={styles.card}>
        {playAs.data.map((t) => (
          <ChoiceRow
            key={t.team_id}
            kind="radio"
            title={t.name}
            checked={playAsTeamId === t.team_id}
            onPress={() => onSelectPlayAs(t.team_id)}
            testID={`find-opponent-play-as-${t.team_id}`}
          />
        ))}
      </View>
      <Button
        label={t('stats.opponent.find.findOpponent')}
        size="lg"
        onPress={onPlayAsStart}
        loading={busy}
        disabled={busy || playAsTeamId === null}
        fullWidth
        testID="find-opponent-play-as-start"
      />
    </View>
  );
}

function SearchState({
  status,
  busy,
  posted,
  onRetry,
  onStart,
  onWiden,
  onPost,
  onStop,
  onChangePlayAs,
  onOpenOffer,
  onOpenBooking,
}: FindOpponentViewProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  if (!status || status.status === 'loading') {
    return <SkeletonBlock width="100%" height={96} />;
  }
  if (status.status === 'error') {
    return (
      <View style={styles.group} testID="find-opponent-status-error">
        <Text variant="callout" tone="danger">
          {status.message}
        </Text>
        <View style={styles.row}>
          <Button label={t('ui.tryAgain')} variant="secondary" onPress={onRetry} testID="find-opponent-retry" />
        </View>
      </View>
    );
  }
  const request = status.data;
  // PR 290: an open search can be stopped, until side B agrees (and pays).
  const stop = (
    <View style={styles.center}>
      <Button label={t('stats.opponent.find.stopLooking')} variant="plain" onPress={onStop} disabled={busy} testID="find-opponent-stop" />
    </View>
  );
  switch (request.status) {
    case 'searching':
      // The hero above says Searching.
      return stop;
    case 'offered':
      return (
        <View style={styles.group}>
          <ListRow
            variant="pill"
            title={t('stats.opponent.find.offerOut')}
            leading={{ icon: 'paperplane.fill' }}
            chevron
            onPress={() => (request.offer_id ? onOpenOffer(request.offer_id) : undefined)}
            testID="find-opponent-offer"
          />
          {request.offer_status === 'agreed' ? null : stop}
        </View>
      );
    case 'exhausted':
      return (
        <View style={styles.group} testID="find-opponent-none-left">
          <View style={styles.row}>
            <StatusPill label={noneLeftLine()} tone="warning" testID="find-opponent-none-left-line" />
          </View>
          <View style={styles.row}>
            {posted ? (
              <StatusPill label={t('stats.opponent.find.posted')} tone="positive" testID="find-opponent-posted" />
            ) : (
              <Button label={t('stats.opponent.find.post')} icon="paperplane.fill" onPress={onPost} disabled={busy} testID="find-opponent-post" />
            )}
            {(request.level_band ?? 1) < 2 ? (
              <Button label={t('stats.opponent.find.widen')} variant="secondary" onPress={onWiden} disabled={busy} testID="find-opponent-widen" />
            ) : null}
          </View>
          {stop}
        </View>
      );
    case 'matched':
      return (
        <View style={styles.group} testID="find-opponent-matched">
          <View style={styles.row}>
            <StatusPill label={t('stats.opponent.find.opponentFound')} tone="positive" />
          </View>
          <Button label={t('stats.opponent.find.openBooking')} size="lg" onPress={() => onOpenBooking(request.booking_id)} fullWidth testID="find-opponent-open-booking" />
        </View>
      );
    case 'closed':
      // Closed (stopped, or ended by the server): search again with the same
      // team, or change Play as first.
      return (
        <View style={styles.group}>
          <Button label={t('stats.opponent.find.findOpponent')} size="lg" onPress={onStart} loading={busy} disabled={busy} fullWidth testID="find-opponent-start" />
          <View style={styles.center}>
            <Button label={t('stats.opponent.find.changePlayAs')} variant="plain" onPress={onChangePlayAs} disabled={busy} testID="find-opponent-change-play-as" />
          </View>
        </View>
      );
    default:
      // none: no search yet.
      return <Button label={t('stats.opponent.find.findOpponent')} size="lg" onPress={onStart} loading={busy} disabled={busy} fullWidth testID="find-opponent-start" />;
  }
}

/** The rings round the hero's centre circle. */
const CORE = controlSize.circle.quick * 1.3;

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: space.lg, gap: space.lg },
  group: { gap: space.md },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  center: { alignItems: 'center' },
  others: { alignItems: 'center', gap: space.md, paddingHorizontal: space.lg },
  centerText: { textAlign: 'center' },
  othersAction: { flexDirection: 'row', justifyContent: 'center', alignSelf: 'stretch' },
  grow: { flex: 1 },
  // The one night hero (radius 28).
  hero: {
    backgroundColor: colors.night,
    borderRadius: radius.hero,
    paddingVertical: space.xl,
    paddingHorizontal: space.lg,
    alignItems: 'center',
    gap: space.md,
  },
  rings: { width: CORE * 2.6, height: CORE * 2.6, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', borderRadius: radius.pill, borderWidth: 1, borderColor: colors.onNightPill },
  ringOuter: { width: CORE * 2.6, height: CORE * 2.6 },
  ringMiddle: { width: CORE * 1.8, height: CORE * 1.8 },
  core: {
    width: CORE,
    height: CORE,
    borderRadius: radius.pill,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Cards: surface, radius 24.
  card: { backgroundColor: colors.surface, borderRadius: radius.card, overflow: 'hidden' },
  bookingCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: space.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  // A small grey fact pill whose words wrap inside it when they must.
  fact: {
    paddingHorizontal: space.md,
    paddingVertical: space.xs + 2,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    maxWidth: '100%',
  },
  bookingIcon: {
    width: controlSize.circle.md + space.sm,
    height: controlSize.circle.md + space.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
