import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Linking, ScrollView, Share, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FollowFutty } from '@/components/follow-futty';
import { MenuRow, MenuSection } from '@/components/menu-row';
import { useAuth } from '@/lib/auth';
import { useTranslation } from '@/lib/i18n';
import { resetInviteLinks } from '@/lib/invite-links';
import { fetchMyPlayerCard } from '@/lib/player-card';
import { rateFuttyUrl } from '@/lib/match/store-review';
import { useIsAppAdmin } from '@/lib/match/use-tournament';
import { MODERATION_HREF } from '@/lib/posts/links';
import { isPremiumPlayer } from '@/lib/premium';
import { useUnreadMessages } from '@/lib/use-messages';
import { useProfile } from '@/lib/use-profile';
import { isVenueStaff } from '@/lib/venue-staff';
import { space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';

/**
 * Account, opened from the menu button in every tab's header (S2, spec 15
 * section 0.5): My bookings, Payments, Saved searches, Premium, Settings,
 * Help, and Venue dashboard for venue staff only. Messages (S13) shows the
 * unread count. Tournaments (S10A) and Moderation (S7b's founders' queue),
 * admin screens, for Futty admins only;
 * the server checks every admin call.
 * "More" holds what has no other place yet (spec 15 section 0.9): Play
 * (Teams, Matches, Leagues) until S6–S9, Leaderboards until S15, and Your
 * activity until S8. Terms, Privacy policy and How Futty works are in Help.
 * Every row is one tap from here.
 * R5c part 2 (image 23, look only): the main items have night circles, Go
 * Premium a light green one, More grey ones; Log out stays alone at the end.
 * R5c (spec 05 section 17): "Rate Futty" ends More and opens the store's
 * rating page (hidden until app.json has the store links), then Follow Futty
 * (Instagram and Facebook) at the bottom, above Log out.
 */
export default function AccountMenuScreen() {
  const styles = useStyles();
  const { t } = useTranslation();
  const { signOut } = useAuth();
  const profile = useProfile();
  const premium = isPremiumPlayer(profile) === true;
  const unread = useUnreadMessages();
  const { admin } = useIsAppAdmin();
  const storeUrl = rateFuttyUrl();
  // Share follows the player card (S8): no Share for a minor or a player
  // without a username (my_player_card's show_qr). Hidden until it's known.
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    let live = true;
    fetchMyPlayerCard().then((card) => {
      if (live) setCanShare(card.status === 'ready' && card.card.show_qr);
    });
    return () => {
      live = false;
    };
  }, []);

  async function shareProfile() {
    const name = profile.status === 'ready' ? profile.profile.username ?? profile.profile.full_name : null;
    await Share.share({
      message: name ? t('account.share.withName', { name }) : t('account.share.plain'),
    });
  }

  // S20A (c): every futty.app/i link he shared stops working; the next share makes a new one.
  function confirmResetInviteLink() {
    Alert.alert(t('account.resetLink.confirm'), undefined, [
      { text: t('account.resetLink.cancel'), style: 'cancel' },
      {
        text: t('account.resetLink.reset'),
        style: 'destructive',
        onPress: async () => {
          const result = await resetInviteLinks().catch(() => ({ error: 'network' }));
          Alert.alert('error' in result ? t('account.resetLink.failed') : t('account.resetLink.done'));
        },
      },
    ]);
  }

  return (
    <SafeAreaView style={styles.flex} edges={['bottom']}>
      <ScrollView testID="account-menu" contentContainerStyle={styles.content}>
        <MenuSection>
          <MenuRow
            testID="account-my-bookings"
            tone="night"
            icon="sportscourt.fill"
            label={t('account.menu.myBookings')}
            onPress={() => router.push('/my-bookings')}
          />
          <MenuRow
            testID="account-payments"
            tone="night"
            icon="creditcard.fill"
            label={t('account.menu.payments')}
            onPress={() => router.push('/account/payments')}
          />
          <MenuRow
            testID="account-messages"
            tone="night"
            icon="bubble.left.fill"
            label={t('account.menu.messages')}
            badge={unread}
            onPress={() => router.push('/messages')}
          />
          <MenuRow
            testID="account-saved-searches"
            tone="night"
            icon="magnifyingglass"
            label={t('account.menu.savedSearches')}
            onPress={() => router.push('/account/saved-searches')}
          />
          <MenuRow
            testID="account-premium"
            tone="positive"
            icon="crown.fill"
            label={premium ? t('account.menu.managePremium') : t('premiumToPlay.goPremium')}
            onPress={() => router.push('/account/premium')}
          />
          <MenuRow
            testID="account-settings"
            tone="night"
            icon="gearshape.fill"
            label={t('settings.title')}
            onPress={() => router.push('/account/settings')}
          />
          <MenuRow
            testID="account-help"
            tone="night"
            icon="questionmark.circle.fill"
            label={t('help.title')}
            onPress={() => router.push('/account/help')}
          />
          {isVenueStaff(profile) ? (
            <MenuRow
              testID="account-venue-dashboard"
              tone="night"
              icon="building.columns.fill"
              label={t('account.menu.venueDashboard')}
              onPress={() => router.push('/venue-dashboard')}
            />
          ) : null}
          {admin ? (
            <MenuRow
              testID="account-tournaments-admin"
              tone="night"
              icon="trophy.fill"
              label={t('account.menu.tournaments')}
              onPress={() => router.push('/admin/tournaments')}
            />
          ) : null}
          {admin ? (
            <MenuRow
              testID="account-moderation-admin"
              tone="night"
              icon="shield.fill"
              label={t('account.menu.moderation')}
              onPress={() => router.push(MODERATION_HREF)}
            />
          ) : null}
        </MenuSection>

        <MenuSection title={t('account.menu.more')}>
          {/* tab-play: this row now does the old Play tab's job (.maestro). */}
          <MenuRow
            testID="tab-play"
            tone="night"
            icon="sportscourt.fill"
            label={t('nav.tabs.play')}
            onPress={() => router.push('/play')}
          />
          {/* G1: Futty Games, also Home's last section. Play and Futty Games use
              the night circles of the rows above (re-check 12 December, bug 33). */}
          <MenuRow
            testID="account-futty-games"
            tone="night"
            icon="soccerball"
            label={t('games.title')}
            onPress={() => router.push('/games')}
          />
          {/* S6: the posts list (publish your games, older opposition posts). */}
          <MenuRow
            testID="account-posts"
            icon="person.2.fill"
            label={t('account.menu.posts')}
            onPress={() => router.push('/squad-posts')}
          />
          <MenuRow
            testID="account-leaderboards"
            icon="trophy.fill"
            label={t('account.menu.leaderboards')}
            onPress={() => router.push('/match/leaderboards')}
          />
          {/* S8: the streak left the Profile tab (image 19). Teammates moved back to Profile (Panos, 26 November). */}
          <MenuRow
            testID="account-streak"
            icon="calendar"
            label={t('account.menu.streak')}
            onPress={() => router.push('/account/activity/streak')}
          />
          <MenuRow
            testID="account-activity"
            icon="flag.checkered"
            label={t('account.menu.activity')}
            onPress={() => router.push('/account/activity')}
          />
          <MenuRow
            testID="account-edit-profile"
            icon="pencil"
            label={t('nav.titles.editProfile')}
            onPress={() => router.push('/edit-profile')}
          />
          {canShare ? (
            <MenuRow
              testID="account-share-profile"
              icon="square.and.arrow.up"
              label={t('account.menu.shareProfile')}
              onPress={shareProfile}
            />
          ) : null}
          <MenuRow
            testID="account-reset-invite-link"
            icon="key.fill"
            label={t('account.menu.resetInviteLink')}
            onPress={confirmResetInviteLink}
          />
          {storeUrl ? (
            <MenuRow
              testID="account-rate-futty"
              icon="star.fill"
              label={t('account.menu.rateFutty')}
              onPress={() => Linking.openURL(storeUrl).catch(() => {})}
            />
          ) : null}
        </MenuSection>

        <FollowFutty />

        <View style={styles.logoutSection}>
          <MenuSection>
            <MenuRow
              testID="account-log-out"
              icon="rectangle.portrait.and.arrow.right"
              label={t('account.menu.logOut')}
              destructive
              onPress={signOut}
            />
          </MenuSection>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  flex: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  content: {
    gap: space.xl,
    padding: space.lg,
    paddingBottom: space.xxl,
  },
  logoutSection: {
    marginTop: space.lg,
  },
}));
