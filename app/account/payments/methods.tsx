import { CustomerSheet } from '@stripe/stripe-react-native';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack } from 'expo-router';

import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ICON } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { useLoad } from '@/lib/booking-search';
import { t as translate, useTranslation } from '@/lib/i18n';
import { createSetupIntent } from '@/lib/payments';
import { defaultBillingDetails } from '@/lib/wallet-pay';
import { cardExpiry, cardSpoken, cardTitle, fetchSavedCards, type SavedCard } from '@/lib/saved-cards';
import { makeStyles, useTheme } from '@/lib/theme';
import { useReloadOnReturn } from '@/lib/use-owed';

/** The player's saved cards come from list-payment-methods (R7b: cards
 *  saved at checkout were never CustomerSheet's "selected" option, so the
 *  screen said "No saved card yet" for players who had cards). Stripe's own
 *  CustomerSheet adds and removes cards: this screen fetches the customer,
 *  ephemeral key and SetupIntent (create-setup-intent), initializes it and
 *  opens it, then lists the cards again. Nothing here sees raw card data. */
export default function PaymentMethodsScreen() {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors, type } = useTheme();
  const [sheetReady, setSheetReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await fetchSavedCards();
    if ('error' in result) throw new Error(result.error);
    return result.cards;
  }, []);
  const { state, reload } = useLoad('cards', load, { keepOnReload: true });
  useReloadOnReturn(() => void reload());

  useEffect(() => {
    (async () => {
      const { data, error: fetchError } = await createSetupIntent();
      if (fetchError || !data) {
        setSheetError(translate('payments.cards.openFailed'));
        return;
      }
      const { error: initError } = await CustomerSheet.initialize({
        customerId: data.customerId,
        customerEphemeralKeySecret: data.ephemeralKey,
        setupIntentClientSecret: data.setupIntentClientSecret,
        merchantDisplayName: 'Futty',
        applePayEnabled: true,
        googlePayEnabled: true,
        // Bug 18: the card form's country starts as Cyprus.
        defaultBillingDetails,
      });
      if (initError) {
        setSheetError(initError.message);
        return;
      }
      setSheetReady(true);
    })();
    // Only ever runs once per screen visit: re-initing on every render would
    // fight Stripe's own sheet state.
  }, []);

  async function openSheet() {
    setBusy(true);
    setSheetError(null);
    const { error: presentError } = await CustomerSheet.present();
    setBusy(false);
    // A card may have been added or removed, whatever the sheet says.
    void reload();
    if (presentError && presentError.code !== 'Canceled') {
      setSheetError(presentError.localizedMessage ?? t('payments.cards.openFailedShort'));
    }
  }

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <Stack.Screen
        options={{
          title: t('nav.titles.paymentMethods'),
          headerStyle: { backgroundColor: colors.canvas },
          headerTintColor: colors.ink,
          headerTitleStyle: { fontFamily: type.headline.fontFamily, color: colors.ink },
          headerBackButtonDisplayMode: 'minimal',
        }}
      />
      <ScrollView contentContainerStyle={styles.content}>
        {state.status === 'loading' ? (
          <Card testID="methods-skeleton">
            <SkeletonText lines={2} />
          </Card>
        ) : null}

        {state.status === 'error' ? (
          <Banner tone="danger" message={state.message} action={{ label: t('ui.tryAgain'), onPress: () => void reload() }} />
        ) : null}

        {state.status === 'ready' ? (
          state.data.length === 0 ? (
            <Card testID="methods-empty" style={styles.card}>
              <CardRow title={t('payments.cards.none')} />
            </Card>
          ) : (
            state.data.map((card) => (
              <Card key={card.id} testID={`methods-card-${card.id}`} style={styles.card}>
                <CardRow title={cardTitle(card)} subtitle={cardExpiry(card)} card={card} />
              </Card>
            ))
          )
        ) : null}

        <Button label={t('payments.cards.manage')} onPress={openSheet} loading={busy} disabled={!sheetReady || busy} />

        {sheetError ? (
          <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
            {sheetError}
          </Text>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function CardRow({ title, subtitle, card }: { title: string; subtitle?: string | null; card?: SavedCard }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const spoken = card ? cardSpoken(card) : title;
  const { colors } = useTheme();
  return (
    <View
      style={styles.row}
      accessible
      accessibilityLabel={card && subtitle ? t('payments.cards.rowLabel', { card: spoken, expiry: subtitle }) : spoken}>
      <View style={styles.circle} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <IconSymbol name="creditcard.fill" size={ICON.regular} color={colors.ink} />
      </View>
      <View style={styles.grow}>
        <Text variant="headline">{title}</Text>
        {subtitle ? (
          <Text variant="callout" tone="inkMuted">
            {subtitle}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { gap: space.lg, padding: space.lg },
  card: { gap: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  grow: { flex: 1 },
  circle: {
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
