// One booking on the venue dashboard (spec 13 "Cash at the venue", "Venue
// dashboard"; spec 05 section 12 items 1, 5, 6, 7 and 11a):
// - an app game: every player still in it with their payment choice and
//   state, a tick for cash paid (second tap), run collection early, and the
//   venue's cancel (the server's quote first, then a second tap); each
//   player's attendance and no-shows here, and staff's one-tap "Mark
//   arrived" for a player who came (P6e, spec 13 "No-shows"), undone only for
//   staff's own tick. No check-in QR (decided by Panos, 30 November);
// - a walk-in or phone booking: its customer, the venue's price and what was
//   charged, marking it paid by cash or card (second tap: it writes the
//   ledger), and its cancel (second tap).
// - P1d: "Refund a player" (goodwill), while the server lists anyone, on any
//   app booking that isn't cancelled, after the game too.
// - Players' phones (spec 13 "Moving bookings, refunds until kickoff and
//   phone numbers", section 1; spec 05 section 18): Call for every player
//   venue_booking_phones returns, WhatsApp only when that booking's is_minor
//   is false. The booker first; a booker without a share gets them on the
//   Booked by line (Dimitris, 13 December). Read when the sheet opens, never
//   kept (lib/venue-phones.ts).
// Every amount is the server's, only formatted. Every action sends ids.
import { useRef, useState, type ReactNode } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { FactPill, FactRow } from '@/components/booking/booking-pills';
import { Banner, Button, IconButton, Sheet, SkeletonText, Text, TextField } from '@/components/ui';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { GoodwillRefundSection } from '@/components/venue/goodwill-refund-section';
import { MoveSection } from '@/components/venue/move-section';
import { controlSize, space } from '@/constants/futty-theme';
import type { CancellationQuote } from '@/lib/booking-actions';
import { useTranslation } from '@/lib/i18n';
import { formatEuros } from '@/lib/money/format';
import { useTextScale } from '@/lib/use-text-scale';
import type { FormatWait } from '@/lib/venue-move';
import { callUrl, useBookingPhones, whatsAppUrl, type BookingPhone } from '@/lib/venue-phones';
import {
  attendanceLabel,
  hhmm,
  kindLabel,
  sourceLabel,
  noShowsCaption,
  paidMethodLabel,
  quoteMovesMoney,
  rosterStateLabel,
  playerRequestFacts,
  venuePlayerStateLabel,
  venueQuoteWords,
  type AppRoster,
  type OpenPlayerRequest,
  type BoardBooking,
  type BoardPitch,
  type CounterRoster,
  type Roster,
  type RosterPlayer,
  type VenueCancelResult,
} from '@/lib/venue-today';

/** Each returns null when done, or the server's refusal in words. */
export type BookingSheetActions = {
  tickCash: (shareId: string) => Promise<string | null>;
  runCollection: (bookingId: string) => Promise<string | null>;
  markCounterPaid: (bookingId: string, method: 'cash' | 'card') => Promise<string | null>;
  cancelCounter: (bookingId: string) => Promise<string | null>;
  venueQuote: (bookingId: string) => Promise<{ quote: CancellationQuote } | { error: string }>;
  venueCancel: (bookingId: string, quote: string) => Promise<VenueCancelResult>;
  /** P6e: offer a player by name; withdraw one by his offer id. */
  offerPlayer: (bookingId: string, name: string) => Promise<string | null>;
  withdrawPlayer: (offerId: string) => Promise<string | null>;
  /** P6e no-shows: tick a player as arrived, or undo staff's own tick. */
  markArrived: (matchId: string, profileId: string) => Promise<string | null>;
  unmarkArrived: (matchId: string, profileId: string) => Promise<string | null>;
};

export type RosterLoad =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; roster: Roster };

/** S22 (b): who staff tapped, for the venue's customer screen. */
export type CustomerRef = { kind: 'player' | 'contact'; id: string };

