// The screen after paying (B3, Booking v2): invite friends, on a half pitch
// invite the opposition, publish the game. Wires AfterPayView to the server;
// "Go to booking" opens the booking's detail. S20: after Book together or
// Team vs team (a friend chat), the friend or the friend's team is
// preselected, if the server still allows it.
//
// R5a (Panos, 3 December): right after paying, the booking may still be
// waiting for Stripe's webhook, and the opposition only opens once it is
// confirmed. So the screen waits for the confirmation (every booking, not
// only with a team preselected) and loads it again, and loads it again each
// time the screen comes back into focus.
import { router, Stack, useFocusEffect, useLocalSearchParams, useNavigation } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { AfterPayView } from '@/components/booking/after-pay-view';
import { fetchBookingDetail, shareText } from '@/lib/booking-detail';
import { shareBookingWithLink } from '@/lib/invite-links';
import { describeBookingErrorMessage } from '@/lib/booking-errors';
import { bookingDetailHref } from '@/lib/booking-navigation';
import {
  fetchPlayAsTeams,
  inviteOpposition,
  publishBooking,
  searchTeams,
  unpublishPost,
  type BookingV2Info,
} from '@/lib/booking-opposition';
import {
  fetchBookingPreselect,
  takeBookingPreselect,
  type BookingPreselect,
} from '@/lib/booking-preselect';
import { useLoad } from '@/lib/booking-search';
import { addBookingPlayer, inviteFriendToBooking } from '@/lib/booking-shares';
import { startMatchPublishKind, takeStartMatch, waitUntilConfirmed, type PublishKind } from '@/lib/start-match';
import { useInviteMany } from '@/lib/use-invite-many';
import { t } from '@/lib/i18n';
import { useRules } from '@/lib/use-rules';
import { fetchVenueExtras } from '@/lib/venue-extras';

// S6: how long "Publish game" waits for the payment webhook to confirm a
// booking started from Find a match (the server refuses it before then).
const CONFIRM_TRIES = 10;
const CONFIRM_DELAY_MS = 2000;

