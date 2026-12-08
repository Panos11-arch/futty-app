// One line saying what failed, with "Try again" (spec 15 section 0.7).
import { Banner } from '@/components/ui/banner';
import { useTranslation } from '@/lib/i18n';

export function InlineError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useTranslation();
  return <Banner tone="danger" message={message} action={{ label: t('home.tryAgain'), onPress: onRetry }} />;
}
