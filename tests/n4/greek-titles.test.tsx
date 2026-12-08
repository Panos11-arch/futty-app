// N4: the pilot screens set their own titles (<Stack.Screen options /> inside
// the screen), because app/_layout.tsx is shared and keeps its English titles
// for every other screen. expo-router applies a screen's options in a layout
// effect: React first commits the layout's English title, then replaces it
// with the Greek one in the same synchronous pass. On the new architecture
// (SDK 55) a layout effect's update is applied before the frame is drawn, so
// the English title should never be seen; Jest can't see frames, so this
// pins the order (English once, then Greek, nothing after) and the PR asks
// for a check on a phone set to Greek.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Stack } from 'expo-router';
import { renderRouter, screen } from 'expo-router/testing-library';
import { useLayoutEffect } from 'react';
import { Text } from 'react-native';

import { i18n } from '@/lib/i18n';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' }, signOut: jest.fn() }) }));
jest.mock('@/lib/account', () => ({ deleteMyAccount: jest.fn() }));
jest.mock('@/lib/futty-ai', () => ({ FUTTY_AI_HREF: '/futty-ai' }));

/** Every title the header has drawn, in order. */
const drawn: string[] = [];
function HeaderTitle({ children }: { children: string }) {
  useLayoutEffect(() => {
    drawn.push(children);
  });
  return <Text testID="header-title">{children}</Text>;
}

// The layout's titles, as app/_layout.tsx has them (English).
const routes = () => ({
  _layout: () => (
    <Stack screenOptions={{ headerTitle: (props) => <HeaderTitle>{props.children}</HeaderTitle> }}>
      <Stack.Screen name="account/settings/index" options={{ title: 'Settings' }} />
      <Stack.Screen name="account/help" options={{ title: 'Help' }} />
    </Stack>
  ),
  'account/settings/index': require('@/app/account/settings/index'),
  'account/help': require('@/app/account/help'),
});

beforeEach(() => {
  drawn.length = 0;
});
afterAll(async () => {
  await i18n.changeLanguage('en');
});

it.each([
  ['/account/settings', 'Ρυθμίσεις', 'Settings'],
  ['/account/help', 'Βοήθεια', 'Help'],
])('%s in Greek: the header shows %s, replacing %s in the first pass', async (url, greek, english) => {
  await i18n.changeLanguage('el');
  await renderRouter(routes(), { initialUrl: url });
  expect(screen.getByTestId('header-title')).toHaveTextContent(greek);
  // The layout's English title only in the first commit, replaced in the
  // same synchronous pass (expo-router's layout effect), then Greek only.
  expect(drawn).toEqual([english, greek]);
  expect(screen.queryByText(english)).toBeNull();
  await screen.unmount();
});

it('in English the titles are today’s', async () => {
  await i18n.changeLanguage('en');
  await renderRouter(routes(), { initialUrl: '/account/settings' });
  expect(screen.getByTestId('header-title')).toHaveTextContent('Settings');
  await screen.unmount();
});

// N4b-shared: app/_layout.tsx now reads every title through t() at render
// (tests/n4b-shared/greek-nav.test.tsx checks the words in both languages).
it('app/_layout.tsx reads every screen’s title through t(), never a fixed English one', () => {
  const layout = readFileSync(join(__dirname, '..', '..', 'app', '_layout.tsx'), 'utf8');
  expect(layout).not.toMatch(/title: '/);
  for (const key of ['settings.title', 'privacySettings.title', 'notificationSettings.title', 'security.title', 'appearance.title', 'accessibility.title', 'help.title', 'nav.titles.book', 'nav.titles.squads']) {
    expect(layout).toContain(`title: t('${key}')`);
  }
  // The two N4 lines: lib/i18n starts with LanguageSync, which saves the language.
  expect(layout).toContain("import { LanguageSync } from '@/components/language-sync';");
  expect(layout).toContain('{inApp ? <LanguageSync /> : null}');
});
