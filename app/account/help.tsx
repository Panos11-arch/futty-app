import { router, Stack } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { TinaAvatar } from '@/components/futty-ai/tina-avatar';
import { DocEmailLink, DocFAQ, DocHeading, DocParagraph, DocScreen } from '@/components/doc-screen';
import { FollowFutty } from '@/components/follow-futty';
import { MenuRow, MenuSection } from '@/components/menu-row';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { NightHero, SectionCard } from '@/components/venue/venue-parts';
import { space } from '@/constants/futty-theme';
import { FUTTY_AI_HREF } from '@/lib/futty-ai';
import { useTranslation } from '@/lib/i18n';
import { CHILD_SAFETY_HREF, GUIDELINES_READ_HREF } from '@/lib/posts/links';

/** Help (S2, spec 15 section 0.9): Futty AI (its chats, S13A), How Futty
 *  works, Terms and Privacy policy live here, then the support email and the
 *  FAQ. Explanations taken off other screens by the Words rules (S23c) live
 *  in the FAQ. The FAQ is also on the website, site/support/index.html: keep
 *  the two in sync (S23c leaves the site alone; it follows in its own PR).
 *  R5c: Follow Futty (spec 05 section 17) after Contact us.
 *  N4: every word is in lib/i18n (help.*), English and Greek. The English
 *  FAQ is still checked against site/support (tests/site). */
const FAQS = ['book', 'players', 'leagues', 'report', 'delete', 'always', 'quiet', 'whatsapp', 'phone', 'reset'] as const;

export default function HelpScreen() {
  const { t } = useTranslation();
  return (
    <DocScreen>
      <Stack.Screen options={{ title: t('help.title') }} />
      {/* R5c part 2 (image 23, look only): the one night hero holds the line
          and Ask Tina, with her avatar; the reading screens are pill rows; Contact us is a
          card with the email as a small pill. */}
      <NightHero testID="help-hero">
        <Text variant="body" tone="onNight">
          {t('help.hero')}
        </Text>
        <View style={styles.askRow}>
          <TinaAvatar size={space.xxl} />
          <View style={styles.askButton}>
            <Button
              testID="help-futty-ai"
              label={t('help.askAi')}
              icon="bubble.left.fill"
              size="lg"
              fullWidth
              onPress={() => router.push(FUTTY_AI_HREF)}
            />
          </View>
        </View>
      </NightHero>

      <MenuSection>
        <MenuRow
          testID="help-how-it-works"
          icon="info.circle.fill"
          label={t('help.howItWorks')}
          onPress={() => router.push('/account/how-it-works')}
        />
        <MenuRow testID="help-terms" icon="doc.text.fill" label={t('help.terms')} onPress={() => router.push('/account/terms')} />
        <MenuRow
          testID="help-guidelines"
          icon="person.2.fill"
          label={t('help.guidelines')}
          onPress={() => router.push(GUIDELINES_READ_HREF)}
        />
        <MenuRow
          testID="help-child-safety"
          icon="shield.fill"
          label={t('help.childSafety')}
          onPress={() => router.push(CHILD_SAFETY_HREF)}
        />
        <MenuRow
          testID="help-privacy"
          icon="lock.shield.fill"
          label={t('help.privacyPolicy')}
          onPress={() => router.push('/account/privacy-policy')}
        />
      </MenuSection>

      <SectionCard title={t('help.contactTitle')} testID="help-contact">
        <DocParagraph>{t('help.contactBody')}</DocParagraph>
        <DocEmailLink email="support@futty.app" subject="Futty Support" />
      </SectionCard>

      <FollowFutty />

      <DocHeading>{t('help.commonQuestions')}</DocHeading>
      <View style={styles.faqs}>
        {FAQS.map((id) => (
          <DocFAQ key={id} question={t(`help.faq.${id}Q`)}>
            {t(`help.faq.${id}A`)}
          </DocFAQ>
        ))}
      </View>
    </DocScreen>
  );
}

const styles = StyleSheet.create({
  faqs: { gap: space.sm },
  askRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  askButton: { flex: 1 },
});
