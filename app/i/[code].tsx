// S20A (c): futty.app/i/<code> (an invite link; PR 252 opens it in the app).
// I1 (decisions 1, 2, 6 and 7): signed in, the link is no longer redeemed on
// its own: the screen shows the same card as Home's invite pop-up
// (preview_invite_link), and Accept or Decline answers it. A plain link:
// "Add [first name]?", friends at once. A game link: "Join [first name]'s
// game?", which joins the game and opens its payment. E1 decision 7: an EFEK
// team link: "Join [team]?" with no friend step, which opens the team.
// Signed out, or without a date of birth yet (needs_dob), the code is kept as
// before, for Home's pop-up once he's in. Leaving without answering keeps it
// too. A refusal says its line and names nobody.
//
// Not listed in app/_layout.tsx: like p/[username].tsx, the route works on
// its own and handles a signed-out player itself.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { ProfileSheetHost, useOpenPlayer } from '@/components/friends/profile-sheet';
import { InviteCard, type AcceptMethod, type CardInvite } from '@/components/home/invite-popup';
import { Button, Card, SkeletonText, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { useAuth } from '@/lib/auth';
import { FRIENDS_HREF } from '@/lib/friends';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import {
  acceptInviteLink,
  clearPendingInviteCode,
  CODE_PATTERN,
  describeLinkError,
  describeRedeem,
  previewInviteLink,
  savePendingInviteCode,
} from '@/lib/invite-links';
import { efekTeamHref } from '@/lib/match/efek-api';
import { makeStyles } from '@/lib/theme';

type State =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'refused'; refusal: string }
  | { status: 'card'; invite: CardInvite };

function done() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

export default function InviteLinkScreen() {
  return (
    <ProfileSheetHost>
      <InviteLinkScreenContent />
    </ProfileSheetHost>
  );
}

/** S22: the screen inside its profile sheet host. */
function InviteLinkScreenContent() {
  const openPlayer = useOpenPlayer();
  const styles = useStyles();
  const { t } = useTranslation();
  const { code = '' } = useLocalSearchParams<{ code?: string }>();
  const { user } = useAuth();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const [busy, setBusy] = useState<'accept' | 'card' | 'cash' | 'decline' | null>(null);
  const [answerError, setAnswerError] = useState<string | null>(null);
  const lastAnswer = useRef<{ choice: 'accept' | 'decline'; method?: AcceptMethod } | null>(null);
  const working = useRef(false);

  useEffect(() => {
    if (!user) {
      // Kept for Home's pop-up once he's signed in.
      void (CODE_PATTERN.test(code) ? savePendingInviteCode(code) : Promise.resolve()).then(() =>
        router.replace('/sign-in'),
      );
      return;
    }
    let live = true;
    setState({ status: 'loading' });
    previewInviteLink(code).then(
      (p) => {
        if (!live) return;
        if ('error' in p) {
          setState({ status: 'error' });
          return;
        }
        if ('refusal' in p) {
          if (p.refusal === 'needs_dob') {
            // No date of birth yet: kept for Home, once it's saved. No error line.
            void savePendingInviteCode(code).then(() => router.replace('/date-of-birth'));
            return;
          }
          setState({ status: 'refused', refusal: p.refusal });
          return;
        }
        // Kept until it's answered: leaving now leaves it for Home's pop-up.
        void savePendingInviteCode(code);
        setState({
          status: 'card',
          invite:
            p.kind === 'game'
              ? { kind: 'game', person: p.owner, game: p.game }
              : p.kind === 'team'
                ? { kind: 'team', person: p.owner, team: p.team }
                : { kind: 'friend', person: p.owner },
        });
      },
      () => live && setState({ status: 'error' }),
    );
    return () => {
      live = false;
    };
  }, [user, code, attempt]);

  const answer = useCallback(
    async (choice: 'accept' | 'decline', method?: AcceptMethod) => {
      if (working.current || state.status !== 'card') return;
      working.current = true;
      lastAnswer.current = { choice, method };
      setBusy(method ?? choice);
      setAnswerError(null);
      if (choice === 'decline') {
        // Decision 1: nothing sent, nobody told; the link is dropped.
        await clearPendingInviteCode();
        working.current = false;
        setBusy(null);
        done();
        return;
      }
      const r = await acceptInviteLink(code, method);
      working.current = false;
      setBusy(null);
      if ('error' in r) {
        setAnswerError(describeLinkError(r.error));
        return;
      }
      await clearPendingInviteCode();
      haptic.success();
      if (r.kind === 'game') router.replace({ pathname: '/booking-payment', params: { bookingId: r.bookingId } });
      // E1: an EFEK team link opens the team he joined.
      else if (r.kind === 'team') router.replace(efekTeamHref(r.teamId));
      else done();
    },
    [code, state.status],
  );

  const retryAnswer = useCallback(() => {
    const last = lastAnswer.current;
    if (last) void answer(last.choice, last.method);
  }, [answer]);

  return (
    <View style={styles.screen} testID="invite-link-screen">
      <Stack.Screen options={{ headerShown: false }} />
      <Card style={styles.card}>
        {!user || state.status === 'loading' ? (
          <View testID="invite-link-loading">
            <SkeletonText lines={2} />
          </View>
        ) : null}

        {user && state.status === 'error' ? (
          <>
            <Text accessibilityLiveRegion="polite">{describeRedeem('error')}</Text>
            <Button testID="invite-link-retry" label={t('profile.tryAgain')} onPress={retry} />
          </>
        ) : null}

        {user && state.status === 'refused' ? (
          <>
            {/* A refusal names nobody. */}
            <Text accessibilityLiveRegion="polite">{describeRedeem(state.refusal)}</Text>
            {state.refusal === 'already_friends' ? (
              <Button testID="invite-link-open-friends" label={t('friends.openFriends')} onPress={() => router.replace(FRIENDS_HREF)} />
            ) : (
              <Button testID="invite-link-done" label={t('efek.done')} onPress={done} />
            )}
          </>
        ) : null}

        {user && state.status === 'card' ? (
          <InviteCard
            invite={state.invite}
            busy={busy}
            error={answerError}
            onAnswer={(choice, method) => void answer(choice, method)}
            onRetry={retryAnswer}
            onGoPremium={() => router.push({ pathname: '/premium-plan', params: { plan: 'personal' } })}
            testID="invite-link"
            owner={
              // Only when the server names them: a hidden minor has no username.
              state.invite.person.id && state.invite.person.username ? (
                <Button
                  testID="invite-link-owner"
                  variant="plain"
                  label={`@${state.invite.person.username}`}
                  onPress={() => openPlayer(state.invite.person.id!)}
                />
              ) : null
            }
          />
        ) : null}
      </Card>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas, justifyContent: 'center', padding: space.lg },
  card: { gap: space.md, alignItems: 'stretch' },
}));
