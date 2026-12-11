// The Golden Boot's scorers for tournament [id] (Panos, 11 December), opened
// from the Awards tab's Golden Boot card. A fixed night header; the list
// scrolls itself.
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { GoldenBootList } from '@/components/competition/tournament/golden-boot-list';
import { ProfileSheetHost } from '@/components/friends/profile-sheet';
import { NightHeader } from '@/components/match/night-header';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/leagues');
}

export default function GoldenBootScreen() {
  const styles = useStyles();
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <ProfileSheetHost>
      <View style={styles.screen} testID="golden-boot-screen">
        <NightHeader title={t('leagues.awards.goldenBoot')} back={{ label: t('leagues.back'), onPress: goBack, testID: 'golden-boot-back' }} />
        <GoldenBootList tournamentId={id} />
      </View>
    </ProfileSheetHost>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
}));
