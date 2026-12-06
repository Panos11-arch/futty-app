import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { DocEmailLink, DocFAQ, DocHeading, DocParagraph, DocScreen } from '@/components/doc-screen';
import { FollowFutty } from '@/components/follow-futty';
import { MenuRow, MenuSection } from '@/components/menu-row';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { NightHero, SectionCard } from '@/components/venue/venue-parts';
import { space } from '@/constants/futty-theme';
import { FUTTY_AI_HREF } from '@/lib/futty-ai';
import { CHILD_SAFETY_HREF, GUIDELINES_READ_HREF } from '@/lib/posts/links';

/** Help (S2, spec 15 section 0.9): Futty AI (its chats, S13A), How Futty
 *  works, Terms and Privacy policy live here, then the support email and the
 *  FAQ. Explanations taken off other screens by the Words rules (S23c) live
 *  in the FAQ. The FAQ is also on the website, site/support/index.html: keep
 *  the two in sync (S23c leaves the site alone; it follows in its own PR).
 *  R5c: Follow Futty (spec 05 section 17) after Contact us. */
export default function HelpScreen() {
  return (
    <DocScreen>
      {/* R5c part 2 (image 23, look only): the one night hero holds the line
          and Ask Futty AI; the reading screens are pill rows; Contact us is a
          card with the email as a small pill. */}
      <NightHero testID="help-hero">
        <Text variant="body" tone="onNight">
          Book pitches, fill games and play leagues in Cyprus.
        </Text>
        <Button
          testID="help-futty-ai"
          label="Ask Futty AI"
          icon="bubble.left.fill"
          size="lg"
          fullWidth
          onPress={() => router.push(FUTTY_AI_HREF)}
        />
      </NightHero>

      <MenuSection>
        <MenuRow
          testID="help-how-it-works"
          icon="info.circle.fill"
          label="How Futty works"
          onPress={() => router.push('/account/how-it-works')}
        />
        <MenuRow testID="help-terms" icon="doc.text.fill" label="Terms of use" onPress={() => router.push('/account/terms')} />
        <MenuRow
          testID="help-guidelines"
          icon="person.2.fill"
          label="Community guidelines"
          onPress={() => router.push(GUIDELINES_READ_HREF)}
        />
        <MenuRow
          testID="help-child-safety"
          icon="shield.fill"
          label="Child safety"
          onPress={() => router.push(CHILD_SAFETY_HREF)}
        />
        <MenuRow
          testID="help-privacy"
          icon="lock.shield.fill"
          label="Privacy policy"
          onPress={() => router.push('/account/privacy-policy')}
        />
      </MenuSection>

      <SectionCard title="Contact us" testID="help-contact">
        <DocParagraph>Help, a bug or feedback: email us and we&apos;ll reply soon.</DocParagraph>
        <DocEmailLink email="support@futty.app" subject="Futty Support" />
      </SectionCard>

      <FollowFutty />

      <DocHeading>Common questions</DocHeading>
      <View style={styles.faqs}>
        <DocFAQ question="How do I book a pitch?">
          Tap Book a pitch on Home, tap a time, pick a pitch, then Continue and Pay.
        </DocFAQ>
        <DocFAQ question="How do I find players or opposition for a game?">
          Post from your booking that you need players or an opposing team. Other players can
          answer it.
        </DocFAQ>
        <DocFAQ question="How do league fixtures and scores work?">
          Once your team is in a league, the two captains agree a date. After the game each captain
          logs the score; when both match, it&apos;s confirmed.
        </DocFAQ>
        <DocFAQ question="How do I report a problem with another user?">
          Block the user or report the content in the app. For anything urgent, email us.
        </DocFAQ>
        <DocFAQ question="How do I delete my account?">
          Go to Account &gt; Settings &gt; Delete account. Cancel your upcoming games and pay
          anything you owe first. It deletes your login, profile details and saved cards, and
          can&apos;t be undone. Your past results stay in league tables as &quot;Former
          player&quot;. Can&apos;t sign in? Email us and we&apos;ll do it for you.
        </DocFAQ>
        <DocFAQ question="Why can’t I turn some notifications off?">
          They&apos;re about money or a cancelled game, so we always send them.
        </DocFAQ>
        <DocFAQ question="What are quiet hours?">
          Pushes that arrive during your quiet hours wait until they end. Set them in Settings &gt;
          Notifications.
        </DocFAQ>
        <DocFAQ question="How do WhatsApp reminders work?">
          Add your number, with the country code, in Settings &gt; Notifications to get game
          reminders on WhatsApp as well as, or instead of, push. Reply STOP on WhatsApp at any
          time to stop them.
        </DocFAQ>
        <DocFAQ question="Who sees my phone number?">
          Nobody, unless you turn on Show phone on profile in Settings &gt; Privacy. Then other
          players see it on your Community profile. It&apos;s off by default.
        </DocFAQ>
        <DocFAQ question="Why doesn’t my reset link open the app?">
          Open the link on the phone that has Futty installed. Links expire, so request a new one
          if it&apos;s old.
        </DocFAQ>
      </View>
    </DocScreen>
  );
}

const styles = StyleSheet.create({
  faqs: { gap: space.sm },
});
