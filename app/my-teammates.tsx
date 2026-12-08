// "People you play with most" (match-record decision 1c.6): the signed-in
// player's own list. Opened from Profile's row under This season (Panos,
// 26 November); it was in the Account menu, so it isn't shown twice. The
// server (my_teammates) leaves out blocked players and adult/minor pairs and
// sends a minor's first name only.
import { Stack, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ProfileSheetHost } from '@/components/friends/profile-sheet';
import { TeammatesList } from '@/components/match/teammates-list';
import { space } from '@/constants/futty-theme';
import { useMyTeammates } from '@/lib/match/use-profile-matches';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

/** Up to 20 players. */
const TEAMMATES = 20;

export default function MyTeammatesScreen() {
  return (
    <ProfileSheetHost>
      <MyTeammatesScreenContent />
    </ProfileSheetHost>
  );
}

/** S22: the screen inside its profile sheet host. */
function MyTeammatesScreenContent() {
  const styles = useStyles();
  const { t } = useTranslation();
  const teammates = useMyTeammates(TEAMMATES);
  const { reload } = teammates;
  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload])
  );
  return (
    <SafeAreaView style={styles.screen} edges={['bottom']} testID="teammates-screen">
      <Stack.Screen options={{ title: t('profile.teammatesTitle') }} />
      <ScrollView contentContainerStyle={styles.content}>
        <TeammatesList state={teammates} onRetry={reload} />
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  // The last row clears the home indicator and any floating bar.
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl * 2 },
}));
