// I1: one pop-up for every invite (Futty Redesign 2, image 21, bottom row;
// decisions 1-10, Panos 5 and 6 December). On Home, in ONE shared Sheet: the
// link the player opened (kept on the phone), then his pending game invites by
// kickoff, then his team invites oldest first, one at a time ("Invite 2 of 3").
// Accept and Decline answer exactly as Notifications does (lib/invites.ts);
// a link is answered with accept_invite_link, and declining one tells nobody.
//
// When (decision 6): Home only mounts once the sign-up steps are done (the
// date of birth saved), and the sheet only shows while Home is in front, so
// never over the starting-level questions. It loads when Home opens, each time
// the app comes back to the front, and when a link was kept while he was away.
// Close (decision 7) hides it until the app next comes to the front (my call:
// decisions 6 and 7 read together); a kept link stays kept until answered.
//
// The sheet's title is the heading (decision 5's words); the shared Sheet puts
// its title beside Close, so the "Invite 1 of 3" counter sits just under it
// (my call: components/ui is shared and isn't changed here).
//
// InviteCard is also app/i/[code].tsx's card.
import { router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, View } from 'react-native';

import { useTextScale } from '@/components/games/use-text-scale';
import { Avatar, Button, Sheet, Text } from '@/components/ui';
import { radius, space } from '@/constants/futty-theme';
import { dateKeyToDate, dayLabel } from '@/lib/days';
import { haptic } from '@/lib/haptics';
import {
  acceptInviteLink,
  clearPendingInviteCode,
  describeLinkError,
  describeRedeem,
  peekPendingInviteCode,
  previewInviteLink,
} from '@/lib/invite-links';
import { t, useTranslation } from '@/lib/i18n';
import { answerInvite, myWaitingInvites, type InviteGame, type InvitePerson, type InviteTeam } from '@/lib/invites';
import { efekTeamHref } from '@/lib/match/efek-api';
import { formatEuros } from '@/lib/money/format';
import { makeStyles } from '@/lib/theme';

/** What a card shows: a friend's link, a game (a link or an invite) or a team. */
export type CardInvite =
  | { kind: 'friend'; person: InvitePerson }
  | { kind: 'game'; person: InvitePerson; game: InviteGame }
  | { kind: 'team'; person: InvitePerson; team: InviteTeam };

export type AcceptMethod = 'card' | 'cash' | undefined;

/** The heading: decision 5's words. A sender nobody may see (blocked, a
 *  minor seen by an adult) isn't named: "Join the game?" (Redesign 2 README). */
export function inviteHeading(invite: CardInvite): string {
  const first = invite.person.firstName;
  if (invite.kind === 'team') return t('home.invite.joinTeam', { team: invite.team.name });
  if (invite.kind === 'game') return first ? t('home.invite.joinGame', { name: first }) : t('home.invite.joinTheGame');
  return t('home.invite.addFriend', { name: first ?? t('home.invite.player') });
}

/** The line under it (Panos, 6 December: "their"), or null. */
export function inviteLine(invite: CardInvite): string | null {
  const first = invite.person.firstName;
  if (invite.kind === 'game') return invite.game.shareCents > 0 ? t('home.invite.share', { amount: formatEuros(invite.game.shareCents) }) : null;
  // E1 decision 7: an EFEK team says the one-team rule, even when the
  // captain can't be named.
  if (invite.kind === 'team' && invite.team.tournamentName) {
    return first ? t('efek.popupLine', { name: first }) : t('efek.onlyOneTeam');
  }
  if (!first) return null;
  if (invite.kind === 'team') return t('home.invite.teamLine', { name: first });
  return t('home.invite.friendLine', { name: first });
}

/** One invite's card: who, the game's pills, Accept (or Pay by card / Pay in
 *  cash) and Decline, and an error with Try again. testID: the pop-up's
 *  "invite-popup" or the link screen's "invite-link", the prefix of each part's. */
