// S20C: Browse teams → a team → "Challenge" for one of my half-pitch
// bookings that still needs opposition. A challenge is the existing
// opposition invite (invite_opposition), which also sets the team side A
// plays as, so "Play as" is asked when he captains more than one.
import { View } from 'react-native';

import { ChoiceRow } from '@/components/booking/book-search/choice-row';
import { SkeletonBlock, Sheet, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import type { PlayAsTeam } from '@/lib/booking-opposition';
import type { PublishableBooking } from '@/lib/booking-posts';
import { slotLabel, type LoadState } from '@/lib/booking-search';
import { useTranslation } from '@/lib/i18n';
import { formatLabel } from '@/lib/match/league-directory';
import type { LookingTeam } from '@/lib/match/opponent';
import { makeStyles } from '@/lib/theme';

export type ChallengeSheetProps = {
  visible: boolean;
  /** Kept while the sheet slides away, so its title doesn't empty. */
  team: LookingTeam | null;
  onClose: () => void;
  /** My eligible bookings in one of the team's formats. */
  bookings: PublishableBooking[];
  bookingId: string | null;
  onSelectBooking: (bookingId: string) => void;
  /** The teams I can play as on the chosen booking (my_play_as_teams). */
  playAs: LoadState<PlayAsTeam[]> | null;
  playAsTeamId: string | null;
  onSelectPlayAs: (teamId: string) => void;
  busy: boolean;
  error: string | null;
  onChallenge: () => void;
  onViewTeam: () => void;
  onBook: () => void;
  onDismissed?: () => void;
};

export function ChallengeSheet(props: ChallengeSheetProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { team, bookings, playAs } = props;
  const none = bookings.length === 0;
  const playAsReady = playAs?.status === 'ready' ? playAs.data : [];
  const ready = props.bookingId !== null && playAs?.status === 'ready';

  return (
    <Sheet
      visible={props.visible}
      onClose={props.onClose}
      onDismissed={props.onDismissed}
      title={team?.name ?? ''}
      primaryAction={
        none
          ? { label: t('nav.titles.book'), onPress: props.onBook, testID: 'browse-teams-book' }
          : {
              label: t('stats.opponent.challenge.challenge'),
              onPress: props.onChallenge,
              loading: props.busy,
              disabled: props.busy || !ready,
              testID: 'browse-teams-challenge',
            }
      }
      secondaryAction={{ label: t('stats.opponent.challenge.viewTeam'), onPress: props.onViewTeam, testID: 'browse-teams-view-team' }}>
      <View style={styles.body}>
        {none ? (
          <Text variant="body" testID="browse-teams-no-booking">
            {t('stats.opponent.noBooking')}
          </Text>
        ) : (
          <View>
            <Text variant="headline" accessibilityRole="header">
              {t('stats.opponent.challenge.yourBooking')}
            </Text>
            {bookings.map((b) => (
              <ChoiceRow
                key={b.booking_id}
                kind="radio"
                title={slotLabel(b.booking_day, b.start_time, b.end_time)}
                subtitle={[b.venue_name, formatLabel(b.format)].filter(Boolean).join(' · ')}
                checked={props.bookingId === b.booking_id}
                onPress={() => props.onSelectBooking(b.booking_id)}
                testID={`browse-teams-booking-${b.booking_id}`}
              />
            ))}
          </View>
        )}
        {playAs?.status === 'loading' ? <SkeletonBlock width="100%" height={48} /> : null}
        {playAs?.status === 'error' ? (
          <Text variant="callout" tone="danger">
            {playAs.message}
          </Text>
        ) : null}
        {playAsReady.length > 1 ? (
          <View>
            <Text variant="headline" accessibilityRole="header">
              {t('stats.opponent.playAs')}
            </Text>
            {playAsReady.map((t) => (
              <ChoiceRow
                key={t.team_id}
                kind="radio"
                title={t.name}
                checked={props.playAsTeamId === t.team_id}
                onPress={() => props.onSelectPlayAs(t.team_id)}
                testID={`browse-teams-play-as-${t.team_id}`}
              />
            ))}
          </View>
        ) : null}
        {props.error ? (
          <Text variant="callout" tone="danger" accessibilityLiveRegion="polite" testID="browse-teams-error-line">
            {props.error}
          </Text>
        ) : null}
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles(() => ({
  body: { gap: space.lg },
}));
