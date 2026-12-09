// "Players you play with most" (match-record.md decision 1c.6): the
// signed-in player's own list, from player_teammates, in the server's order.
// R4c: pill rows with the player's circle in front and a circle chevron.
import { StyleSheet, View } from 'react-native';

import { useOpenPlayer } from '@/components/friends/profile-sheet';
import { Banner } from '@/components/ui/banner';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ListRow } from '@/components/ui/list-row';
import { SkeletonText } from '@/components/ui/skeleton';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import type { NamedTeammate } from '@/lib/match/use-profile-matches';

export type TeammatesState =
  | { status: 'loading' }
  | { status: 'error'; message?: string }
  | { status: 'ready'; teammates: NamedTeammate[] };

/** "3 games together", in the language shown now (N4b-5c). */
const together = (n: number) => tCount('stats.profile.people.together', n);

export function TeammatesList({ state, onRetry }: { state: TeammatesState; onRetry: () => void }) {
  const openPlayer = useOpenPlayer();
  const { t } = useTranslation();
  if (state.status === 'loading') {
    return (
      <Card>
        <View testID="teammates-skeleton">
          <SkeletonText lines={3} />
        </View>
      </Card>
    );
  }
  if (state.status === 'error') {
    return <Banner tone="danger" message={t('stats.profile.people.teammatesLoadFailed')} action={{ label: t('stats.profile.tryAgain'), onPress: onRetry }} />;
  }
  if (state.teammates.length === 0) {
    return <EmptyState icon="person.2.fill" message={t('stats.profile.people.teammatesEmpty')} />;
  }
  return (
    <View style={styles.list}>
      {state.teammates.map((mate) => (
        <ListRow
          key={mate.teammate_profile_id}
          variant="pill"
          testID="teammate-row"
          title={mate.name}
          subtitle={together(mate.matches_together)}
          leading={{ avatar: { name: mate.name, kit: mate.kit } }}
          chevron
          onPress={() => openPlayer(mate.teammate_profile_id)}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.sm },
});