export function InviteCard({
  invite,
  counter,
  busy,
  error,
  onAnswer,
  onRetry,
  onGoPremium,
  owner,
  inSheet = false,
  testID,
}: {
  invite: CardInvite;
  /** "Invite 1 of 3", only when more than one is waiting. */
  counter?: string | null;
  busy: 'accept' | 'card' | 'cash' | 'decline' | null;
  error: string | null;
  onAnswer: (choice: 'accept' | 'decline', method?: AcceptMethod) => void;
  onRetry: () => void;
  /** Premium to play: a team in a league needs Premium to join; opens the plans. */
  onGoPremium?: () => void;
  /** The link screen: the owner's @username, which opens his profile. */
  owner?: React.ReactNode;
  /** In the shared Sheet, whose title is already the heading. */
  inSheet?: boolean;
  testID: string;
}) {
  const styles = useStyles();
  useTranslation();
  const { large } = useTextScale();
  const line = inviteLine(invite);
  const cash = invite.kind === 'game' && invite.game.cashOk;
  const name = invite.kind === 'team' ? invite.team.name : (invite.person.firstName ?? t('home.invite.player'));

  return (
    <View style={styles.card} testID={`${testID}-card`}>
      {counter ? (
        <Text variant="caption" tone="inkMuted" testID={`${testID}-counter`} style={styles.center}>
          {counter}
        </Text>
      ) : null}
      <View style={styles.center}>
        <Avatar name={name} size={64} />
      </View>
      {inSheet ? null : (
        <Text variant="title" accessibilityRole="header" style={styles.centerText} testID={`${testID}-heading`}>
          {inviteHeading(invite)}
        </Text>
      )}
      {owner}
      {invite.kind === 'game' ? <GamePills game={invite.game} testID={testID} /> : null}
      {line ? (
        <Text variant="body" tone="inkMuted" style={styles.centerText} testID={`${testID}-line`}>
          {line}
        </Text>
      ) : null}
      <View style={[styles.buttons, large && styles.buttonsStacked]}>
        {/* Decline on the left, the way in on the right (image 21). */}
        <View style={large ? undefined : styles.grow}>
          <Button
            testID={`${testID}-decline`}
            label={t('home.invite.decline')}
            variant="secondary"
            loading={busy === 'decline'}
            disabled={!!busy}
            onPress={() => onAnswer('decline')}
            fullWidth
          />
        </View>
        {cash ? (
          <>
            <View style={large ? undefined : styles.grow}>
              <Button
                testID={`${testID}-card-pay`}
                label={t('home.invite.payCard')}
                loading={busy === 'card'}
                disabled={!!busy}
                onPress={() => onAnswer('accept', 'card')}
                fullWidth
              />
            </View>
            <View style={large ? undefined : styles.grow}>
              <Button
                testID={`${testID}-cash`}
                label={t('home.invite.payCash')}
                variant="secondary"
                loading={busy === 'cash'}
                disabled={!!busy}
                onPress={() => onAnswer('accept', 'cash')}
                fullWidth
              />
            </View>
          </>
        ) : (
          <View style={large ? undefined : styles.grow}>
            <Button
              testID={`${testID}-accept`}
              label={t('home.invite.accept')}
              loading={busy === 'accept'}
              disabled={!!busy}
              onPress={() => onAnswer('accept')}
              fullWidth
            />
          </View>
        )}
      </View>
      {error ? (
        <View style={styles.error}>
          <Text variant="callout" tone="danger" accessibilityLiveRegion="polite" style={styles.centerText}>
            {error}
          </Text>
          {/* Premium to play: premium_required_to_join_team's line (lib/invites.ts). */}
          {onGoPremium && error === t('premiumToPlay.inviteNeedsPremium') ? (
            <Button
              testID={`${testID}-go-premium`}
              label={t('premiumToPlay.goPremium')}
              size="sm"
              variant="secondary"
              onPress={onGoPremium}
            />
          ) : (
            <Button testID={`${testID}-retry`} label={t('home.tryAgain')} size="sm" variant="secondary" onPress={onRetry} />
          )}
        </View>
      ) : null}
    </View>
  );
}

/** Day, time, venue and format: one fact per small grey pill. They wrap
 *  between words, never cut. */
function GamePills({ game, testID }: { game: InviteGame; testID: string }) {
  const styles = useStyles();
  const facts = [dayLabel(dateKeyToDate(game.day)), game.startTime, game.venueName, game.format].filter(
    (f): f is string => !!f,
  );
  return (
    <View style={styles.pills} testID={`${testID}-pills`}>
      {facts.map((fact) => (
        <View key={fact} style={styles.pill} accessible accessibilityLabel={fact}>
          <Text variant="callout" tabular>
            {fact}
          </Text>
        </View>
      ))}
    </View>
  );
}

