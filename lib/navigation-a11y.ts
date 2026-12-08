// What screen readers hear for the tab bar and the back button (QA 24
// November, bugs 6 and 7). Hidden routes (play, team, leagues) live in the
// tab navigator without a place on the bar, so they're never counted.
import type { Platform } from 'react-native';

import { t } from '@/lib/i18n';

/** A tab: its route name, and its title in the app's language, read each
 *  time (N4b-shared), never frozen when this file is imported. */
function tab<Name extends string>(name: Name, key: string) {
  return {
    name,
    get title(): string {
      return t(key);
    },
  };
}

/** The items on the bar, in order (S2, docs/specs/15-design.md section 0.5).
 *  "card" is the Card button in the middle: not a route, it opens a sheet. */
export const VISIBLE_TABS = [
  tab('index', 'nav.tabs.home'),
  tab('community', 'nav.tabs.community'),
  tab('card', 'nav.tabs.myCard'),
  tab('rankings', 'nav.tabs.rankings'),
  tab('profile', 'nav.tabs.profile'),
] as const;

export type BarItemName = (typeof VISIBLE_TABS)[number]['name'];

/** VoiceOver: "Home, tab, 1 of 5", counting only the items on the bar (by
 *  default the hidden routes were counted). TalkBack: the name alone, as it
 *  adds the role itself (by default it read ", Profile"). */
export function tabAccessibilityLabel(title: string, index: number, os: typeof Platform.OS): string {
  return os === 'ios' ? t('nav.tabs.a11y', { title, index: index + 1, total: VISIBLE_TABS.length }) : title;
}

/** The title of the tabs screen as a pushed screen's back button reads it:
 *  the tab it goes back to, never the route group's name "(tabs)". The
 *  hidden team route redirects to Play; leagues is its own screen (S9). */
export function tabsBackTitle(focusedRoute: string | undefined): string {
  if (focusedRoute === 'play' || focusedRoute === 'team') return t('nav.tabs.play');
  if (focusedRoute === 'leagues') return t('nav.tabs.leagues');
  if (focusedRoute === 'community') return t('nav.tabs.community');
  if (focusedRoute === 'rankings') return t('nav.tabs.rankings');
  if (focusedRoute === 'profile') return t('nav.tabs.profile');
  return t('nav.tabs.home');
}
