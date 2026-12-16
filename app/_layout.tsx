import { APPLE_PAY_MERCHANT_ID } from '@/lib/wallet-pay';
import { Sentry } from '@/lib/sentry';

import { IBMPlexMono_500Medium, IBMPlexMono_600SemiBold } from '@expo-google-fonts/ibm-plex-mono';
import {
  Cairo_400Regular,
  Cairo_500Medium,
  Cairo_600SemiBold,
  Cairo_700Bold,
  Cairo_800ExtraBold,
} from '@expo-google-fonts/cairo';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_800ExtraBold,
} from '@expo-google-fonts/inter';
import {
  Lexend_400Regular,
  Lexend_500Medium,
  Lexend_600SemiBold,
  Lexend_700Bold,
  Lexend_800ExtraBold,
} from '@expo-google-fonts/lexend';
import { getFocusedRouteNameFromRoute, ThemeProvider as NavigationThemeProvider } from '@react-navigation/native';
import { StripeProvider } from '@stripe/stripe-react-native';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, useColorScheme, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import 'react-native-reanimated';

import { AuthLink, AuthScreen, AuthWordmark } from '@/components/auth-form';
import { LanguageSync } from '@/components/language-sync';
import { KickoffSplash } from '@/components/launch/kickoff-splash';
import { LoadingTip } from '@/components/loading-tip';
import { LockScreen } from '@/components/lock-screen';
import { HeaderTitle } from '@/components/navigation/header-title';
import { Banner } from '@/components/ui/banner';
import { TAB_BAR_HEIGHT } from '@/components/ui/foundation';
import { space } from '@/constants/futty-theme';
import { PremiumIconSync } from '@/components/premium-icon-sync';
import { AppLockProvider, useAppLock } from '@/lib/app-lock';
import { useAgeStatus } from '@/lib/age';
import { AuthProvider, useAuth } from '@/lib/auth';
import { useNeedsProfileSetup } from '@/lib/auth-providers';
import { useTranslation } from '@/lib/i18n';
import { tabsBackTitle } from '@/lib/navigation-a11y';
import { readLaunchIcon } from '@/lib/premium-icon';
import { PushTapHandler } from '@/lib/push-tap';
import { navigationTheme, ThemeProvider, useTheme } from '@/lib/theme';

export const unstable_settings = {
  anchor: '(tabs)',
};

// Held up until fonts finish loading (below), rather than the default
// auto-hide — otherwise the splash could hide before Home's brand fonts are
// ready, flashing the fallback system font for a frame. The native launch
// screen is plain white or black, as the phone's light or dark mode
// (app.json); KickoffSplash takes over from it.
SplashScreen.preventAutoHideAsync();

// KickoffSplash plays in the Premium colours when the app was launched from
// the Premium icon. Read now, while the fonts load, so the answer is in
// before it starts; if it isn't, it plays the Basic colours.
void readLaunchIcon();

// Applied to every pushed screen with a native header (Book, Squads, Premium)
// so the header matches the live theme (light or dark) instead of React
// Navigation's default chrome. The navigation ThemeProvider below should
// cascade this on its own, but setting it explicitly too means it doesn't
// depend on that cascade working correctly on every platform.
function useBrandedHeaderOptions() {
  const { colors, type } = useTheme();
  return useMemo(
    () =>
      ({
        headerStyle: { backgroundColor: colors.canvas },
        headerTintColor: colors.ink,
        headerTitleStyle: { fontFamily: type.headline.fontFamily, color: colors.ink },
        // Retest 14 December: on the type scale, one line, shrinks to fit
        // then "…", clear of the back button (components/navigation/header-title).
        headerTitle: ({ children }: { children: string }) => <HeaderTitle>{children}</HeaderTitle>,
        // Chevron only, no previous screen's title next to it — the default
        // shows e.g. "< Profile" beside the back arrow on every pushed screen,
        // which reads as clutter rather than useful context.
        headerBackButtonDisplayMode: 'minimal',
      }) as const,
    [colors, type],
  );
}

/** Held in place of the navigator while a signed-in user's profile is read
 *  (P13), so one with no username never reaches (tabs). Sign out is the way
 *  out if the read keeps failing. */
function ProfileCheckScreen() {
  const { signOut } = useAuth();
  const { colors } = useTheme();
  const { t } = useTranslation();
  return (
    <AuthScreen>
      <AuthWordmark />
      {/* P1c: the native splash can't show text, so the tip goes here. */}
      <LoadingTip />
      <ActivityIndicator color={colors.positive} accessibilityLabel={t('nav.profileCheck.loading')} />
      <AuthLink label={t('nav.profileCheck.signOut')} onPress={() => signOut().catch(() => {})} />
    </AuthScreen>
  );
}

