import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LanguageSheet, languageChoiceLabel } from '@/components/language-sheet';
import { MenuRow, MenuSection } from '@/components/menu-row';
import { Button } from '@/components/ui/button';
import { type DeleteFailure, deleteMyAccount } from '@/lib/account';
import { useAuth } from '@/lib/auth';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { languageChoice, type LanguageChoice, setLanguage, useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

/** Settings. R5c part 2 (image 23, look only): the three groups are stacks
 *  of pill rows with night circles; Delete account in the danger tone, with
 *  the same confirmation. N4: every word is in lib/i18n (English and Greek).
 *  LANGUAGE (Panos, 11 December): the first row, Language, shows the current
 *  choice and opens the language sheet; a choice applies at once. */
export default function SettingsScreen() {
  const styles = useStyles();
  const { t } = useTranslation();
  const { signOut } = useAuth();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<DeleteFailure | null>(null);
  const [language, setLanguageState] = useState<LanguageChoice>(languageChoice);
  const [languageOpen, setLanguageOpen] = useState(false);

  function chooseLanguage(choice: LanguageChoice) {
    setLanguage(choice);
    setLanguageState(choice);
  }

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
      t('settings.deleteTitle'),
      t('settings.deleteBody'),
      [
        { text: t('settings.cancel'), style: 'cancel' },
        { text: t('settings.deleteAccount'), style: 'destructive', onPress: runDelete },
      ]
    );
  }

  return (
    <SafeAreaView style={styles.flex} edges={['bottom']}>
      {/* N4: the title is set here, in Futty's language (app/_layout.tsx is
          shared and keeps the English). expo-router applies it in a layout
          effect, replacing the layout's title in the same pass. */}
      <Stack.Screen options={{ title: t('settings.title') }} />
      <ScrollView contentContainerStyle={styles.content}>
        <MenuSection>
          <MenuRow
            testID="settings-language"
            tone="night"
            icon="globe"
            label={t('settings.language')}
            value={languageChoiceLabel(language)}
            onPress={() => setLanguageOpen(true)}
          />
        </MenuSection>

        <MenuSection>
          <MenuRow
            testID="settings-privacy"
            tone="night"
            icon="lock.shield.fill"
            label={t('settings.privacy')}
            onPress={() => router.push('/account/settings/privacy')}
          />
          <MenuRow
            testID="settings-notifications"
            tone="night"
            icon="bell.fill"
            label={t('settings.notifications')}
            onPress={() => router.push('/account/settings/notifications')}
          />
          <MenuRow
            testID="settings-security"
            tone="night"
            icon="key.fill"
            label={t('settings.security')}
            onPress={() => router.push('/account/settings/security')}
          />
        </MenuSection>

        <MenuSection>
          <MenuRow
            testID="settings-appearance"
            tone="night"
            icon="circle.lefthalf.filled"
            label={t('settings.appearance')}
            onPress={() => router.push('/account/settings/appearance')}
          />
          <MenuRow
            testID="settings-accessibility"
            tone="night"
            icon="accessibility"
            label={t('settings.accessibility')}
            onPress={() => router.push('/account/settings/accessibility')}
          />
        </MenuSection>

        <MenuSection>
          <MenuRow
            testID="settings-delete-account"
            icon="trash.fill"
            label={t('settings.deleteAccount')}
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
            label={error.fix === 'payments' ? t('settings.openPayments') : t('settings.openMyBookings')}
            onPress={() => router.push(error.fix === 'payments' ? '/account/payments/owed' : '/my-bookings')}
          />
        ) : null}
      </ScrollView>
      <LanguageSheet
        visible={languageOpen}
        onClose={() => setLanguageOpen(false)}
        choice={language}
        onChoose={chooseLanguage}
      />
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
