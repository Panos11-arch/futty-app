// S8 follow-up (Panos, 26 November): under This season on Profile, "People
// you play with most" and "Played venues". Each row names the top entry and
// opens the full list. A row with nothing in it is hidden, and so is the
// card while both are loading or empty. A failed read still shows its row,
// so the list (with Try again) stays reachable.
// 9A Futty Night (spec 15 section 0.2.1): the circles take their feature's
// colour, matches for teammates and pitches for venues ("positive" is for
// status only). The rows stay neutral.
import { router } from 'expo-router';
import { View } from 'react-native';

import { TintCircle } from '@/components/home/tint-circle';
import type { Feature } from '@/components/ui/feature-colours';
import type { IconSymbolName } from '@/components/ui/icon-symbol';
import { ListRow } from '@/components/ui/list-row';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { venueGamesLabel, type MyVenue } from '@/lib/match/profile-summary-api';
import type { NamedTeammate } from '@/lib/match/use-profile-matches';
import { makeStyles } from '@/lib/theme';

type ListState<K extends string, T> = { status: 'loading' } | { status: 'error'; message?: string } | ({ status: 'ready' } & Record<K, T[]>);

export type ProfilePeoplePlacesProps = {
  teammates: ListState<'teammates', NamedTeammate>;
  venues: ListState<'venues', MyVenue>;
};

type Row = { key: string; icon: IconSymbolName; feature: Feature; title: string; subtitle?: string; route: '/my-teammates' | '/my-venues'; testID: string };

export function ProfilePeoplePlaces({ teammates, venues }: ProfilePeoplePlacesProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const rows: Row[] = [];

  if (teammates.status === 'error' || (teammates.status === 'ready' && teammates.teammates.length > 0)) {
    const top = teammates.status === 'ready' ? teammates.teammates[0] : null;
    rows.push({
      key: 'teammates',
      icon: 'person.2.fill',
      feature: 'matches',
      title: t('stats.profile.people.teammates'),
      subtitle: top ? `${top.name} · ${venueGamesLabel(top.matches_together)}` : undefined,
      route: '/my-teammates',
      testID: 'profile-teammates',
    });
  }
  if (venues.status === 'error' || (venues.status === 'ready' && venues.venues.length > 0)) {
    const top = venues.status === 'ready' ? venues.venues[0] : null;
    rows.push({
      key: 'venues',
      icon: 'mappin.and.ellipse',
      feature: 'pitches',
      title: t('stats.profile.people.venues'),
      subtitle: top ? `${top.name} · ${venueGamesLabel(top.games)}` : undefined,
      route: '/my-venues',
      testID: 'profile-venues',
    });
  }

  if (rows.length === 0) return null;

  return (
    <View style={styles.rows} testID="profile-people">
      {rows.map((row) => (
        <ListRow
          key={row.key}
          variant="pill"
          testID={row.testID}
          title={row.title}
          subtitle={row.subtitle}
          leading={{ circle: <TintCircle icon={row.icon} tone={row.feature} /> }}
          chevron
          onPress={() => router.push(row.route)}
        />
      ))}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  rows: { gap: space.md },
}));
