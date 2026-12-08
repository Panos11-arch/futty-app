import type { PropsWithChildren } from 'react';
import { useState } from 'react';
import { Linking, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/button';
import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';

/** Shared layout for the plain-text screens under the account menu's Support
 *  and Legal information sections (Help, How Futty works, Terms of use,
 *  Privacy policy) — native views rather than a WebView loading docs/*.html,
 *  so these read in the app's own type/spacing instead of a plain browser
 *  page, and don't need react-native-webview added as a new dependency. */
export function DocScreen({
  updated,
  updatedLabel,
  children,
}: PropsWithChildren<{ updated?: string; updatedLabel?: string }>) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        {updated ? (
          <Text variant="caption" tone="inkMuted">
            {updatedLabel ?? t('account.docs.lastUpdated')}: {updated}
          </Text>
        ) : null}
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

export function DocHeading({ children }: PropsWithChildren) {
  const styles = useStyles();
  return (
    <Text variant="headline" accessibilityRole="header" style={styles.heading}>
      {children}
    </Text>
  );
}

export function DocParagraph({ children }: PropsWithChildren) {
  return <Text variant="body">{children}</Text>;
}

export function DocBullet({ children }: PropsWithChildren) {
  const styles = useStyles();
  return (
    <View style={styles.bulletRow}>
      <View style={styles.bulletDot} />
      <Text variant="body" style={styles.flex}>
        {children}
      </Text>
    </View>
  );
}

/** The email address as a small pill (R5c part 2, image 23); it opens the mail app. */
export function DocEmailLink({ email, subject }: { email: string; subject?: string }) {
  const styles = useStyles();
  const url = `mailto:${email}${subject ? `?subject=${encodeURIComponent(subject)}` : ''}`;
  return (
    <View style={styles.emailLink}>
      <Button label={email} variant="secondary" size="sm" icon="envelope.fill" onPress={() => Linking.openURL(url)} />
    </View>
  );
}

/** Tap-to-expand question, matching the <details>/<summary> pairs on the
 *  website's support page (site/support/index.html). R5c part 2 (image 23):
 *  a white pill that opens in place; open, it takes the card's corners so
 *  the answer's lines fit. */
export function DocFAQ({ question, children }: PropsWithChildren<{ question: string }>) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      onPress={() => setOpen((v) => !v)}
      style={[styles.faqCard, open && styles.faqOpen]}>
      <View style={styles.faqQuestionRow}>
        <Text variant="headline" style={styles.flex}>
          {question}
        </Text>
        <View style={styles.faqChevron}>
          <IconSymbol name={open ? 'chevron.down' : 'chevron.right'} size={ICON.small} color={colors.ink} />
        </View>
      </View>
      {open ? (
        <Text variant="body" tone="inkMuted">
          {children}
        </Text>
      ) : null}
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  content: { gap: space.md, padding: space.lg, paddingBottom: space.xxl },
  heading: { marginTop: space.sm },
  bulletRow: { flexDirection: 'row', gap: space.sm, paddingRight: space.sm },
  bulletDot: {
    width: space.xs + 1,
    height: space.xs + 1,
    borderRadius: radius.pill,
    backgroundColor: colors.inkMuted,
    marginTop: space.sm,
  },
  faqCard: {
    minHeight: MIN_TOUCH,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    paddingVertical: space.sm,
    paddingLeft: space.lg,
    paddingRight: space.sm,
    gap: space.sm,
  },
  faqOpen: { borderRadius: radius.card, paddingBottom: space.lg },
  faqChevron: {
    width: controlSize.pill.sm,
    height: controlSize.pill.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emailLink: { alignSelf: 'flex-start' },
  faqQuestionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
}));
