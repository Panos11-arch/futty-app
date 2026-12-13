import * as AppleAuthentication from 'expo-apple-authentication';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';

import {
  AuthError,
  AuthLink,
  AuthScreen,
  AuthTitle,
  AuthWordmark,
  PasswordStrengthMeter,
} from '@/components/auth-form';
import { DateOfBirthField } from '@/components/date-of-birth-field';
import { PhoneField } from '@/components/phone-field';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { useTheme } from '@/lib/theme';
import { phoneEntryError } from '@/lib/account-phone';
import { isDateOfBirthAllowed, tooYoungMessage } from '@/lib/age';
import { clearHandedOffEmail, handedOffEmail, useAuth } from '@/lib/auth';
import { describeAuthError, EmailTakenError, resendNeedsEmailMessage } from '@/lib/auth-errors';
import { signInWithApple, signInWithGoogle, useAppleSignInAvailable } from '@/lib/auth-providers';
import { emailError, passwordError, usernameError, useTouched } from '@/lib/auth-fields';
import { DEFAULT_COUNTRY, joinPhone, type Country } from '@/lib/countries';
import { useTranslation } from '@/lib/i18n';
import { getPasswordLengthError } from '@/lib/password';
import { preferences } from '@/lib/preferences';
import { USERNAME_PATTERN, usernameRulesMessage } from '@/lib/username';

type Mode = 'sign-in' | 'sign-up';