/** Floats just above the tab bar, so nothing under it is pushed about. */
function OfflineBanner() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  return (
    <View
      testID="offline-banner"
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: space.lg,
        right: space.lg,
        bottom: insets.bottom + TAB_BAR_HEIGHT + space.sm,
      }}>
      <Banner tone="warning" message={t('auth.session.offline')} />
    </View>
  );
}

export function RootNavigator({ onFirstScreen }: { onFirstScreen?: () => void } = {}) {
  const { session, initializing, isRecovering, connection } = useAuth();
  const { locked } = useAppLock();
  const brandedHeaderOptions = useBrandedHeaderOptions();
  // Every title is read here, on each render, so it follows the app's
  // language; never when this file is imported (N4b-shared).
  const { t } = useTranslation();
  // A new Apple or Google user has no username yet (P13).
  const profileSetup = useNeedsProfileSetup(session && !isRecovering ? session.user.id : null);
  // S12: then the date of birth (A1) and the under-14 lock (A2), checked on
  // the server once the username is set.
  const ageStatus = useAgeStatus(session && !isRecovering && profileSetup === false ? session.user.id : null);

  // The launch animation (KickoffSplash) waits for the first screen: the
  // auth state is known and a screen is drawn under it. The profile check
  // counts: it has its own Sign out, for when the read keeps failing.
  useEffect(() => {
    if (!initializing) onFirstScreen?.();
  }, [initializing, onFirstScreen]);

  // Rendering the guards before the stored session is read would flash the
  // sign-in screen for users who are already signed in.
  if (initializing) return null;

  // Returned in place of the navigator, not layered over it, so no app content
  // is mounted — or screenshotted by the OS task switcher — while locked.
  if (locked) return <LockScreen />;

  // A recovery link signs the user in before they have chosen a new password,
  // so the session alone is not enough to let them into the app.
  const signedIn = !!session && !isRecovering;

  // Until we know whether a signed-in user has a username, show neither the
  // app nor choose-username.
  if (signedIn && profileSetup === 'loading') return <ProfileCheckScreen />;

  const needsProfileSetup = profileSetup === true;
  // Until we know the age status, neither the app nor the date of birth.
  if (signedIn && !needsProfileSetup && ageStatus === 'loading') return <ProfileCheckScreen />;

  const ageChecked = signedIn && !needsProfileSetup;
  const needsDateOfBirth = ageChecked && ageStatus === 'needs_dob';
  const ageLocked = ageChecked && ageStatus === 'too_young';
  const inApp = ageChecked && ageStatus === 'ok';

  return (
    // Explicit flex:1, not a bare Fragment, so the overlays below (push
    // taps, the Premium icon) always have a full-height box. The floating
    // Futty AI button is gone (S2): Account → Help opens the chat.
    <View style={{ flex: 1 }}>
      <Stack>
        <Stack.Protected guard={inApp}>
          <Stack.Screen
            name="(tabs)"
            // A pushed screen's back button reads the tab it returns to,
            // never "(tabs)" (QA 24 November, bug 7).
            options={({ route }) => ({ headerShown: false, title: tabsBackTitle(getFocusedRouteNameFromRoute(route)) })}
          />
          <Stack.Screen
            name="modal"
            options={{ presentation: 'modal', title: t('nav.titles.modal'), ...brandedHeaderOptions }}
          />
          <Stack.Screen
            name="premium-plan"
            options={{ presentation: 'modal', headerShown: false }}
          />
          {/* transparentModal + animation:'none': the screen itself renders
              PopupModal (item 3), which already slides in on its own — this
              avoids a jarring double-transition (native push, then the
              popup's own slide) stacked on top of it. */}
          <Stack.Screen
            name="fixture-confirmed"
            options={{ presentation: 'transparentModal', animation: 'none', headerShown: false }}
          />
          <Stack.Screen name="book" options={{ title: t('nav.titles.book'), ...brandedHeaderOptions }} />
          <Stack.Screen
            name="booking-payment"
            options={{ title: t('nav.titles.bookingPayment'), ...brandedHeaderOptions }}
          />
          <Stack.Screen name="squads" options={{ title: t('nav.titles.squads'), ...brandedHeaderOptions }} />
          <Stack.Screen
            name="edit-profile"
            options={{ title: t('nav.titles.editProfile'), ...brandedHeaderOptions }}
          />
          <Stack.Screen
            name="matchmaking"
            options={{ title: t('nav.titles.matchmaking'), ...brandedHeaderOptions }}
          />
          <Stack.Screen
            name="fixture-chat"
            options={{ title: t('nav.titles.fixtureChat'), ...brandedHeaderOptions }}
          />
          <Stack.Screen
            name="upcoming-fixtures"
            options={{ title: t('nav.titles.upcomingFixtures'), ...brandedHeaderOptions }}
          />
          <Stack.Screen
            name="my-bookings"
            options={{ title: t('nav.titles.myBookings'), ...brandedHeaderOptions }}
          />
          <Stack.Screen
            name="previous-games"
            options={{ title: t('nav.titles.previousGames'), ...brandedHeaderOptions }}
          />
          <Stack.Screen
            name="notifications"
            options={{ title: t('nav.titles.notifications'), ...brandedHeaderOptions }}
          />
          <Stack.Screen
            name="account/index"
            options={{ title: t('nav.titles.account'), ...brandedHeaderOptions }}
          />
          <Stack.Screen
            name="account/premium"
            options={{ title: t('nav.titles.premium'), ...brandedHeaderOptions }}
          />
          <Stack.Screen
            name="account/activity/index"
            options={{ title: t('nav.titles.activity'), ...brandedHeaderOptions }}
          />
          <Stack.Screen
            name="account/activity/matches"
            options={{ title: t('nav.titles.activityMatches'), ...brandedHeaderOptions }}
          />
          <Stack.Screen
            name="account/activity/teams"
            options={{ title: t('nav.titles.activityTeams'), ...brandedHeaderOptions }}
          />
          <Stack.Screen
            name="account/payments/index"
            options={{ title: t('nav.titles.payments'), ...brandedHeaderOptions }}
          />
          <Stack.Screen
            name="account/payments/methods"
            options={{ title: t('nav.titles.paymentMethods'), ...brandedHeaderOptions }}
          />
          <Stack.Screen
            name="account/payments/transactions"
            options={{ title: t('nav.titles.transactions'), ...brandedHeaderOptions }}
          />
          <Stack.Screen
            name="account/settings/index"
            options={{ title: t('settings.title'), ...brandedHeaderOptions }}
          />
          <Stack.Screen
            name="account/settings/privacy"
            options={{ title: t('privacySettings.title'), ...brandedHeaderOptions }}
          />
          <Stack.Screen
            name="account/settings/notifications"
            options={{ title: t('notificationSettings.title'), ...brandedHeaderOptions }}
          />
          <Stack.Screen
            name="account/settings/security"
            options={{ title: t('security.title'), ...brandedHeaderOptions }}
          />
          <Stack.Screen
            name="account/settings/appearance"
            options={{ title: t('appearance.title'), ...brandedHeaderOptions }}
          />
          <Stack.Screen
            name="account/settings/accessibility"
            options={{ title: t('accessibility.title'), ...brandedHeaderOptions }}
          />
          <Stack.Screen name="account/help" options={{ title: t('help.title'), ...brandedHeaderOptions }} />
          <Stack.Screen
            name="account/how-it-works"
            options={{ title: t('nav.titles.howItWorks'), ...brandedHeaderOptions }}
          />
          <Stack.Screen name="account/terms" options={{ title: t('nav.titles.terms'), ...brandedHeaderOptions }} />
          <Stack.Screen
            name="account/privacy-policy"
            options={{ title: t('nav.titles.privacyPolicy'), ...brandedHeaderOptions }}
          />
          {/* The phone ask (spec 13, phone numbers, section 1) opens as a modal.
              Set here, never from inside the screen: on iOS a presentation
              change after opening re-creates the screen, which closed the
              keyboard and emptied the field (TestFlight 1.0.0 (14)). */}
          <Stack.Screen
            name="account/phone"
            options={{ presentation: 'modal', title: t('accountPhone.title'), ...brandedHeaderOptions }}
          />
          <Stack.Screen
            name="venue-dashboard"
            options={{ title: t('nav.titles.venueDashboard'), ...brandedHeaderOptions }}
          />
          <Stack.Screen
            name="join-squad-post"
            options={{ title: t('nav.titles.joinSquadPost'), ...brandedHeaderOptions }}
          />
          <Stack.Screen
            name="player-profile"
            options={{ title: t('nav.titles.player'), ...brandedHeaderOptions }}
          />
          <Stack.Screen
            name="team-profile"
            options={{ title: t('nav.titles.team'), ...brandedHeaderOptions }}
          />
        </Stack.Protected>

        <Stack.Protected guard={signedIn && needsProfileSetup}>
          <Stack.Screen name="choose-username" options={{ headerShown: false }} />
        </Stack.Protected>
        <Stack.Protected guard={needsDateOfBirth}>
          <Stack.Screen name="date-of-birth" options={{ headerShown: false, gestureEnabled: false }} />
        </Stack.Protected>
        <Stack.Protected guard={ageLocked}>
          <Stack.Screen name="age-locked" options={{ headerShown: false, gestureEnabled: false }} />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="sign-in" options={{ headerShown: false }} />
          <Stack.Screen name="confirm-email" options={{ headerShown: false }} />
          <Stack.Screen name="forgot-password" options={{ headerShown: false }} />
          <Stack.Screen name="reset-password" options={{ headerShown: false }} />
        </Stack.Protected>
      </Stack>
      {inApp ? <PushTapHandler /> : null}
      {/* The Premium home-screen icon, checked once per launch. */}
      {inApp ? <PremiumIconSync /> : null}
      {inApp ? <LanguageSync /> : null}
      {/* Bug hunt bug 1: the session can't be refreshed for want of a
          connection. The player stays signed in, and the refresh is tried
          again by itself (lib/auth.tsx); the banner goes when it works. */}
      {inApp && connection === 'offline' ? <OfflineBanner /> : null}
    </View>
  );
}

