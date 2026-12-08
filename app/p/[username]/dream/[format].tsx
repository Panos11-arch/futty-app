// S21: futty.app/p/<username>/dream/<n>, the dream team's Share link. The
// existing /p/ links already open the app (app.json's Android pathPrefix
// "/p/" and the site's AASA "/p/*"), so no app.json change. The server looks
// the player up like find_profile_by_username: an adult never finds a minor
// (and a minor's Share has no link, A5).
//
// Not listed in app/_layout.tsx: like app/p/[username].tsx, the route works
// on its own and guards a signed-out player itself.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { DreamTeamView } from '@/components/dream-team/dream-team-view';
import { Button, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { useAuth } from '@/lib/auth';
import { parseFormat } from '@/lib/dream-teams';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import { USERNAME_PATTERN } from '@/lib/username';

export default function DreamTeamLinkScreen() {
  const styles = useStyles();
  const { t } = useTranslation();
  const { username = '', format } = useLocalSearchParams<{ username?: string; format?: string }>();
  const { user } = useAuth();

  if (!user) {
    return (
      <View style={styles.screen} testID="dream-team-link-screen">
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.stack}>
          <Text>{t('games.dream.signInToSee')}</Text>
          <Button testID="dream-team-link-sign-in" label={t('games.dream.signIn')} onPress={() => router.replace('/sign-in')} />
        </View>
      </View>
    );
  }

  // A bad username or format reads as "Team not found".
  const valid = USERNAME_PATTERN.test(username);
  return <DreamTeamView owner={valid ? { username } : { profileId: null }} format={parseFormat(format)} />;
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas, justifyContent: 'center' },
  stack: { gap: space.md, padding: space.lg },
}));
