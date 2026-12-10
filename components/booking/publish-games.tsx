// "Your games" at the top of "Find a game" (B4; spec 13 "Publish game"): the
// games the player captains, to publish (open spots, or on a half pitch a
// public opposition post) or unpublish. The server decides what can be
// published (my_publishable_bookings, publish_booking).
import { StyleSheet, View } from 'react-native';

import { FactPill, FactRow } from '@/components/booking/booking-pills';
import { Button, Card, SectionHeader, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { publishGameRow, type PublishableBooking } from '@/lib/booking-posts';
import { useTranslation } from '@/lib/i18n';

export type PublishGamesProps = {
  kind: 'players' | 'opposition';
  games: PublishableBooking[];
  /** The booking being published or unpublished. */
  busyId: string | null;
  error: string | null;
  onPublish: (bookingId: string) => void;
  onUnpublish: (postId: string) => void;
};

export function PublishGames({ kind, games, busyId, error, onPublish, onUnpublish }: PublishGamesProps) {
  const { t } = useTranslation();
  const rows = games
    .map((game) => ({ game, row: publishGameRow(game, kind) }))
    .filter((r): r is { game: PublishableBooking; row: NonNullable<ReturnType<typeof publishGameRow>> } => r.row !== null);
  if (rows.length === 0) return null;

  return (
    <View style={styles.group}>
      <SectionHeader title={t('booking.posts.yourGames')} />
      {error ? (
        <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      {rows.map(({ game, row }) => (
        <Card key={game.booking_id} testID={`publish-game-${game.booking_id}`} style={styles.card}>
          <View style={styles.text}>
            <Text variant="headline">{row.title}</Text>
            {/* R5a: one fact per grey pill. */}
            <View testID={`publish-game-${game.booking_id}-facts`}>
              <FactRow>
                {row.subtitle
                  .split(' · ')
                  .map((fact, i) => (
                    <FactPill key={`${i}-${fact}`} label={fact} />
                  ))}
              </FactRow>
            </View>
          </View>
          <Button
            label={row.action === 'publish' ? t('booking.posts.publish') : t('booking.posts.unpublish')}
            variant={row.action === 'publish' ? 'primary' : 'secondary'}
            loading={busyId === game.booking_id}
            disabled={busyId !== null && busyId !== game.booking_id}
            onPress={() => (row.postId ? onUnpublish(row.postId) : onPublish(game.booking_id))}
            testID={`publish-game-button-${game.booking_id}`}
          />
        </Card>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: space.sm },
  card: { gap: space.md },
  text: { gap: space.xs },
});
