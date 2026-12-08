// How Futty works: where explanations live (Words rules, S23c). Kept short,
// plain and true to spec 13: no amounts or day counts written in; the app
// shows those from the server. N4b-1b: the words are account.docs.howItWorks.*
// (the Greek button names match the real buttons, as in Help).
import { DocBullet, DocHeading, DocParagraph, DocScreen } from '@/components/doc-screen';
import { useTranslation } from '@/lib/i18n';

export default function HowFuttyWorksScreen() {
  const { t } = useTranslation();
  return (
    <DocScreen>
      <DocParagraph>{t('account.docs.howItWorks.intro')}</DocParagraph>

      <DocHeading>{t('account.docs.howItWorks.bookTitle')}</DocHeading>
      <DocParagraph>{t('account.docs.howItWorks.bookBody')}</DocParagraph>

      <DocHeading>{t('account.docs.howItWorks.fillTitle')}</DocHeading>
      <DocBullet>{t('account.docs.howItWorks.needPlayers')}</DocBullet>
      <DocBullet>{t('account.docs.howItWorks.needOpposition')}</DocBullet>
      <DocBullet>{t('account.docs.howItWorks.openPosts')}</DocBullet>

      <DocHeading>{t('account.docs.howItWorks.leaguesTitle')}</DocHeading>
      <DocParagraph>{t('account.docs.howItWorks.leaguesBody')}</DocParagraph>

      <DocHeading>{t('account.docs.howItWorks.statsTitle')}</DocHeading>
      <DocParagraph>{t('account.docs.howItWorks.statsBody')}</DocParagraph>
    </DocScreen>
  );
}
