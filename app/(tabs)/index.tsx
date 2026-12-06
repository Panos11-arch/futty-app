// Home (S3; spec 15 section 0.6; images 01 and 26; Playtomic's home). Under
// the fixed header (S2) everything scrolls as one page, in the agreed order:
// greeting, quick actions, Log the score (with Vote for man of the match),
// How was the game? (N3, spec 05 section 17), Upcoming matches, Recent results (30 November), Games needing players,
// Featured event, the rotating banner, Futty Games (G1). Every section
// hides itself when it has nothing to show.
//
// The owed banner, the invite pop-up (I1) and a half pitch's
// no-opponent choice (B3) aren't in the agreed image; they sit right under the quick actions so money owed always
// shows. Nothing that loads sits above the quick actions: a button moving
// under a finger drops the tap.
//
// S24: the sections are one memoised group, so they render again only on a
// pull to refresh, never when Home itself re-renders (the starting-level
// check settling after mount, a theme change).
import { memo, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import { AdBanner } from '@/components/ads/ad-banner';
import { NoOpponentChoices } from '@/components/booking/no-opponent-choices';
import { FeaturedEvent } from '@/components/home/featured-event';
import { FuttyGamesSection } from '@/components/home/futty-games-section';
import { GameFeedbackSection } from '@/components/home/game-feedback-section';
import { GamesNeedingPlayers } from '@/components/home/games-needing-players';
import { HomeBanner } from '@/components/home/home-banner';
import { HomeGreeting } from '@/components/home/home-greeting';
import { InvitePopup } from '@/components/home/invite-popup';
import { LogScoreSection } from '@/components/home/log-score-section';
import { OwedBanner } from '@/components/home/owed-banner';
import { QuickActions } from '@/components/home/quick-actions';
import { RecentResults } from '@/components/home/recent-results';
import { UpcomingMatches } from '@/components/home/upcoming-matches';
import { OpponentOfferPopup } from '@/components/match/opponent/opponent-offer-popup';
import { space } from '@/constants/futty-theme';
import { useAgeRangeCheck } from '@/lib/declared-age-range';
import { useStartingLevelOffer } from '@/lib/match/use-levels';
import { makeStyles, useTheme } from '@/lib/theme';

export default function HomeScreen() {
  const styles = useStyles();
  // S7b: the age backup (Declared Age Range / Play Age Signals), once a day.
  useAgeRangeCheck();
  const { colors } = useTheme();
  // A5b: the five starting-level questions, once per device, after sign-up.
  useStartingLevelOffer();

  // Pull to refresh: each section reloads its own data and shows its own
  // skeleton, so the spinner only marks the pull.
  const [refreshSignal, setRefreshSignal] = useState(0);
  // I1: the invite pop-up waits while the opponent pop-up checks for an offer
  // or shows one, and opens once that has closed (iOS: one Modal at a time).
  const [offerBusy, setOfferBusy] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = () => {
    setRefreshing(true);
    setRefreshSignal((n) => n + 1);
    setRefreshing(false);
  };

  return (
    <View testID="home-screen" style={styles.screen}>
      <ScrollView
        testID="home-scroll"
        style={styles.body}
        contentContainerStyle={styles.bodyContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.muted} />}
      >
        <HomeSections refreshSignal={refreshSignal} />
      </ScrollView>
      {/* S20C: an open opponent offer's card, once per offer, over Home. */}
      <OpponentOfferPopup onBusyChange={setOfferBusy} />
      {/* I1: every invite waiting for him (a kept link, games, teams) in one pop-up,
          after the opponent offer if both are due. */}
      <InvitePopup held={offerBusy} />
    </View>
  );
}

/** Home's sections, in the agreed order. Memoised: see the top of this file. */
const HomeSections = memo(function HomeSections({ refreshSignal }: { refreshSignal: number }) {
  return (
    <>
      <HomeGreeting />
      <QuickActions />
      <OwedBanner refreshSignal={refreshSignal} />
      <NoOpponentChoices />
      <LogScoreSection refreshSignal={refreshSignal} />
      {/* N3: "How was the game at <venue>?" for a while after a game (app_rules.game_feedback_hours). */}
      <GameFeedbackSection refreshSignal={refreshSignal} />
      <UpcomingMatches refreshSignal={refreshSignal} />
      <RecentResults refreshSignal={refreshSignal} />
      <GamesNeedingPlayers refreshSignal={refreshSignal} />
      {/* G4a: the banner ad (none on Premium Plus). */}
      <AdBanner testID="home-ad" />
      <FeaturedEvent refreshSignal={refreshSignal} />
      <HomeBanner />
      <FuttyGamesSection refreshSignal={refreshSignal} />
    </>
  );
});

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  body: { flex: 1 },
  bodyContent: {
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
    paddingBottom: space.xxl,
    gap: space.xl,
  },
}));
