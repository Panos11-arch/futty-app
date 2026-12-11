// Joining a public La Rouleta (moved from Dimitris to Anghelo, 10 December),
// opened from a La Rouleta card in "Join an event". Wires LaRouletaJoinView
// to the server: la_rouleta_detail and la_rouleta_quote (lib/la-rouleta-join),
// the caller's teams (useMyTeams, to pick the button), then on the action
// join_la_rouleta_team or join_la_rouleta_player (once: a retry reuses the
// share) and the card saved the way P4a's booking screen does it (a
// SetupIntent; nothing is charged now; spec 13 "Cards are saved, not held,
// when players join"). Then on to the booking. Panos, 11 December: a team's
// open post lets a Premium player who isn't a member join it here (from the
// post, or the team's card), and the booker invites teams here.
import { usePaymentSheet } from '@stripe/stripe-react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useRef } from 'react';

import { LaRouletaJoinView, type JoinChoice, type JoinRefusal } from '@/components/booking/la-rouleta-join-view';
import { useAuth } from '@/lib/auth';
import { payShare } from '@/lib/booking-checkout';
import { afterPayment, bookingDetailHref } from '@/lib/booking-navigation';
import { searchTeams } from '@/lib/booking-opposition';
import { useLoad } from '@/lib/booking-search';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import { inviteLaRouletaTeams } from '@/lib/la-rouleta';
import {
  fetchJoinPage,
  joinLaRouletaPlayer,
  joinLaRouletaTeam,
  joinRole,
  type Joined,
} from '@/lib/la-rouleta-join';
import { isAlreadyPaid } from '@/lib/payment-in-flight';
import { useMyTeams } from '@/lib/use-my-teams';
import { useRules } from '@/lib/use-rules';

type Params = { bookingId: string };

const card = { method: 'card' as const, acceptNonRefundable: false, useCredit: false };

export default function LaRouletaJoinScreen() {
  const { t } = useTranslation();
  const { bookingId = '' } = useLocalSearchParams<Params>();
  const { user } = useAuth();
  const load = useCallback(() => fetchJoinPage(bookingId), [bookingId]);
  const { state, reload } = useLoad(bookingId || null, load);
  const myTeams = useMyTeams();
  // LR-FIX: loads the rules the hold line reads (rouleta_hold_lead_days).
  useRules();
  const { initPaymentSheet, presentPaymentSheet } = usePaymentSheet();
  // Joined once: a retry (the sheet closed, a card declined) saves the card
  // for the same share.
  const joined = useRef<Joined | null>(null);

  const role = useMemo(() => {
    if (state.status !== 'ready') return null;
    if (myTeams.status !== 'ready') return null;
    return joinRole(state.data.detail, user?.id ?? null, myTeams.teams);
  }, [state, myTeams, user]);

  // LR-FIX: a failed teams read is an error with Try again (which reads the
  // teams again), never the "no team" line. A failed page read wins.
  const teamsFailed = state.status === 'ready' && myTeams.status === 'error';
  const viewState = !bookingId
    ? { status: 'error' as const, message: t('ui.errors.tryAgain') }
    : teamsFailed
      ? { status: 'error' as const, message: t('leagues.join.loadTeams') }
      : state;

  async function onJoin(choice: JoinChoice): Promise<JoinRefusal> {
    if (!joined.current) {
      const result =
        choice.kind === 'team'
          ? await joinLaRouletaTeam(bookingId, choice.teamId)
          : await joinLaRouletaPlayer(bookingId, choice.teamId, choice.kind === 'post' ? choice.postId : undefined);
      if ('error' in result) {
        haptic.error();
        return { message: result.error, code: result.code };
      }
      joined.current = result.joined;
    }
    const mine = joined.current;
    const outcome = await payShare(mine.share_id, card, {
      init: (p) => initPaymentSheet(p),
      present: () => presentPaymentSheet(),
    });
    // Stripe already has it (its webhook hasn't landed): on to the booking,
    // which shows the payment being confirmed (lib/payment-in-flight).
    if (isAlreadyPaid(outcome)) {
      afterPayment(mine.booking_id, router);
      return null;
    }
    if (outcome.status === 'error') {
      haptic.error();
      return { message: outcome.message, code: outcome.code };
    }
    if (outcome.status === 'cancelled') return null;
    haptic.success();
    // payShare remembered the share as in flight: the booking shows
    // "Confirming your payment…" until Stripe's webhook lands, not Pay.
    afterPayment(mine.booking_id, router);
    return null;
  }

  return (
    <>
      <Stack.Screen options={{ title: t('laRouleta.title') }} />
      <LaRouletaJoinView
        state={viewState}
        role={role}
        userId={user?.id ?? null}
        onRetry={() => {
          if (!teamsFailed) void reload();
          void myTeams.reload();
        }}
        onJoin={onJoin}
        onGoPremium={() => router.push({ pathname: '/premium-plan', params: { plan: 'personal' } })}
        onViewBooking={() => router.push(bookingDetailHref(bookingId))}
        onOpenTeam={(teamId) => router.push({ pathname: '/team-profile', params: { teamId } })}
        searchTeams={searchTeams}
        onInviteTeams={(teamIds) => inviteLaRouletaTeams(bookingId, teamIds)}
      />
    </>
  );
}
