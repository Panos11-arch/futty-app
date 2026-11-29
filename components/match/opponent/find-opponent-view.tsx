// S20C: Find me an opponent. Side A's captain picks one of his half-pitch
// bookings that still needs opposition, starts the search, and follows it:
// Searching, Offer out (opens the card), or none left ("Widen to ±2", "Post
// it publicly"). With no such booking: one line and Book a pitch. Every state
// and rule comes from the server (opponent_request_status).
import { ActivityIndicator, FlatList, RefreshControl, ScrollView, View } from 'react-native';

import { Button, Card, EmptyState, ListRow, SkeletonBlock, SkeletonText, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { ChoiceRow } from '@/components/booking/book-search/choice-row';
import type { PlayAsTeam } from '@/lib/booking-opposition';
import type { PublishableBooking } from '@/lib/booking-posts';
import { slotLabel, type LoadState } from '@/lib/booking-search';
import type { OpponentRequest } from '@/lib/match/opponent';
import { makeStyles, useTheme } from '@/lib/theme';

export const NONE_LEFT_LINE = "No team at your level is free yet. We're still looking.";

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
  /** PR 287 Play as: shown only once the server says side A has no team
   *  (request_opponent: no_side_a_team); the teams from my_play_as_teams. */
  playAs: LoadState<PlayAsTeam[]> | null;
  playAsTeamId: string | null;
  onSelectPlayAs: (teamId: string) => void;
  /** Set the team, then start the search. */
  onPlayAsStart: () => void;
};

const bookingTitle = (b: PublishableBooking) => slotLabel(b.booking_day, b.start_time, b.end_time);
const bookingSubtitle = (b: PublishableBooking) => [b.venue_name, b.pitch_label, b.format].filter(Boolean).join(' · ');

export function FindOpponentView(props: FindOpponentViewProps) {
  const styles = useStyles();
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
        <EmptyState icon="exclamationmark.circle.fill" message={bookings.message} action={{ label: 'Try again', onPress: props.onRetry }} />
      </View>
    );
  }
  if (!selectedId && bookings.status === 'ready' && bookings.data.length === 0) {
    return (
      <View style={styles.screen} testID="find-opponent-empty">
        <EmptyState icon="calendar" message="No half pitch needs an opponent." action={{ label: 'Book a pitch', onPress: props.onBook }} />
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
              Pick a booking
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

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={props.refreshing} onRefresh={props.onRefresh} />}>
        {selected ? (
          <Card padded={false} testID="find-opponent-booking">
            <ListRow
              title={bookingTitle(selected)}
              subtitle={bookingSubtitle(selected)}
              trailing={
                props.canChange ? (
                  <Button label="Change" variant="plain" size="compact" onPress={props.onChange} testID="find-opponent-change" />
                ) : undefined
              }
            />
          </Card>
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

function PlayAsPicker({ playAs, playAsTeamId, busy, onSelectPlayAs, onPlayAsStart }: FindOpponentViewProps) {
  const styles = useStyles();
  if (!playAs || playAs.status === 'loading') return <SkeletonBlock width="100%" height={96} />;
  if (playAs.status === 'error') {
    return (
      <Text variant="callout" tone="danger" testID="find-opponent-play-as-error">
        {playAs.message}
      </Text>
    );
  }
  if (playAs.data.length === 0) {
    return (
      <Text variant="callout" tone="danger" testID="find-opponent-play-as-none">
        Captain a team first to find an opponent.
      </Text>
    );
  }
  return (
    <View style={styles.group} testID="find-opponent-play-as">
      <Text variant="title" accessibilityRole="header">
        Play as
      </Text>
      <Card padded={false}>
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
      </Card>
      <Button
        label="Find opponent"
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
  const { colors } = useTheme();
  if (!status || status.status === 'loading') {
    return <SkeletonBlock width="100%" height={96} />;
  }
  if (status.status === 'error') {
    return (
      <View style={styles.group} testID="find-opponent-status-error">
        <Text variant="callout" tone="danger">
          {status.message}
        </Text>
        <Button label="Try again" variant="secondary" onPress={onRetry} fullWidth testID="find-opponent-retry" />
      </View>
    );
  }
  const request = status.data;
  // PR 290: an open search can be stopped, until side B agrees (and pays).
  const stop = (
    <Button label="Stop looking" variant="plain" onPress={onStop} disabled={busy} fullWidth testID="find-opponent-stop" />
  );
  switch (request.status) {
    case 'searching':
      return (
        <View style={styles.group}>
          <Card testID="find-opponent-searching">
            <View style={styles.searching}>
              <ActivityIndicator color={colors.muted} />
              <Text variant="headline">Searching</Text>
            </View>
          </Card>
          {stop}
        </View>
      );
    case 'offered':
      return (
        <View style={styles.group}>
          <Card padded={false}>
            <ListRow
              title="Offer out"
              chevron
              onPress={() => (request.offer_id ? onOpenOffer(request.offer_id) : undefined)}
              testID="find-opponent-offer"
            />
          </Card>
          {request.offer_status === 'agreed' ? null : stop}
        </View>
      );
    case 'exhausted':
      return (
        <View style={styles.group} testID="find-opponent-none-left">
          <Text variant="body">{NONE_LEFT_LINE}</Text>
          {(request.level_band ?? 1) < 2 ? (
            <Button label="Widen to ±2" variant="dark" onPress={onWiden} disabled={busy} fullWidth testID="find-opponent-widen" />
          ) : null}
          {posted ? (
            <Text variant="headline" testID="find-opponent-posted">
              Posted publicly
            </Text>
          ) : (
            <Button label="Post it publicly" variant="secondary" onPress={onPost} disabled={busy} fullWidth testID="find-opponent-post" />
          )}
          {stop}
        </View>
      );
    case 'matched':
      return (
        <View style={styles.group} testID="find-opponent-matched">
          <Text variant="headline">Opponent found</Text>
          <Button label="Open booking" variant="secondary" onPress={() => onOpenBooking(request.booking_id)} fullWidth testID="find-opponent-open-booking" />
        </View>
      );
    case 'closed':
      // Closed (stopped, or ended by the server): search again with the same
      // team, or change Play as first.
      return (
        <View style={styles.group}>
          <Button label="Find opponent" onPress={onStart} loading={busy} disabled={busy} fullWidth testID="find-opponent-start" />
          <Button
            label="Change Play as"
            variant="plain"
            onPress={onChangePlayAs}
            disabled={busy}
            fullWidth
            testID="find-opponent-change-play-as"
          />
        </View>
      );
    default:
      // none: no search yet.
      return <Button label="Find opponent" onPress={onStart} loading={busy} disabled={busy} fullWidth testID="find-opponent-start" />;
  }
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: space.lg, gap: space.md },
  group: { gap: space.md },
  searching: { flexDirection: 'row', alignItems: 'center', gap: space.md },
}));
