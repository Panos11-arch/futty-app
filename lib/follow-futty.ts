// Follow Futty (spec 05 section 17, decided by Panos, 4 December): the
// Instagram and Facebook pages, at the bottom of the Account menu, on Help
// and in the website's footer (tests/site/follow-links.test.ts checks the
// site against this list). Not on Home or the game screens.
import { Linking } from 'react-native';

export type FollowLink = { site: 'Instagram' | 'Facebook'; handle: string | null; url: string };

export const FOLLOW_LINKS: readonly FollowLink[] = [
  { site: 'Instagram', handle: '@app.futty', url: 'https://www.instagram.com/app.futty' },
  { site: 'Facebook', handle: null, url: 'https://www.facebook.com/people/Futty-App/61596716099743/' },
];

/** Opens the page in its app or the browser; a phone that can't open it does nothing. */
export function openFollowLink(link: FollowLink) {
  Linking.openURL(link.url).catch(() => {});
}
