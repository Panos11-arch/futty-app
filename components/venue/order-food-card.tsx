// The Book tab's "Food and drinks for your game" card (P3b; spec 13 "In-app
// orders from the venue's menu"; the "Futty new features" canvas, row 3):
// shown only to a player with a booking at this venue today. Its Menu
// button opens the menu to order from for that game; with two games here
// today, one button for each, by kickoff.
import { StyleSheet, View } from 'react-native';

import { Button, Card, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import type { TodayGame } from '@/lib/venue-orders';

export function OrderFoodCard({ games, onMenu }: { games: TodayGame[]; onMenu: (bookingId: string) => void }) {
  const { t } = useTranslation();
  if (games.length === 0) return null;
  return (
    <Card testID="order-food-card">
      <View style={styles.stack}>
        <Text variant="headline">{t('venueOrders.card.title')}</Text>
        <Text variant="callout" tone="inkMuted">
          {t('venueOrders.card.body')}
        </Text>
        {games.map((game) => (
          <Button
            key={game.bookingId}
            testID={`order-food-menu-${game.bookingId}`}
            label={games.length > 1 ? t('venueOrders.card.menuAt', { time: game.start }) : t('venueOrders.card.menu')}
            variant="dark"
            icon="cup.and.saucer.fill"
            onPress={() => onMenu(game.bookingId)}
          />
        ))}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.sm },
});
