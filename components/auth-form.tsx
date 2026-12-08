// The sign-in and onboarding shell and its pieces (U6, docs/specs/15-design.md).
// Tokens only. AuthButton, AuthField, AuthError, AuthNotice and AuthLink are
// also used by older screens, so their props stay as they were; new screens
// use components/ui directly.
import type { ComponentProps, PropsWithChildren } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { Image } from 'expo-image';

import { DISABLED_OPACITY, slopTo44 } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { StatusPill } from '@/components/ui/status-pill';
import { Text, type TextTone } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';
import { getPasswordStrength } from '@/lib/password';

type IconName = ComponentProps<typeof IconSymbol>['name'];

/** One column on the canvas, keyboard-aware, vertically centred. */
export function AuthScreen({ children }: PropsWithChildren) {
  const styles = useStyles();
  return (
    <View style={styles.screen}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

/** The app's Futty logo and the wordmark, in ink (R5c part 2, image 24).
 *  The basic logo: no one is signed in yet on most of these screens, so
 *  there is no Premium to show. */
export function AuthWordmark() {
  const styles = useStyles();
  return (
    <View style={styles.wordmark}>
      <Image
        testID="auth-logo"
        source={LOGO}
        contentFit="cover"
        style={styles.logo}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
      <Text variant="display" accessibilityRole="header">
        Futty
      </Text>
    </View>
  );
}

const LOGO = require('@/assets/images/icon.png');

export function AuthTitle({ children }: PropsWithChildren) {
  return <Text variant="title">{children}</Text>;
}

export function AuthSubtitle({ children }: PropsWithChildren) {
  return (
    <Text variant="body" tone="inkMuted">
      {children}
    </Text>
  );
}

/** A bare input for older screens; the auth screens use components/ui TextField. */
export function AuthField(props: TextInputProps) {
  const styles = useStyles();
  const { colors, maxFontSizeMultiplier } = useTheme();
  return (
    <TextInput
      placeholderTextColor={colors.inkMuted}
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      {...props}
      style={[styles.input, props.multiline && styles.multiline, props.style]}
    />
  );
}

type AuthButtonProps = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  /** Renders as a low-emphasis outline instead of a filled button. */
  variant?: 'primary' | 'secondary';
  /** Trailing icon, e.g. a checkmark on a toggle button that's currently on. */
  icon?: IconName;
  /** Sizes to its label instead of stretching to fill its container. */
  compact?: boolean;
};

export function AuthButton({ label, onPress, disabled, busy, variant = 'primary', icon, compact }: AuthButtonProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const isPrimary = variant === 'primary';
  const tone: TextTone = isPrimary ? 'onBrand' : 'brand';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled || !!busy, busy: !!busy }}
      onPress={onPress}
      disabled={disabled || busy}
      style={[
        styles.button,
        isPrimary ? styles.buttonPrimary : styles.buttonSecondary,
        compact && styles.buttonCompact,
        (disabled || busy) && styles.inactive,
      ]}>
      {busy ? (
        <ActivityIndicator color={colors[tone]} />
      ) : (
        <View style={styles.buttonLabelRow}>
          <Text variant="headline" tone={tone}>
            {label}
          </Text>
          {icon ? <IconSymbol name={icon} size={20} color={colors[tone]} /> : null}
        </View>
      )}
    </Pressable>
  );
}

export function AuthError({ children }: PropsWithChildren) {
  return (
    <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
      {children}
    </Text>
  );
}

export function AuthNotice({ children }: PropsWithChildren) {
  return (
    <Text variant="callout" tone="success">
      {children}
    </Text>
  );
}

// The word for each step is auth.strength.<level> (N4b-1a).
const STRENGTH_CONFIG = {
  weak: { tone: 'danger', pill: 'danger', filled: 1 },
  medium: { tone: 'warning', pill: 'warning', filled: 2 },
  strong: { tone: 'success', pill: 'positive', filled: 3 },
} as const;

/** Live weak/medium/strong indicator, based on length + character variety:
 *  a three-step bar and its word in a pill (R5c part 2, image 24). */
export function PasswordStrengthMeter({ password }: { password: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const strength = getPasswordStrength(password);
  if (!strength) return null;
  const config = STRENGTH_CONFIG[strength];
  const level = t(`auth.strength.${strength}`);

  return (
    <View style={styles.strengthWrap} accessible accessibilityLabel={t('auth.strength.label', { level })}>
      <View style={styles.strengthBars}>
        {[0, 1, 2].map((i) => (
          <View
            key={i}
            testID={`strength-step-${i}`}
            style={[styles.strengthBar, { backgroundColor: i < config.filled ? colors[config.tone] : colors.border }]}
          />
        ))}
      </View>
      <StatusPill testID="strength-pill" label={level} tone={config.pill} />
    </View>
  );
}

/** A small pill (R5c part 2, image 24: Create account, Reset password, Sign
 *  out), its touch area at least 44 points tall. */
export function AuthLink({ label, onPress, disabled }: Omit<AuthButtonProps, 'variant' | 'busy'>) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      onPress={onPress}
      disabled={disabled}
      hitSlop={slopTo44(controlSize.pill.sm)}
      style={[styles.link, disabled && styles.inactive]}>
      <Text variant="callout" style={styles.linkText}>
        {label}
      </Text>
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors, type }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.xl,
  },
  wordmark: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.lg },
  logo: { width: controlSize.circle.md, height: controlSize.circle.md, borderRadius: radius.pill },
  input: {
    ...type.body,
    color: colors.ink,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderRadius: radius.pill,
    minHeight: controlSize.input,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
  },
  multiline: { borderRadius: radius.card },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    marginTop: space.sm,
    minHeight: controlSize.pill.lg,
    paddingHorizontal: space.lg,
  },
  buttonPrimary: { backgroundColor: colors.brand },
  buttonSecondary: { borderWidth: 1, borderColor: colors.positive, backgroundColor: colors.surface },
  buttonCompact: { alignSelf: 'flex-start', paddingHorizontal: space.xl },
  inactive: { opacity: DISABLED_OPACITY },
  buttonLabelRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  link: {
    alignSelf: 'center',
    minHeight: controlSize.pill.sm,
    justifyContent: 'center',
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  linkText: { textAlign: 'center' },
  strengthWrap: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  strengthBars: { flex: 1, flexDirection: 'row', gap: space.xs },
  strengthBar: { flex: 1, height: space.xs, borderRadius: radius.pill },
}));
