// Player ratings on the match page (S13B): every player who played gets
// a rating from the match's stats, the same for every player (no positions),
// shown as a coloured badge, best first. The 1–10 rating votes are gone.
// A name opens the player's profile. R4c: pill rows with the player's
// circle in front and the badge at the end.
import { StyleSheet, View } from 'react-native';

import { useOpenPlayer } from '@/components/friends/profile-sheet';
import { PlayerPillRow } from '@/components/match/page-section';
import { RatingBadge } from '@/components/match/rating-badge';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { playerName, sideOf, type MatchPage } from '@/lib/match/page';
import { useTranslation } from '@/lib/i18n';
import { formatDecimal } from '@/lib/i18n/format';

export function MatchRatingsList({ page }: { page: Pick<MatchPage, 'ratings' | 'sides'> }) {
  const { t } = useTranslation();
  const openPlayer = useOpenPlayer();
  if (page.ratings.length === 0) {
    return (
      <Text variant="callout" tone="inkMuted" testID="ratings-result">
        {t('match.ratings.none')}
      </Text>
    );
  }
  return (
    <View testID="ratings-result" style={styles.list}>
      {page.ratings.map((r) => {
        const name = playerName(r);
        const side = sideOf(page, r.side).label;
        return (
          <PlayerPillRow
            key={r.playerId}
            name={name}
            subtitle={side}
            trailing={<RatingBadge rating={Number(r.rating)} />}
            testID={`rating-${r.playerId}`}
            accessibilityRole="link"
            accessibilityLabel={t('match.ratings.rowLabel', { name, side, rating: formatDecimal(Number(r.rating), 1) })}
            disabled={!r.profileId}
            onPress={() => openPlayer(r.profileId)}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.xs },
});