// ---- The pop-up --------------------------------------------------------------------------------

type Item =
  | { source: 'link'; code: string; invite: CardInvite }
  | { source: 'link-refused'; code: string; line: string }
  | { source: 'waiting'; inviteId: string; invite: CardInvite };

/** Everything waiting, in decision 4's order: the kept link first. onCode:
 *  the kept code it looked at (null: none). */
export async function loadWaiting(onCode?: (code: string | null) => void): Promise<Item[]> {
  const items: Item[] = [];
  let linkBooking: string | null = null;
  let linkTeam: string | null = null;
  const code = await peekPendingInviteCode();
  onCode?.(code);
  if (code) {
    const preview = await previewInviteLink(code);
    if ('kind' in preview) {
      const invite: CardInvite =
        preview.kind === 'game'
          ? { kind: 'game', person: preview.owner, game: preview.game }
          : preview.kind === 'team'
            ? { kind: 'team', person: preview.owner, team: preview.team }
            : { kind: 'friend', person: preview.owner };
      if (preview.kind === 'game') linkBooking = preview.game.bookingId;
      if (preview.kind === 'team') linkTeam = preview.team.id;
      items.push({ source: 'link', code, invite });
    } else if ('refusal' in preview && preview.refusal !== 'needs_dob') {
      // It can't be answered: say why once (redeem's line), then it goes.
      items.push({ source: 'link-refused', code, line: describeRedeem(preview.refusal) });
    }
    // A failed call or needs_dob: kept for the next time.
  }
  const waiting = await myWaitingInvites();
  if (Array.isArray(waiting)) {
    for (const w of waiting) {
      // The opened link's game is already first.
      if (w.kind === 'booking' && w.game.bookingId === linkBooking) continue;
      // E1: the opened team link's own invite, already first.
      if (w.kind === 'team' && w.team.id === linkTeam) continue;
      items.push({
        source: 'waiting',
        inviteId: w.inviteId,
        invite:
          w.kind === 'booking'
            ? { kind: 'game', person: w.from, game: w.game }
            : { kind: 'team', person: w.from, team: w.team },
      });
    }
  }
  return items;
}

/** held: another pop-up is up (or may be about to be), so this one waits
 *  and opens once it has closed. */
