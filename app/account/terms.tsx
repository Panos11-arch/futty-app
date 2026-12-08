import { DocBullet, DocEmailLink, DocHeading, DocParagraph, DocScreen } from '@/components/doc-screen';
import { Banner } from '@/components/ui/banner';
import { SkeletonText } from '@/components/ui/skeleton';
import { CONTACT_EMAIL } from '@/lib/contact';
import { i18n } from '@/lib/i18n';
import { deviceLanguage } from '@/lib/language';
import { TERMS_UPDATED, termsSections, type TermsSection } from '@/lib/terms';
import { TERMS_UPDATED_EL, termsSectionsEl } from '@/lib/terms-el';
import { useRules } from '@/lib/use-rules';

/** The legal text in English and in Greek (lib/terms.ts, lib/terms-el.ts):
 *  bilingual legal documents, kept word for word as they are. */
const TERMS = {
  en: { updated: TERMS_UPDATED, sections: termsSections },
  el: { updated: TERMS_UPDATED_EL, sections: termsSectionsEl },
};

/** The Terms of use, from spec 13 (lib/terms.ts, and lib/terms-el.ts on a
 *  phone set to Greek). Every amount and time limit is the rules'
 *  (app_rules), so the terms wait for the rules rather than show a guessed
 *  number. */
export default function TermsOfUseScreen() {
  const { state, reload } = useRules();
  // The screen's own words (account.docs.*) in the same language as the
  // legal text, so the two always agree (N4b-1b).
  const language = deviceLanguage();
  const terms = TERMS[language];
  const t = i18n.getFixedT(language);

  return (
    <DocScreen updated={terms.updated} updatedLabel={t('account.docs.lastUpdated')}>
      <DocParagraph>{t('account.docs.terms.intro')}</DocParagraph>

      {state.status === 'loading' ? <SkeletonText lines={6} /> : null}
      {state.status === 'error' ? (
        <Banner
          tone="danger"
          message={t('account.docs.terms.error')}
          action={{ label: t('account.docs.terms.tryAgain'), onPress: reload }}
        />
      ) : null}
      {state.status === 'ready'
        ? terms.sections(state.rules).map((section) => (
            <TermsSectionView key={section.heading} {...section} />
          ))
        : null}

      <DocHeading>{t('account.docs.terms.contact')}</DocHeading>
      <DocEmailLink email={CONTACT_EMAIL} />
    </DocScreen>
  );
}

function TermsSectionView({ heading, paragraphs = [], bullets = [] }: TermsSection) {
  return (
    <>
      <DocHeading>{heading}</DocHeading>
      {paragraphs.map((text) => (
        <DocParagraph key={text}>{text}</DocParagraph>
      ))}
      {bullets.map((text) => (
        <DocBullet key={text}>{text}</DocBullet>
      ))}
    </>
  );
}
