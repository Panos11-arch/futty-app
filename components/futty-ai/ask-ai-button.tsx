import { router } from 'expo-router';

import { AskTinaButton } from '@/components/futty-ai/tina-avatar';
import { futtyAiHref, NEW_CHAT } from '@/lib/futty-ai';
import { useTranslation } from '@/lib/i18n';

/**
 * Ask Tina in Book's header (spec 15 section 0.9): her avatar, opening a new
 * chat. The venue page and the payment sheet draw their own AskTinaButton,
 * beside Share and the booking line.
 */
export function AskAiButton({ testID }: { testID: string }) {
  const { t } = useTranslation();
  return <AskTinaButton testID={testID} accessibilityLabel={t('ai.ask')} onPress={() => router.push(futtyAiHref(NEW_CHAT))} />;
}