export type BookingSheetProps = {
  /** The venue the booking is at: its staff are asked for the players' phones. */
  venueId: string;
  visible: boolean;
  onClose: () => void;
  /** S22 (b): a player or a walk-in's contact opens the venue's customer
   *  screen. Called once the sheet has left the screen. */
  onOpenCustomer?: (who: CustomerRef) => void;
  booking: BoardBooking | null;
  state: RosterLoad;
  onRetry: () => void;
  actions: BookingSheetActions;
  /** N2: the team's open request for venue players on this booking, if any. */
  playerRequest?: Pick<OpenPlayerRequest, 'players' | 'players_added'> | null;
  /** N2: opened from Player requests: the name field starts open. */
  initialOffering?: boolean;
  /** P1d: a goodwill refund was given (the dashboard reads its cash list again). */
  onGoodwillRefunded?: () => void;
  /** Spec 13 (13 December): Move and the booking's moves, on app, walk-in
   *  and phone bookings. onMove runs once this sheet has left the screen. */
  move?: {
    onMove: (booking: BoardBooking) => void;
    pitches: BoardPitch[];
    me: { id: string; name: string | null } | null;
    reloadKey?: number;
    /** The booking's format change waiting for the booker to pay, or null. */
    wait?: FormatWait | null;
  };
};