/**
 * The launch animation plays once per app process (a cold start). Exported
 * so tests can start a fresh process.
 */
export const kickoff = { played: false };

/**
 * Whether KickoffSplash shows: decided once fonts have loaded, in the same
 * render that first draws the app, so nothing shows between the native
 * launch screen and it. Never on a return from the background: not when the
 * app was started in the background, and if the app leaves while it plays
 * it's dropped.
 */
function useKickoff(fontsLoaded: boolean) {
  const decided = useRef<boolean | null>(null);
  if (fontsLoaded && decided.current === null) {
    decided.current = !kickoff.played && AppState.currentState !== 'background';
    kickoff.played = true;
  }
  const [done, setDone] = useState(false);
  const showing = decided.current === true && !done;

  useEffect(() => {
    if (!showing) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') setDone(true);
    });
    return () => sub.remove();
  }, [showing]);

  const finish = useCallback(() => setDone(true), []);
  return { showing, finish };
}

/** React Navigation's chrome and the status bar follow the live theme. */
function ThemedNavigation({ onFirstScreen }: { onFirstScreen: () => void }) {
  const theme = useTheme();
  const navTheme = useMemo(() => navigationTheme(theme), [theme]);
  return (
    <NavigationThemeProvider value={navTheme}>
      <RootNavigator onFirstScreen={onFirstScreen} />
      {/* Light text on the dark theme, dark text on the light one, whatever
          the phone's own setting is. */}
      <StatusBar style={theme.scheme === 'dark' ? 'light' : 'dark'} />
    </NavigationThemeProvider>
  );
}