export default function SignInScreen() {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const { signIn, signUp, isUsernameAvailable, resendConfirmation, linkError, clearLinkError, sessionExpired } =
    useAuth();
  // Set by confirm-email (lib/auth.tsx signInHref). On web the email comes
  // through memory instead, so it never sits in the address bar.
  const params = useLocalSearchParams<{ mode?: string; email?: string }>();

  const rememberedEmail = preferences.getRememberedEmail();

  const [mode, setMode] = useState<Mode>(params.mode === 'sign-up' ? 'sign-up' : 'sign-in');
  const [email, setEmail] = useState(
    () => params.email ?? handedOffEmail() ?? rememberedEmail ?? ''
  );
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  // Spec 13, phone numbers: the mobile is required at sign-up.
  const [phoneCountry, setPhoneCountry] = useState<Country>(DEFAULT_COUNTRY);
  const [phoneNational, setPhoneNational] = useState('');
  const [rememberEmail, setRememberEmail] = useState(rememberedEmail !== null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { touch, shown, reset } = useTouched<'email' | 'username' | 'password' | 'phone'>();
  const appleAvailable = useAppleSignInAvailable();

  useEffect(() => {
    clearHandedOffEmail();
  }, []);

  const isSignUp = mode === 'sign-up';
  const passwordLengthError = isSignUp ? getPasswordLengthError(password) : null;
  const phoneError = isSignUp ? phoneEntryError(phoneCountry, phoneNational) : null;
  const canSubmit =
    email.trim().length > 0 &&
    password.length > 0 &&
    !passwordLengthError &&
    (!isSignUp || (username.trim().length > 0 && dateOfBirth.length > 0 && !phoneError));

  function switchMode() {
    setMode(isSignUp ? 'sign-in' : 'sign-up');
    setError(null);
    clearLinkError();
    reset();
  }

  // An expired or used email link (lib/auth.tsx): send a fresh one.
  async function resendLink() {
    if (busy) return;
    const address = email.trim();
    if (emailError(address)) {
      setError(resendNeedsEmailMessage());
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await resendConfirmation(address);
      clearLinkError();
      router.push({ pathname: '/confirm-email', params: { email: address } });
    } catch (cause) {
      setError(describeAuthError(cause));
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!canSubmit || busy) return;

    setBusy(true);
    setError(null);
    clearLinkError();

    // Written before the request: a successful sign-in unmounts this screen via
    // the route guards, so anything after the await may never run.
    preferences.setRememberedEmail(rememberEmail ? email.trim() : null);

    try {
      if (isSignUp) {
        const trimmedUsername = username.trim();

        if (!USERNAME_PATTERN.test(trimmedUsername)) {
          setError(usernameRulesMessage());
          return;
        }

        if (passwordLengthError) {
          setError(passwordLengthError);
          return;
        }

        // S12, A2: the server decides; under 14 never gets an account.
        if (!(await isDateOfBirthAllowed(dateOfBirth))) {
          setError(tooYoungMessage());
          return;
        }

        // Checked up front for a clear message. The unique index is the real
        // guard — see the race handling in supabase/schema.sql.
        if (!(await isUsernameAvailable(trimmedUsername))) {
          setError(t('auth.common.usernameTaken', { username: trimmedUsername }));
          return;
        }

        const { needsEmailConfirmation } = await signUp({
          email: email.trim(),
          password,
          username: trimmedUsername,
          fullName,
          dateOfBirth,
          phone: joinPhone(phoneCountry, phoneNational),
        });

        if (needsEmailConfirmation) {
          router.push({
            pathname: '/confirm-email',
            params: { email: email.trim() },
          });
          setPassword('');
          return;
        }
      } else {
        await signIn(email.trim(), password);
      }
      // On success the auth listener updates the session and the root layout
      // swaps this screen out, so there is nothing to navigate here.
    } catch (cause) {
      // Already registered: Supabase sent nothing, so there is nothing to
      // confirm. Offer sign-in with the same email instead.
      if (cause instanceof EmailTakenError) {
        setMode('sign-in');
        setPassword('');
        reset();
      }
      setError(describeAuthError(cause));
    } finally {
      setBusy(false);
    }
  }

  // Apple or Google (P13). A cancel shows nothing; a new user is sent to
  // choose-username by the root layout's guard.
  async function continueWith(signInWithProvider: typeof signInWithApple) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await signInWithProvider();
    } catch (cause) {
      setError(describeAuthError(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthScreen>
      <AuthWordmark />
      <AuthTitle>{isSignUp ? t('auth.common.createAccount') : t('auth.signIn.welcomeBack')}</AuthTitle>

      {/* Bug hunt bug 1: Supabase rejected the session and the app signed out. */}
      {sessionExpired && !isSignUp ? <Banner tone="warning" message={t('auth.session.expired')} /> : null}

      <TextField
        testID="sign-in-email"
        label={t('auth.common.email')}
        value={email}
        onChangeText={setEmail}
        onBlur={touch('email')}
        error={shown('email', emailError(email))}
        placeholder="you@example.com"
        autoCapitalize="none"
        autoComplete="email"
        autoCorrect={false}
        keyboardType="email-address"
        textContentType="emailAddress"
        editable={!busy}
      />

      {isSignUp ? (
        <>
          <TextField
            label={t('auth.common.username')}
            value={username}
            onChangeText={setUsername}
            onBlur={touch('username')}
            error={shown('username', usernameError(username))}
            autoCapitalize="none"
            autoComplete="username-new"
            autoCorrect={false}
            editable={!busy}
          />
          <TextField
            label={t('auth.common.fullName')}
            value={fullName}
            onChangeText={setFullName}
            autoCapitalize="words"
            autoComplete="name"
            textContentType="name"
            editable={!busy}
          />
          <DateOfBirthField
            testID="sign-in-dob"
            label={t('auth.common.dateOfBirth')}
            value={dateOfBirth}
            onChange={setDateOfBirth}
            disabled={busy}
          />
          <View style={styles.phone}>
            <Text variant="callout" tone="inkMuted">
              {t('auth.common.mobile')}
            </Text>
            <PhoneField
              country={phoneCountry}
              national={phoneNational}
              onChangeCountry={setPhoneCountry}
              onChangeNational={(value) => {
                setPhoneNational(value);
                touch('phone')();
              }}
            />
            {shown('phone', phoneError) ? (
              <Text variant="callout" tone="danger" accessibilityLiveRegion="polite" testID="sign-in-phone-error">
                {phoneError}
              </Text>
            ) : null}
          </View>
        </>
      ) : null}

      <TextField
        testID="sign-in-password"
        label={t('auth.common.password')}
        value={password}
        onChangeText={setPassword}
        onBlur={touch('password')}
        // The length rule shows as soon as there's input, as before.
        error={passwordLengthError ?? shown('password', passwordError(password, { isNew: isSignUp }))}
        autoCapitalize="none"
        autoComplete={isSignUp ? 'new-password' : 'current-password'}
        secureTextEntry
        textContentType={isSignUp ? 'newPassword' : 'password'}
        editable={!busy}
        onSubmitEditing={submit}
        returnKeyType="go"
      />

      {isSignUp ? <PasswordStrengthMeter password={password} /> : null}

      <View testID="sign-in-remember" style={[styles.toggleRow, { backgroundColor: colors.surface }]}>
        <Text variant="body" style={styles.toggleLabel}>
          {t('auth.signIn.rememberEmail')}
        </Text>
        <Switch
          accessibilityLabel={t('auth.signIn.rememberEmail')}
          value={rememberEmail}
          onValueChange={setRememberEmail}
          disabled={busy}
          trackColor={{ false: colors.border, true: colors.green }}
          thumbColor={colors.surface}
          ios_backgroundColor={colors.border}
        />
      </View>

      {error || linkError ? (
        <View testID="sign-in-error">
          <AuthError>{error ?? linkError}</AuthError>
        </View>
      ) : null}

      {linkError ? (
        <AuthLink label={t('auth.common.resendEmail')} onPress={resendLink} disabled={busy} />
      ) : null}

      <Button
        testID="sign-in-submit"
        label={isSignUp ? t('auth.signIn.signUp') : t('auth.common.signIn')}
        onPress={submit}
        disabled={!canSubmit}
        loading={busy}
        size="lg"
        fullWidth
      />

      <Text variant="callout" tone="inkMuted" style={styles.or}>
        {t('auth.signIn.or')}
      </Text>
      {appleAvailable ? (
        <AppleAuthentication.AppleAuthenticationButton
          buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
          buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
          cornerRadius={controlSize.pill.md / 2}
          style={styles.appleButton}
          onPress={() => continueWith(signInWithApple)}
        />
      ) : null}
      <Button
        label={t('auth.signIn.continueWithGoogle')}
        variant="secondary"
        onPress={() => continueWith(signInWithGoogle)}
        disabled={busy}
        fullWidth
      />

      {/* R5c part 2 (image 24): the two small pills share a row. */}
      <View style={styles.links}>
        <AuthLink
          label={isSignUp ? t('auth.signIn.signInInstead') : t('auth.signIn.createAccountLink')}
          onPress={switchMode}
          disabled={busy}
        />

        {isSignUp ? null : (
          <AuthLink
            label={t('auth.common.resetPassword')}
            onPress={() => router.push('/forgot-password')}
            disabled={busy}
          />
        )}
      </View>
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  // R5c part 2 (image 24): Remember my email is a pill row with its switch.
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    minHeight: controlSize.input,
    paddingLeft: space.lg,
    paddingRight: space.sm,
    paddingVertical: space.xs,
    borderRadius: radius.pill,
  },
  toggleLabel: { flex: 1 },
  phone: { gap: space.xs },
  or: { textAlign: 'center' },
  appleButton: { width: '100%', height: controlSize.pill.md },
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm },
});