export function InvitePopup({ held = false }: { held?: boolean } = {}) {
  const styles = useStyles();
  useTranslation();
  // Shown only while Home is in front (never over the starting-level questions).
  const [focused, setFocused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  const [items, setItems] = useState<Item[]>([]);
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  // The sheet is mounted once something has waited, and stays so its close
  // runs to the end (onDismissed). Until then Home has nothing extra.
  const [mountSheet, setMountSheet] = useState(false);
  const [busy, setBusy] = useState<'accept' | 'card' | 'cash' | 'decline' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastAnswer = useRef<{ choice: 'accept' | 'decline'; method?: AcceptMethod } | null>(null);
  const working = useRef(false);
  // Closed: hidden until the app next comes to the front (decision 7).
  const closed = useRef(false);
  const loading = useRef(false);
  // The kept code the last load looked at, so focus reloads only for a new one.
  const triedCode = useRef<string | null>(null);
  // Where to go once the sheet has gone (iOS shows one Modal at a time).
  // Where to go once the sheet has gone: a game's payment, or (E1) the EFEK team joined by its link.
  const next = useRef<Href | null>(null);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  const load = useCallback(async () => {
    if (closed.current || loading.current || working.current) return;
    loading.current = true;
    const found = await loadWaiting((code) => {
      triedCode.current = code;
    }).catch(() => [] as Item[]);
    loading.current = false;
    if (!mounted.current || closed.current) return;
    setItems(found);
    setIndex(0);
    setError(null);
    setOpen(found.length > 0);
    if (found.length > 0) setMountSheet(true);
  }, []);

  // When Home opens, and each time the app comes back to the front.
  useEffect(() => {
    void load();
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      closed.current = false;
      void load();
    });
    return () => sub.remove();
  }, [load]);

  // Back on Home with a link kept meanwhile (app/i/[code].tsx left unanswered).
  useFocusEffect(
    useCallback(() => {
      void peekPendingInviteCode().then((code) => {
        if (code && code !== triedCode.current) void load();
      });
    }, [load]),
  );

  const item = items[index] as Item | undefined;
  const counter = items.length > 1 ? t('home.invite.counter', { index: index + 1, total: items.length }) : null;

  const advance = useCallback(() => {
    setError(null);
    if (index + 1 < items.length) setIndex(index + 1);
    else setOpen(false);
  }, [index, items.length]);

  const answer = useCallback(
    async (choice: 'accept' | 'decline', method?: AcceptMethod) => {
      if (!item || item.source === 'link-refused' || working.current) return;
      working.current = true;
      lastAnswer.current = { choice, method };
      setBusy(method ?? choice);
      setError(null);
      let failed: string | null = null;
      let bookingId: string | null = null;
      let teamId: string | null = null;
      if (item.source === 'link') {
        if (choice === 'decline') {
          // Decision 1: declining a link drops it; nothing is sent.
          await clearPendingInviteCode();
        } else {
          const r = await acceptInviteLink(item.code, method);
          if ('error' in r) failed = describeLinkError(r.error);
          else {
            await clearPendingInviteCode();
            if (r.kind === 'game') bookingId = r.bookingId;
            if (r.kind === 'team') teamId = r.teamId;
          }
        }
      } else {
        const { error: answerError } = await answerInvite(item.inviteId, choice, method);
        failed = answerError;
        if (!failed && choice === 'accept' && item.invite.kind === 'game') bookingId = item.invite.game.bookingId;
      }
      working.current = false;
      if (!mounted.current) return;
      setBusy(null);
      if (failed) {
        setError(failed);
        return;
      }
      if (choice === 'accept') haptic.success();
      if (bookingId || teamId) {
        // A game means paying your share next; an EFEK team link opens the
        // team (E1 decision 7). The sheet goes first.
        next.current = bookingId
          ? { pathname: '/booking-payment', params: { bookingId } }
          : efekTeamHref(teamId as string);
        setOpen(false);
        return;
      }
      advance();
    },
    [item, advance],
  );

  const retry = useCallback(() => {
    const last = lastAnswer.current;
    if (last) void answer(last.choice, last.method);
  }, [answer]);

  const dismissRefused = useCallback(async () => {
    if (item?.source === 'link-refused') await clearPendingInviteCode();
    advance();
  }, [item, advance]);

  const close = useCallback(() => {
    closed.current = true;
    setOpen(false);
  }, []);

  // Premium to play: the plans open once the sheet has gone.
  const goPremium = useCallback(() => {
    next.current = { pathname: '/premium-plan', params: { plan: 'personal' } };
    setOpen(false);
  }, []);

  const onDismissed = useCallback(() => {
    const to = next.current;
    next.current = null;
    if (to) router.push(to);
  }, []);

  const heading = item && item.source !== 'link-refused' ? inviteHeading(item.invite) : t('home.invite.heading');

  if (!mountSheet) return null;
  return (
    <Sheet visible={open && focused && !held && !!item} onClose={close} title={heading} onDismissed={onDismissed}>
      {item ? (
        <View testID="invite-popup" style={styles.body}>
          {item.source === 'link-refused' ? (
            <>
              <Text variant="body" accessibilityLiveRegion="polite" style={styles.centerText}>
                {item.line}
              </Text>
              <Button testID="invite-popup-done" label={t('ui.close')} variant="secondary" onPress={() => void dismissRefused()} />
            </>
          ) : (
            <InviteCard
              invite={item.invite}
              counter={counter}
              busy={busy}
              error={error}
              onAnswer={(choice, method) => void answer(choice, method)}
              onRetry={retry}
              onGoPremium={goPremium}
              inSheet
              testID="invite-popup"
            />
          )}
        </View>
      ) : null}
    </Sheet>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  body: { gap: space.md },
  card: { gap: space.md },
  center: { alignSelf: 'center' },
  centerText: { textAlign: 'center' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm },
  pill: {
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    maxWidth: '100%',
  },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  buttonsStacked: { flexDirection: 'column' },
  grow: { flexGrow: 1 },
  error: { gap: space.sm, alignItems: 'center' },
}));