export default Sentry.wrap(function RootLayout() {
  // Cairo for headings and numbers, Inter for the rest, Lexend for the
  // dyslexia-friendly font (spec 15 sections 0.3 and 0.4). All SIL OFL 1.1.
  const [fontsLoaded] = useFonts({
    Cairo_400Regular,
    Cairo_500Medium,
    Cairo_600SemiBold,
    Cairo_700Bold,
    Cairo_800ExtraBold,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold,
    Lexend_400Regular,
    Lexend_500Medium,
    Lexend_600SemiBold,
    Lexend_700Bold,
    Lexend_800ExtraBold,
    IBMPlexMono_500Medium,
    IBMPlexMono_600SemiBold,
  });
  const launch = useKickoff(fontsLoaded);
  // The phone's own mode, which the launch screen and KickoffSplash follow.
  const phoneScheme = useColorScheme();
  const [firstScreen, setFirstScreen] = useState(false);
  const onFirstScreen = useCallback(() => setFirstScreen(true), []);

  // KickoffSplash is drawn in this same render, so the native launch screen
  // can go as soon as the fonts are in.
  useEffect(() => {
    if (fontsLoaded) SplashScreen.hideAsync();
  }, [fontsLoaded]);

  if (!fontsLoaded) return null;

  return (
    // Root cause of the recurring "close button unreachable" reports (items
    // 1 & 2): react-native-gesture-handler is a dependency of React
    // Navigation's native-stack, but nothing ever wrapped the app in
    // GestureHandlerRootView — required at the app root per React
    // Navigation's own setup docs. Without it, gesture-handler's native
    // responder system isn't initialized, which is documented to cause
    // exactly this class of bug (unreliable/dropped touches on nested
    // Pressables, especially Android) no matter how the button itself is
    // styled — restyling/z-index/hitSlop changes alone could never have
    // fixed it.
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StripeProvider
        publishableKey={process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? ''}
        merchantIdentifier={APPLE_PAY_MERCHANT_ID}>
        <AuthProvider>
          <AppLockProvider>
            <ThemeProvider>
              <ThemedNavigation onFirstScreen={onFirstScreen} />
              {launch.showing ? (
                <>
                  <KickoffSplash ready={firstScreen} onDone={launch.finish} />
                  {/* Dark status bar text on the white background (light mode),
                      light text on the black one (dark mode). */}
                  <StatusBar style={phoneScheme === 'dark' ? 'light' : 'dark'} />
                </>
              ) : null}
            </ThemeProvider>
          </AppLockProvider>
        </AuthProvider>
      </StripeProvider>
    </GestureHandlerRootView>
  );
});