export function BookingSheet({
  venueId,
  visible,
  onClose,
  onOpenCustomer,
  booking,
  state,
  onRetry,
  actions,
  playerRequest = null,
  initialOffering = false,
  onGoodwillRefunded,
  move,
}: BookingSheetProps) {
  const { t } = useTranslation();
  const { height } = useWindowDimensions();
  const title = booking ? `${kindLabel(booking)} · ${hhmm(booking.start_time)}–${hhmm(booking.end_time)}` : '';
  // Close first; open the customer only once the sheet has gone (PR 283).
  const pending = useRef<CustomerRef | null>(null);
  const openCustomer = onOpenCustomer
    ? (who: CustomerRef) => {
        pending.current = who;
        onClose();
      }
    : undefined;
  // Move: the same, so the Move sheet never opens over this one.
  const pendingMove = useRef<BoardBooking | null>(null);
  const dismissed = () => {
    const who = pending.current;
    pending.current = null;
    if (who) onOpenCustomer?.(who);
    const moving = pendingMove.current;
    pendingMove.current = null;
    if (moving) move?.onMove(moving);
  };
  const roster = state.status === 'ready' ? state.roster : null;
  return (
    <Sheet visible={visible} onClose={onClose} title={title} onDismissed={dismissed}>
      <ScrollView style={{ maxHeight: height * 0.7 }} contentContainerStyle={styles.content}>
        {state.status === 'loading' ? <SkeletonText lines={4} /> : null}
        {state.status === 'error' ? (
          <Banner tone="danger" message={state.message} action={{ label: t('ui.tryAgain'), onPress: onRetry }} />
        ) : null}
        {state.status === 'ready' && state.roster.kind === 'app' ? (
          <AppGame
            venueId={venueId}
            roster={state.roster}
            actions={actions}
            openCustomer={openCustomer}
            playerRequest={playerRequest}
            initialOffering={initialOffering}
            onGoodwillRefunded={onGoodwillRefunded}
          />
        ) : null}
        {state.status === 'ready' && state.roster.kind === 'counter' ? (
          <CounterBooking roster={state.roster} actions={actions} openCustomer={openCustomer} />
        ) : null}
        {move && booking && roster && (roster.kind === 'app' || roster.kind === 'counter') ? (
          <MoveSection
            bookingId={roster.booking_id}
            canMove={roster.status === 'confirmed'}
            pitches={move.pitches}
            me={move.me}
            reloadKey={move.reloadKey}
            wait={move.wait ?? null}
            onMove={() => {
              pendingMove.current = booking;
              onClose();
            }}
          />
        ) : null}
        {state.status === 'ready' && state.roster.kind !== 'app' && state.roster.kind !== 'counter' ? (
          <Text tone="inkMuted">
            {state.roster.note
              ? t('venueToday.sheet.trainingNote', { note: state.roster.note })
              : t('venueToday.sheet.training')}
          </Text>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

// ---- An app game ---------------------------------------------------------

type QuoteState =
  | { status: 'none' }
  | { status: 'loading' }
  | { status: 'shown'; quote: CancellationQuote; changed: boolean }
  | { status: 'cancelled' };

type OpenCustomer = ((who: CustomerRef) => void) | undefined;

/** A name staff can tap through to the customer screen; text without one. */
function CustomerName({
  name,
  openCustomer,
  who,
  testID,
  children,
}: {
  name: string;
  openCustomer: OpenCustomer;
  who: CustomerRef | null;
  testID: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  if (!openCustomer || !who) return <>{children}</>;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={t('venueToday.sheet.openCustomerLabel', { name })}
      onPress={() => openCustomer(who)}
      style={({ pressed }) => [styles.nameLink, pressed && styles.pressed]}>
      {children}
    </Pressable>
  );
}

type RequestProps = {
  playerRequest: Pick<OpenPlayerRequest, 'players' | 'players_added'> | null;
  initialOffering: boolean;
};

type GoodwillProps = { onGoodwillRefunded?: () => void };

function AppGame({
  venueId,
  roster,
  actions,
  openCustomer,
  playerRequest,
  initialOffering,
  onGoodwillRefunded,
}: { venueId: string; roster: AppRoster; actions: BookingSheetActions; openCustomer: OpenCustomer } & RequestProps &
  GoodwillProps) {
  const { t } = useTranslation();
  const { large } = useTextScale();
  // A cancelled booking has no numbers (the server returns none): nothing is read.
  const phones = useBookingPhones(venueId, roster.booking_id, roster.status !== 'cancelled');
  const phonesOn = phones.state.status !== 'off';
  const byProfile = phones.state.status === 'ready' ? phones.state.byProfile : null;
  // The booker first, the rest in the server's order.
  const players = [...roster.players.filter((p) => p.is_booker), ...roster.players.filter((p) => !p.is_booker)];
  const bookerHasRow = players.some((p) => p.is_booker);
  const bookerPhone = byProfile ? ([...byProfile.values()].find((row) => row.is_booker) ?? null) : null;
  const bookedBy = roster.booker_name
    ? t('venueToday.sheet.bookedBy', { name: roster.booker_name })
    : t('venueToday.sheet.bookedByPlayer');
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [quote, setQuote] = useState<QuoteState>({ status: 'none' });

  async function run(key: string, work: () => Promise<string | null>) {
    setBusy(key);
    setError(null);
    const refusal = await work();
    setBusy(null);
    if (refusal) setError(refusal);
    return refusal;
  }

  async function tick(shareId: string) {
    const refusal = await run(`tick-${shareId}`, () => actions.tickCash(shareId));
    if (!refusal) setConfirming(null);
  }

  async function askQuote() {
    setQuote({ status: 'loading' });
    await run('quote', async () => {
      const result = await actions.venueQuote(roster.booking_id);
      if ('error' in result) {
        setQuote({ status: 'none' });
        return result.error;
      }
      setQuote({ status: 'shown', quote: result.quote, changed: false });
      return null;
    });
  }

  async function confirmCancel(shown: CancellationQuote) {
    await run('cancel', async () => {
      const result = await actions.venueCancel(roster.booking_id, shown.quote);
      if (result.status === 'error') return result.message;
      setQuote(result.status === 'changed' ? { status: 'shown', quote: result.quote, changed: true } : { status: 'cancelled' });
      return null;
    });
  }

  if (quote.status === 'cancelled') {
    return <Banner tone="info" message={t('venueToday.sheet.cancelled')} />;
  }

  return (
    <>
      {phones.state.status === 'error' ? (
        <View testID="booking-sheet-phones-failed">
          <Banner
            tone="danger"
            message={t('venueToday.sheet.phonesFailed')}
            action={{ label: t('ui.tryAgain'), onPress: () => void phones.reload() }}
          />
        </View>
      ) : null}
      {phonesOn && !bookerHasRow ? (
        <PhoneLine
          large={large}
          testID="booker-phone-line"
          buttons={<PhoneButtons phone={bookerPhone} name={bookerPhone?.name ?? roster.booker_name} testID="booker" />}>
          <Text tone="inkMuted">{bookedBy}</Text>
        </PhoneLine>
      ) : (
        <Text tone="inkMuted">{bookedBy}</Text>
      )}
      {players.length === 0 ? <Text tone="inkMuted">{t('venueToday.sheet.nobodyYet')}</Text> : null}
      {players.map((player) => (
        <PlayerRow
          key={player.share_id}
          phonesOn={phonesOn}
          phone={byProfile?.get(player.profile_id) ?? null}
          large={large}
          player={player}
          matchId={roster.match_id}
          actions={actions}
          confirming={confirming === player.share_id}
          busy={busy === `tick-${player.share_id}`}
          onTick={() => setConfirming(player.share_id)}
          onConfirm={() => tick(player.share_id)}
          onBack={() => setConfirming(null)}
          openCustomer={openCustomer}
        />
      ))}
      {error ? (
        <Text tone="danger" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      {/* P1d: the server decides (cutoff passed, not paid out); after the game too. */}
      {roster.status !== 'cancelled' ? (
        <GoodwillRefundSection bookingId={roster.booking_id} onRefunded={onGoodwillRefunded} />
      ) : null}
      <VenuePlayers roster={roster} actions={actions} playerRequest={playerRequest} initialOffering={initialOffering} />
      {roster.collection_started ? <Text tone="inkMuted">{t('venueToday.sheet.collectionRan')}</Text> : null}
      {roster.can_run_collection ? (
        <Button
          label={t('venueToday.sheet.runCollection')}
          variant="secondary"
          loading={busy === 'collection'}
          onPress={() => run('collection', () => actions.runCollection(roster.booking_id))}
        />
      ) : null}
      {roster.status === 'confirmed' && quote.status !== 'shown' ? (
        <Button
          label={t('venueToday.sheet.cancelBooking')}
          variant="destructive"
          loading={quote.status === 'loading'}
          onPress={askQuote}
        />
      ) : null}
      {quote.status === 'shown' ? (
        <View style={styles.quote}>
          {quote.changed ? <Banner tone="warning" message={t('venueToday.sheet.quoteChanged')} /> : null}
          {venueQuoteWords(quote.quote, roster).map((line) => (
            <Text key={line} tabular>
              {line}
            </Text>
          ))}
          <Button
            label={t(quoteMovesMoney(quote.quote) ? 'venueToday.sheet.cancelAndRefund' : 'venueToday.sheet.cancelBooking')}
            variant="destructive"
            loading={busy === 'cancel'}
            onPress={() => confirmCancel(quote.quote)}
          />
          <Button label={t('venueToday.sheet.keepBooking')} variant="plain" onPress={() => setQuote({ status: 'none' })} />
        </View>
      ) : null}
    </>
  );
}

/** A line with the Call and WhatsApp slot at its end; from 120% text the slot
 *  moves under it. The slot keeps its size whether or not buttons arrive, so
 *  nothing moves when the numbers load. */
function PhoneLine({
  large,
  buttons,
  testID,
  children,
}: {
  large: boolean;
  buttons: ReactNode;
  testID: string;
  children: ReactNode;
}) {
  return (
    <View testID={testID} style={large ? styles.phoneStack : styles.phoneLine}>
      <View style={large ? undefined : styles.flex}>{children}</View>
      <View style={[styles.phoneSlot, large && styles.phoneSlotUnder]}>{buttons}</View>
    </View>
  );
}

/** Call for every number the server returned; WhatsApp only when that
 *  booking's is_minor is false and the number has a country code. */
function PhoneButtons({ phone, name, testID }: { phone: BookingPhone | null; name: string | null; testID: string }) {
  const { t } = useTranslation();
  if (!phone) return null;
  const who = name ?? phone.name;
  const call = callUrl(phone.phone);
  const whatsApp = phone.is_minor ? null : whatsAppUrl(phone.phone);
  return (
    <>
      {call ? (
        <IconButton
          icon="phone.fill"
          variant="surface"
          accessibilityLabel={t('venueToday.sheet.callLabel', { name: who })}
          testID={`${testID}-call`}
          onPress={() => void Linking.openURL(call)}
        />
      ) : null}
      {whatsApp ? (
        <IconButton
          icon="bubble.left.fill"
          variant="surface"
          accessibilityLabel={t('venueToday.sheet.whatsAppLabel', { name: who })}
          testID={`${testID}-whatsapp`}
          onPress={() => void Linking.openURL(whatsApp)}
        />
      ) : null}
    </>
  );
}

function PlayerRow({
  phonesOn,
  phone,
  large,
  player,
  matchId,
  actions,
  confirming,
  busy,
  onTick,
  onConfirm,
  onBack,
  openCustomer,
}: {
  /** Whether this booking has a phone slot at all (not a cancelled one). */
  phonesOn: boolean;
  /** The server's number for this player, if it returned one. */
  phone: BookingPhone | null;
  large: boolean;
  player: RosterPlayer;
  matchId: string | null;
  actions: BookingSheetActions;
  confirming: boolean;
  busy: boolean;
  onTick: () => void;
  onConfirm: () => void;
  onBack: () => void;
  openCustomer: OpenCustomer;
}) {
  const { t } = useTranslation();
  const [arriving, setArriving] = useState(false);
  const [arrivalError, setArrivalError] = useState<string | null>(null);
  const { label, tone } = rosterStateLabel(player.state);
  const cash = player.cash_cents > 0 ? formatEuros(player.cash_cents) : null;
  const name = player.name ?? t('venueToday.sheet.aPlayer');
  const attendance = attendanceLabel(player.attendance, player.check_in_method);
  const noShows = noShowsCaption(player.no_show_count);

  /** One tap: what staff may do is the server's can_mark_arrived and can_unmark_arrived. */
  async function arrived(undo: boolean) {
    if (!matchId) return;
    setArriving(true);
    setArrivalError(null);
    const refusal = await (undo ? actions.unmarkArrived : actions.markArrived)(matchId, player.profile_id);
    setArriving(false);
    setArrivalError(refusal);
  }
  // Retest 14 December (B6): the status goes under the name, so the name
  // has the line's width beside Call and WhatsApp instead of one word a line.
  const line = (
    <View testID={`player-${player.share_id}-line`} style={styles.playerStack}>
      <CustomerName
        name={name}
        openCustomer={openCustomer}
        who={player.profile_id ? { kind: 'player', id: player.profile_id } : null}
        testID={`player-${player.share_id}-open`}>
        <Text>{player.is_booker ? t('venueToday.sheet.playerIsBooker', { name }) : name}</Text>
      </CustomerName>
      <Text variant="callout" tone={tone}>
        {label}
      </Text>
    </View>
  );
  return (
    <View testID={`player-${player.share_id}`} style={styles.player}>
      {phonesOn ? (
        <PhoneLine
          large={large}
          testID={`player-${player.share_id}-phone-line`}
          buttons={<PhoneButtons phone={phone} name={player.name} testID={`player-${player.share_id}`} />}>
          {line}
        </PhoneLine>
      ) : (
        line
      )}
      {attendance ? (
        <Text variant="caption" tone={attendance.tone}>
          {attendance.label}
        </Text>
      ) : null}
      {noShows ? (
        <Text variant="caption" tone="inkMuted">
          {noShows}
        </Text>
      ) : null}
      {matchId && player.can_mark_arrived ? (
        <Button label={t('venueToday.sheet.markArrived')} variant="secondary" loading={arriving} onPress={() => arrived(false)} />
      ) : null}
      {matchId && player.can_unmark_arrived ? (
        <Button label={t('venueToday.sheet.undoArrived')} variant="plain" loading={arriving} onPress={() => arrived(true)} />
      ) : null}
      {arrivalError ? (
        <Text tone="danger" accessibilityRole="alert">
          {arrivalError}
        </Text>
      ) : null}
      {player.state === 'cash' && !confirming ? (
        <Button
          label={cash ? t('venueToday.sheet.markPaidAmount', { amount: cash }) : t('venueToday.sheet.markCashPaid')}
          variant="secondary"
          onPress={onTick}
        />
      ) : null}
      {player.state === 'cash' && confirming ? (
        <View style={styles.row}>
          <Button
            label={
              cash ? t('venueToday.sheet.confirmReceivedAmount', { amount: cash }) : t('venueToday.sheet.confirmCashReceived')
            }
            loading={busy}
            onPress={onConfirm}
          />
          <Button label={t('venueToday.sheet.goBack')} variant="plain" disabled={busy} onPress={onBack} />
        </View>
      ) : null}
    </View>
  );
}

// ---- Players the venue offers (P6e) ----------------------------------------

/** Spec 13 "Venue-offered players": staff offer a name to a short game; the
 *  booker answers. He plays free and the team's amounts don't change, so
 *  nothing here shows or sends an amount. */
function VenuePlayers({
  roster,
  actions,
  playerRequest,
  initialOffering,
}: { roster: AppRoster; actions: BookingSheetActions } & RequestProps) {
  const { t } = useTranslation();
  const [offering, setOffering] = useState(initialOffering);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const players = roster.venue_players ?? [];
  if (players.length === 0 && !roster.can_offer_player && !playerRequest) return null;

  const trimmed = name.trim();

  async function run(key: string, work: () => Promise<string | null>) {
    setBusy(key);
    setError(null);
    const refusal = await work();
    setBusy(null);
    if (refusal) setError(refusal);
    return refusal;
  }

  async function offer() {
    const refusal = await run('offer', () => actions.offerPlayer(roster.booking_id, trimmed));
    if (!refusal) {
      setOffering(false);
      setName('');
    }
  }

  return (
    <View style={styles.quote}>
      <Text variant="headline">{t('venueToday.sheet.venuePlayers')}</Text>
      {/* N2: the team asked; an offer now is accepted at once. */}
      {playerRequest ? (
        <View testID="sheet-player-requested" style={styles.player}>
          <Text>{t('venueToday.sheet.playerRequested')}</Text>
          <FactRow>
            {playerRequestFacts(playerRequest).map((fact) => (
              <FactPill key={fact} label={fact} />
            ))}
          </FactRow>
        </View>
      ) : null}
      {players.map((player) => {
        const { label, tone } = venuePlayerStateLabel(player.state);
        return (
          <View key={player.id} testID={`venue-player-${player.id}`} style={styles.player}>
            <View style={styles.playerLine}>
              <Text style={styles.flex}>{player.name}</Text>
              <Text variant="callout" tone={tone}>
                {label}
              </Text>
            </View>
            {player.can_withdraw ? (
              <Button
                label={t('venueToday.sheet.withdraw', { name: player.name })}
                variant="plain"
                loading={busy === player.id}
                onPress={() => run(player.id, () => actions.withdrawPlayer(player.id))}
              />
            ) : null}
          </View>
        );
      })}
      {roster.can_offer_player && !offering ? (
        <Button label={t('venueToday.sheet.offerPlayer')} variant="secondary" onPress={() => setOffering(true)} />
      ) : null}
      {roster.can_offer_player && offering ? (
        <>
          <TextField
            label={t('venueToday.sheet.playerName')}
            value={name}
            onChangeText={(text) => {
              setName(text);
              setError(null);
            }}
            autoCorrect={false}
            editable={busy !== 'offer'}
          />
          <Text tone="inkMuted">
            {trimmed ? t('venueToday.sheet.playsFreeName', { name: trimmed }) : t('venueToday.sheet.playsFree')}
          </Text>
          <View style={styles.row}>
            <Button
              label={trimmed ? t('venueToday.sheet.offerName', { name: trimmed }) : t('venueToday.sheet.offerThePlayer')}
              disabled={!trimmed}
              loading={busy === 'offer'}
              onPress={offer}
            />
            <Button label={t('venueToday.sheet.goBack')} variant="plain" disabled={busy === 'offer'} onPress={() => setOffering(false)} />
          </View>
        </>
      ) : null}
      {error ? (
        <Text tone="danger" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

// ---- A walk-in or phone booking -------------------------------------------

function CounterBooking({
  roster,
  actions,
  openCustomer,
}: {
  roster: CounterRoster;
  actions: BookingSheetActions;
  openCustomer: OpenCustomer;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  /** Marking it paid writes the ledger, so it takes a second tap. */
  const [paying, setPaying] = useState<'cash' | 'card' | null>(null);
  const label = sourceLabel(roster.source);
  const paid = roster.paid_method !== null;
  const charged = formatEuros(roster.charged_cents);
  const price =
    roster.venue_price_cents !== null && roster.venue_price_cents !== roster.charged_cents
      ? t('venueToday.sheet.chargedAndPrice', { charged, price: formatEuros(roster.venue_price_cents) })
      : t('venueToday.sheet.charged', { charged });

  async function run(key: string, work: () => Promise<string | null>) {
    setBusy(key);
    setError(null);
    const refusal = await work();
    setBusy(null);
    if (refusal) setError(refusal);
    return refusal;
  }

  async function markPaid(method: 'cash' | 'card') {
    const refusal = await run(method, () => actions.markCounterPaid(roster.booking_id, method));
    if (!refusal) setPaying(null);
  }

  return (
    <>
      <Text variant="callout" tone="inkMuted">
        {label}
      </Text>
      <CustomerName
        name={roster.contact.name}
        openCustomer={openCustomer}
        who={roster.contact.id ? { kind: 'contact', id: roster.contact.id } : null}
        testID="counter-contact-open">
        <Text variant="headline">{roster.contact.name}</Text>
      </CustomerName>
      {roster.contact.phone ? <Text tone="inkMuted">{roster.contact.phone}</Text> : null}
      <Text tabular>{price}</Text>
      {roster.charged_cents === 0 ? (
        <Text tone="inkMuted">{t('venueToday.summary.free')}</Text>
      ) : (
        <Text tone={paid ? 'success' : 'warning'}>{paidMethodLabel(roster.paid_method)}</Text>
      )}
      {!paid && roster.charged_cents > 0 && roster.status === 'confirmed' && !paying ? (
        <View style={styles.row}>
          <Button label={t('venueToday.sheet.markCashPaid')} onPress={() => setPaying('cash')} />
          <Button label={t('venueToday.sheet.markCardPaid')} variant="secondary" onPress={() => setPaying('card')} />
        </View>
      ) : null}
      {!paid && roster.charged_cents > 0 && roster.status === 'confirmed' && paying ? (
        <View style={styles.row}>
          <Button
            label={t(paying === 'cash' ? 'venueToday.sheet.confirmCash' : 'venueToday.sheet.confirmCard', { amount: charged })}
            loading={busy === paying}
            onPress={() => markPaid(paying)}
          />
          <Button label={t('venueToday.sheet.goBack')} variant="plain" disabled={busy !== null} onPress={() => setPaying(null)} />
        </View>
      ) : null}
      {error ? (
        <Text tone="danger" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      {roster.status === 'confirmed' && !confirming ? (
        <Button
          label={t(roster.source === 'phone' ? 'venueToday.sheet.cancelPhone' : 'venueToday.sheet.cancelWalkIn')}
          variant="destructive"
          onPress={() => setConfirming(true)}
        />
      ) : null}
      {roster.status === 'confirmed' && confirming ? (
        <View style={styles.quote}>
          <Text tabular>
            {paid && roster.charged_cents > 0
              ? t('venueToday.sheet.offRevenue', { amount: formatEuros(roster.charged_cents) })
              : t('venueToday.sheet.pitchReleased')}
          </Text>
          <Button
            label={t('venueToday.sheet.cancelIt')}
            variant="destructive"
            loading={busy === 'cancel'}
            onPress={() => run('cancel', () => actions.cancelCounter(roster.booking_id))}
          />
          <Button label={t('venueToday.sheet.keepIt')} variant="plain" onPress={() => setConfirming(false)} />
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  content: { gap: space.md, paddingBottom: space.sm },
  player: { gap: space.xs },
  playerLine: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  playerStack: { gap: space.xs },
  flex: { flex: 1 },
  phoneLine: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  phoneStack: { gap: space.xs },
  // Room for Call and WhatsApp from the first frame, filled or not.
  phoneSlot: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: space.xs,
    width: controlSize.circle.md * 2 + space.xs,
    height: controlSize.circle.md,
  },
  phoneSlotUnder: { width: undefined, justifyContent: 'flex-start' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  quote: { gap: space.sm },
  nameLink: { minHeight: MIN_TOUCH, justifyContent: 'center', alignSelf: 'flex-start' },
  pressed: { opacity: 0.7 },
});
