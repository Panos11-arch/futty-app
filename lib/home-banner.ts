// Home's rotating banner (S3; spec 15 section 0.6): Team of the Week →
// Profile → Leagues → Go Premium, every 5 seconds. Go Premium is left out for
// a player the server says is on Premium.
import type { IconSymbolName } from '@/components/ui/icon-mapping';
import { t } from '@/lib/i18n';

export const BANNER_ROTATE_MS = 5000;

export type BannerSlideId = 'team-of-the-week' | 'profile' | 'leagues' | 'premium';

export type BannerSlide = {
  id: BannerSlideId;
  /** Read in the app's language each time it's shown (N4b-2). */
  readonly title: string;
  icon: IconSymbolName;
  href: '/match/team-of-the-week' | '/profile' | '/leagues' | '/account/premium';
};

const slide = (id: BannerSlideId, key: string, icon: IconSymbolName, href: BannerSlide['href']): BannerSlide => ({
  id,
  get title() {
    return t(key);
  },
  icon,
  href,
});

const SLIDES: BannerSlide[] = [
  slide('team-of-the-week', 'home.banner.teamOfTheWeek', 'star.fill', '/match/team-of-the-week'),
  slide('profile', 'home.banner.profile', 'person.fill', '/profile'),
  slide('leagues', 'home.banner.leagues', 'trophy.fill', '/leagues'),
  // The same words as Premium to play's button.
  slide('premium', 'premiumToPlay.goPremium', 'crown.fill', '/account/premium'),
];

/** `premium` is the server's answer (isPremiumPlayer): null while loading. */
export function bannerSlides(premium: boolean | null): BannerSlide[] {
  return premium === true ? SLIDES.filter((one) => one.id !== 'premium') : SLIDES;
}

/** The slide after `index`, back to the first after the last. */
export function nextSlide(index: number, count: number): number {
  return count <= 1 ? 0 : (index + 1) % count;
}
