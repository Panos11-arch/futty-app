import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PhoneField } from '@/components/phone-field';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { phoneEntryError, savePhone } from '@/lib/account-phone';
import { phoneSavedForBooking } from '@/lib/booking-resume';
import { DEFAULT_COUNTRY, type Country } from '@/lib/countries';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

/** The ask (spec 13 "Moving bookings, refunds until kickoff and phone
 *  numbers", section 1): an existing player without a mobile adds it before
 *  their next booking or join, or when the server says phone_required
 *  (lib/account-phone.ts). Opened over that screen; saving goes back to it.
 *  A booking it interrupted on the venue page goes on from there with the
 *  same choices (lib/booking-resume.ts, retest 14 December). No SMS code.
 *  Its title and modal presentation are set in app/_layout.tsx, never here:
 *  changing them after it opens re-creates the screen on iOS. */
export default function PhoneAskScreen() {
  const styles = useStyles();
  const { t } = useTranslation();
  const [country, setCountry] = useState<Country>(DEFAULT_COUNTRY);
  const [national, setNational] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const entryError = touched ? phoneEntryError(country, national) : null;

  async function save() {
    if (busy) return;
    setTouched(true);
    setBusy(true);
    setError(null);
    const line = await savePhone(country, national);
    setBusy(false);
    if (line) {
      setError(line);
      return;
    }
    phoneSavedForBooking();
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text variant="body">{t('accountPhone.ask')}</Text>
        <Text variant="callout" tone="inkMuted">
          {t('accountPhone.label')}
        </Text>
        <PhoneField
          country={country}
          national={national}
          onChangeCountry={setCountry}
          onChangeNational={(value) => {
            setNational(value);
            setError(null);
          }}
        />
        {entryError ?? error ? (
          <Text variant="callout" tone="danger" accessibilityLiveRegion="polite" testID="phone-ask-error">
            {entryError ?? error}
          </Text>
        ) : null}
        <Button testID="phone-ask-save" label={t('accountPhone.save')} onPress={save} loading={busy} fullWidth />
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { gap: space.md, padding: space.lg },
}));