export default function BookingAfterPayScreen() {
  useRules();
  const { bookingId = '', from } = useLocalSearchParams<{ bookingId: string; from?: string }>();
  const load = useCallback(() => fetchBookingDetail(bookingId), [bookingId]);
  const inviteMany = useInviteMany(bookingId);
  // Loaded again in place (no skeleton over the whole screen), so what's
  // typed stays and nothing jumps.
  const { state, reload } = useLoad(bookingId || null, load, { keepOnReload: true });
  const detail = state.status === 'ready' ? state.data : null;
  // S5A: the venue's food, drink and amenities ("At the venue").
  const venueId = detail?.venue.id ?? null;
  const loadExtras = useCallback(() => fetchVenueExtras(venueId!), [venueId]);
  const extras = useLoad(venueId ? `extras:${venueId}` : null, loadExtras);
  // S20A, Play as: the teams side A's captain can play as, while the
  // opposition is open (none if they can't be loaded).
  const v2 = detail?.v2 ?? null;
  const askPlayAs = v2?.kind === 'half' && v2.captain_of === 'a' && v2.opposition?.open === true;
  const loadPlayAs = useCallback(() => fetchPlayAsTeams(bookingId), [bookingId]);
  const playAs = useLoad(askPlayAs ? `play-as:${bookingId}` : null, loadPlayAs);

  // S6: paid for a game started from Find a match ("Start a match"): the
  // right Publish switch starts on. Taken once, right after paying; worked
  // out once, from the booking as it first loads.
  const [startedMatch] = useState(() => from === 'pay' && takeStartMatch());
  const preselect = useRef<PublishKind | null | undefined>(undefined);
  if (detail && preselect.current === undefined) {
    preselect.current = startedMatch ? startMatchPublishKind(detail) : null;
  }

  // The open posts, kept up to date without reloading the screen, so a
  // switch turned off unpublishes the post it made.
  const posts = useRef<BookingV2Info['posts'] | null>(null);
  useEffect(() => {
    posts.current = detail?.v2?.posts ?? null;
  }, [detail]);
  const refreshPosts = async () => {
    try {
      posts.current = (await fetchBookingDetail(bookingId)).v2?.posts ?? null;
    } catch {
      // Kept as it was; the next switch tries again.
    }
  };

  // S20: Book together / Team vs team, taken once right after paying. The
  // server says which of the friend and team may still be preselected; the
  // opposition invite opens once the payment webhook confirms the booking.
  const [carried] = useState(() => (from === 'pay' ? takeBookingPreselect() : null));
  const [picked, setPicked] = useState<BookingPreselect>({ friend: null, team: null });
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  useEffect(() => {
    if (!carried || !bookingId) return;
    let live = true;
    void (async () => {
      const allowed = await fetchBookingPreselect(carried);
      if (live) setPicked(allowed);
    })();
    return () => {
      live = false;
    };
  }, [carried, bookingId]);

  // R5a: opened from paying and not confirmed yet: wait for the payment
  // webhook's confirmation (as Publish game does), then load it again, so
  // the opposition invite opens. Once per screen.
  const [waiting, setWaiting] = useState(false);
  const waited = useRef(false);
  const statusRef = useRef<string | null>(null);
  statusRef.current = detail?.booking.status ?? null;
  const loaded = detail !== null;
  useEffect(() => {
    if (from !== 'pay' || !bookingId || !loaded || waited.current) return;
    waited.current = true;
    if (statusRef.current === 'confirmed' || statusRef.current === 'cancelled') return;
    let live = true;
    setWaiting(true);
    void (async () => {
      const confirmed = await waitUntilConfirmed(
        async () => (await fetchBookingDetail(bookingId)).booking.status === 'confirmed',
        { tries: CONFIRM_TRIES, delayMs: CONFIRM_DELAY_MS },
      );
      if (!live) return;
      if (confirmed) await reloadRef.current();
      if (live) setWaiting(false);
    })();
    return () => {
      live = false;
    };
  }, [from, bookingId, loaded]);

  // R5a: back on this screen (from Find opponent, a chat, the share menu):
  // the booking as it is now. Not on the first focus: it has just loaded.
  const focusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!focusedOnce.current) {
        focusedOnce.current = true;
        return;
      }
      void reloadRef.current();
    }, []),
  );

  // QA 24 November, S4: back (the header button, a swipe or Android's back)
  // goes to the booking, never back to the checkout of a paid booking.
  const navigation = useNavigation();
  // Only right after paying: opened from a booking, back goes back to it.
  const afterPaying = from === 'pay';
  useEffect(() => {
    if (!bookingId || !afterPaying) return;
    return navigation.addListener('beforeRemove', (e) => {
      if (e.data.action.type !== 'GO_BACK' && e.data.action.type !== 'POP') return;
      e.preventDefault();
      router.replace(bookingDetailHref(bookingId));
    });
  }, [navigation, bookingId, afterPaying]);

  async function publish(kind: 'players' | 'opposition', on: boolean): Promise<string | null> {
    let error: string | null;
    if (on) {
      if (kind === 'players' && preselect.current === 'players') {
        await waitUntilConfirmed(
          async () => (await fetchBookingDetail(bookingId)).booking.status === 'confirmed',
          { tries: CONFIRM_TRIES, delayMs: CONFIRM_DELAY_MS },
        );
      }
      error = await publishBooking(bookingId, kind);
    }
    else {
      const postId = posts.current?.[kind] ?? null;
      error = postId ? await unpublishPost(postId) : null;
    }
    await refreshPosts();
    return error;
  }

  return (
    <>
      <Stack.Screen options={afterPaying
            ? { title: t('booking.screens.booked'), headerBackTitle: t('booking.screens.title') }
            : { title: t('booking.screens.booked') }} />
      <AfterPayView
        state={bookingId ? state : { status: 'error', message: t('booking.screens.notFound') }}
        onRetry={reload}
        onInviteFriend={async (username) => {
          const { error } = await addBookingPlayer(bookingId, username);
          return error ? describeBookingErrorMessage(error.message) : null;
        }}
        preselectFriend={picked.friend}
        onInviteFriendById={async (profileId) => {
          const { error } = await inviteFriendToBooking(bookingId, profileId);
          return error ? describeBookingErrorMessage(error.message) : null;
        }}
        preselectTeam={picked.team}
        inviteMany={inviteMany}
        onShare={() => {
          // S20A (c): the same text plus the sharer's game link.
          if (detail) void shareBookingWithLink(bookingId, shareText(detail));
        }}
        // R1: search_teams lists my teams, then followed teams, first.
        onSearchTeams={(query) => searchTeams(query)}
        onInviteOpposition={async (choice) => {
          const result = await inviteOpposition(bookingId, choice);
          if ('error' in result) return result.error;
          void playAs.reload();
          return null;
        }}
        onPublishOpposition={(on) => publish('opposition', on)}
        onPublishGame={(on) => publish('players', on)}
        preselect={preselect.current ?? null}
        onDone={() => router.replace(bookingDetailHref(bookingId))}
        atVenue={extras.state.status === 'ready' ? extras.state.data : null}
        playAsTeams={playAs.state.status === 'ready' ? playAs.state.data : []}
        // R5a fix 1: as on the booking page.
        onFindOpponent={() => router.push({ pathname: '/find-opponent', params: { bookingId } })}
        awaitingConfirmation={waiting}
      />
    </>
  );
}
