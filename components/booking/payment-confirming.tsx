// In place of Pay while a share's payment is in flight (lib/payment-in-flight):
// the order screen's words and look (components/venue/order-sent-view.tsx).
// "Confirming your payment…", then, if the webhook still hasn't landed,
// "Payment not confirmed yet. Check again in a minute." with Try again.
import { Banner, Text } from '@/components/ui';
import { useTranslation } from '@/lib/i18n';
import type { PaymentConfirming as Confirming } from '@/lib/payment-in-flight';

export function PaymentConfirming({ phase, onRetry, testID = 'payment-confirming' }: Confirming & { testID?: string }) {
  const { t } = useTranslation();
  if (phase === 'not_confirmed') {
    return (
      <Banner
        tone="info"
        message={t('payments.inFlight.notConfirmed')}
        action={{ label: t('payments.tryAgain'), onPress: onRetry }}
      />
    );
  }
  return (
    <Text testID={testID} variant="callout" tone="inkMuted" accessibilityLiveRegion="polite">
      {t('payments.inFlight.confirming')}
    </Text>
  );
}
