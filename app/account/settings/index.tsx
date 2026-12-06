import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MenuRow, MenuSection } from '@/components/menu-row';
import { Button } from '@/components/ui/button';
import { type DeleteFailure, deleteMyAccount } from '@/lib/account';
import { useAuth } from '@/lib/auth';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';

/** Settings. R5c part 2 (image 23, look only): the three groups are stacks
 *  of pill rows with night circles; Delete account in the danger tone, with
 *  the same confirmation. */
export default function SettingsScreen() {
  const styles = useStyles();
  const { signOut } = useAuth();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<DeleteFailure | null>(null);

  async function runDelete() {
    setDeleting(true);
    setError(null);
    const failure = await deleteMyAccount();
    if (failure) {
      setDeleting(false);
      setError(failure);
      return;
    }
    await signOut().catch(() => {});
    router.replace('/sign-in');
  }

  function confirmDelete() {
    // What is deleted and what stays is in Help ("How do I delete my account?").
    Alert.alert(
      'Delete your account?',
      'This can’t be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete account', style: 'destructive', onPress: runDelete },
      ]
    );
  }

  return (
    <SafeAreaView style={styles.flex} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <MenuSection>
          <MenuRow
            testID="settings-privacy"
            tone="night"
            icon="lock.shield.fill"
            label="Privacy"
            onPress={() => router.push('/account/settings/privacy')}
          />
          <MenuRow
            testID="settings-notifications"
            tone="night"
            icon="bell.fill"
            label="Notifications"
            onPress={() => router.push('/account/settings/notifications')}
          />
          <MenuRow
            testID="settings-security"
            tone="night"
            icon="key.fill"
            label="Security"
            onPress={() => router.push('/account/settings/security')}
          />
        </MenuSection>

        <MenuSection>
          <MenuRow
            testID="settings-appearance"
            tone="night"
            icon="circle.lefthalf.filled"
            label="Appearance"
            onPress={() => router.push('/account/settings/appearance')}
          />
          <MenuRow
            testID="settings-accessibility"
            tone="night"
            icon="accessibility"
            label="Accessibility"
            onPress={() => router.push('/account/settings/accessibility')}
          />
        </MenuSection>

        <MenuSection>
          <MenuRow
            testID="settings-delete-account"
            icon="trash.fill"
            label="Delete account"
            destructive
            onPress={deleting ? () => {} : confirmDelete}
          />
        </MenuSection>
        {deleting ? <ActivityIndicator /> : null}
        {error ? (
          <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
            {error.message}
          </Text>
        ) : null}
        {error?.fix ? (
          <Button
            variant="secondary"
            testID="settings-delete-fix"
            label={error.fix === 'payments' ? 'Open Payments' : 'Open My bookings'}
            onPress={() => router.push(error.fix === 'payments' ? '/account/payments/owed' : '/my-bookings')}
          />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  flex: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  content: {
    gap: space.xl,
    padding: space.lg,
  },
}));
