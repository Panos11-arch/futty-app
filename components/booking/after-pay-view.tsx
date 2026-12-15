// The screen after paying (B3; spec 13 "Invites, after payment", "Publish
// game"): the pitch name, the day and time; "Invite friends" (by username,
// and the share menu; S20's Book together preselects the friend); on a
// half pitch, side A's captain's "Invite opposition" (players and teams,
// plus a "Publish" switch; S20's Team vs team preselects the friend's team);
// and "Publish game". Bug hunt 1a, bug 28: the amount the caller paid (or
// has held), as the server's booking_detail gives it.
//
// R5a (decided by Panos): "Find me an opponent" next to Invite opposition,
// under the booking page's condition; both username boxes suggest players
// as the booking page does, each with Invite; Search teams scrolls up so its
// results stay above the keyboard.
//
// R5a (Panos, 3 December): each username and search box scrolls up to the
// top when focused or typed in, so its suggestions are above the keyboard;
// scrolling the names keeps the keyboard (useSuggestionScroll). While the
// payment webhook hasn't confirmed the booking yet, the opposition's place
// is kept by a skeleton of about its height.
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, Switch, View } from 'react-native';

import {
  Banner,
  Button,
  Chip,
  EmptyState,
  IconSymbol,
  SectionHeader,
  SkeletonBlock,
  SkeletonText,
  StickyActionBar,
  Text,
  TextField,
} from '@/components/ui';
import { FactPill, FactRow, NightStatusPill, QuickAction } from '@/components/booking/booking-pills';
import { InviteMany, type InviteManyProps } from '@/components/booking/invite-many';
import { inviteSuggestions } from '@/components/booking/invite-username';
import { playerSuggestion, SearchSuggestions, teamSuggestion, useSuggestionsOpen } from '@/components/booking/search-suggestions';
import { suggestionScrollProps, useSuggestionScroll } from '@/components/booking/suggestion-scroll';
import { AmenityIcons, FoodCards } from '@/components/venue/venue-extras';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { t as translate, useTranslation } from '@/lib/i18n';
import { formatEuros } from '@/lib/money/format';
import { heldLabel } from '@/lib/payments-activity';
import { makeStyles, useTheme } from '@/lib/theme';
import type { BookingDetailData } from '@/lib/booking-detail';
import type { PlayAsTeam, TeamResult } from '@/lib/booking-opposition';
import type { PreselectFriend, PreselectTeam } from '@/lib/booking-preselect';
import { slotLabel, type LoadState } from '@/lib/booking-search';
import type { VenueExtras } from '@/lib/venue-extras';
import { keyboardScrollProps, searchInputProps, useKeyboardInset } from '@/lib/keyboard';
import { useSearchSuggestions } from '@/lib/search-suggestions';
import { bookingMenuRoute, useBookingMenu } from '@/lib/venue-orders';

export type AfterPayViewProps = {
  state: LoadState<BookingDetailData>;
  onRetry: () => void;
  /** Each resolves to an error message, or null once done. */
  onInviteFriend: (username: string) => Promise<string | null>;
  onShare: () => void;
  onSearchTeams: (query: string) => Promise<TeamResult[]>;
  onInviteOpposition: (choice: { usernames: string[]; teamIds: string[]; sideATeamId: string | null }) => Promise<string | null>;
  onPublishOpposition: (on: boolean) => Promise<string | null>;
  onPublishGame: (on: boolean) => Promise<string | null>;
  onDone: () => void;
  /** S6: a game started from Find a match: this switch starts on (and
   *  publishes). The player can still switch it off. */
  preselect?: 'players' | 'opposition' | null;
  /** S5A: the venue's food, drink and amenities; null until loaded, or if they can't be. */
  atVenue?: VenueExtras | null;
  /** S20, Book together: the friend picked in Invite friends (the player can
   *  remove it). Null when there is none, or the server no longer allows it. */
  preselectFriend?: PreselectFriend | null;
  /** S20, Book together: invites the preselected friend by id; an error line or null. */
  onInviteFriendById?: (profileId: string) => Promise<string | null>;
  /** S20, Team vs team: the team already picked in the opposition invite. */
  preselectTeam?: PreselectTeam | null;
  /** S20A (b): Invite all friends and Invite a team (left out: not shown). */
  inviteMany?: Omit<InviteManyProps, 'testIDPrefix'>;
  /** S20A, Play as: the teams side A's captain can play as when he invites
   *  a team (my_play_as_teams); empty or left out: no picker. */
  playAsTeams?: PlayAsTeam[];
  /** R5a fix 1: opens Find opponent for this booking (side A's captain,
   *  while the booking is live and the opposition open). */
  onFindOpponent?: () => void;
  /** For tests: the time the booking's kickoff is compared with. */
  now?: Date;
  /** R5a: right after paying, waiting for the payment webhook to confirm
   *  the booking: side A's captain of a half pitch sees a skeleton where
   *  the opposition invite opens. */
  awaitingConfirmation?: boolean;
};

/** Bug 28: what the caller paid, in the server's amount: "€64.50 held" while
 *  the card is only held (its free hour), "€64.50 paid" once taken. Nothing
 *  while the payment is being confirmed (retest 14 December: the screen
 *  shows "Confirming" then, never a guess), nor when they paid nothing (a
 *  spot the booker covered). */
export function afterPayAmount(me: BookingDetailData['me']): string | null {
  if (!me || !me.amount_cents) return null;
  if (me.status === 'authorized') return heldLabel(me.amount_cents);
  if (me.status === 'paid') return translate('payments.afterPay.paidAmount', { amount: formatEuros(me.amount_cents) });
  return null;
}

/** The hero's status, from the server's state only (retest 14 December: it
 *  said Paid before the webhook, then held). Confirmed once the booking is;
 *  before that Held while the card is only held, Paid once taken. null
 *  while the caller's share is still pending: the screen shows "Confirming
 *  your payment…" in place of the status and the amount. */
export function afterPayStatus(booking: BookingDetailData['booking'], me: BookingDetailData['me']): 'confirmed' | 'held' | 'paid' | null {
  if (booking.status === 'confirmed') return 'confirmed';
  if (!me || me.status === 'pending') return null;
  if (me.status === 'authorized') return 'held';
  return 'paid';
}

export function AfterPayView(props: AfterPayViewProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { state } = props;
  if (state.status === 'loading') {
    return (
      <View style={styles.screen}>
        <View style={styles.content}>
          <SkeletonText lines={2} variant="headline" />
          <SkeletonBlock width="100%" height={120} />
        </View>
      </View>
    );
  }
  if (state.status === 'error') {
    return (
      <View style={styles.screen}>
        <EmptyState icon="exclamationmark.circle.fill" message={state.message} action={{ label: t('ui.tryAgain'), onPress: props.onRetry }} />
      </View>
    );
  }
  return <AfterPayReady {...props} detail={state.data} />;
}

/** A switch that calls the server and goes back if it refuses. */
function PublishSwitch({
  testID,
  label,
  line,
  initial,
  preselected = false,
  onChange,
}: {
  testID: string;
  label: string;
  line: string;
  initial: boolean;
  /** Starts on: publishes once, as if switched on. */
  preselected?: boolean;
  onChange: (on: boolean) => Promise<string | null>;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function change(next: boolean) {
    if (busy) return;
    setOn(next);
    setBusy(true);
    setError(null);
    const message = await onChange(next);
    setBusy(false);
    if (message) {
      setOn(!next);
      setError(message);
    }
  }

  useEffect(() => {
    if (preselected && !initial) void change(true);
    // Once, when the switch first shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={styles.group}>
      <View style={styles.switchRow}>
        <View style={styles.grow}>
          <Text variant="body">{label}</Text>
          <Text variant="callout" tone="inkMuted">
            {line}
          </Text>
        </View>
        <Switch
          testID={testID}
          accessibilityLabel={label}
          value={on}
          disabled={busy}
          onValueChange={change}
          trackColor={{ true: colors.brand, false: colors.border }}
          thumbColor={colors.surface}
        />
      </View>
      {error ? <Banner tone="danger" message={error} /> : null}
    </View>
  );
}

function AfterPayReady({
  detail,
  onInviteFriend,
  onShare,
  onSearchTeams,
  onInviteOpposition,
  onPublishOpposition,
  onPublishGame,
  onDone,
  preselect = null,
  atVenue = null,
  preselectFriend = null,
  onInviteFriendById,
  preselectTeam = null,
  inviteMany,
  playAsTeams = [],
  onFindOpponent,
  now,
  awaitingConfirmation = false,
}: Omit<AfterPayViewProps, 'state' | 'onRetry'> & { detail: BookingDetailData }) {
  const keyboardInset = useKeyboardInset();
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { booking, venue } = detail;
  const paidLine = afterPayAmount(detail.me);
  const heroStatus = afterPayStatus(booking, detail.me);
  const v2 = detail.v2 ?? null;
  const half = v2?.kind === 'half';
  // Whole pitch: the booker. Half pitch: each side's captain for his side.
  const captain = half ? v2!.captain_of !== null : detail.is_booker;
  const opposition = half && v2!.captain_of === 'a' ? v2!.opposition : null;
  // R5a fix 1: the booking page's condition (booking-detail-view): live, a
  // half pitch, side A's captain, the opposition open (booking_v2_detail).
  const live = booking.status !== 'cancelled' && (now ?? new Date()).getTime() < Date.parse(booking.kickoff_at);
  // Spec 13, in-app orders: the venue's items open its menu, by the server's game-day check.
  const bookingMenu = useBookingMenu(booking, detail.venue.id, now ?? new Date());
  const showFindOpponent = live && opposition?.open === true && Boolean(onFindOpponent);

  // R5a fix 4 and 3 December: each box scrolls to the top of the screen,
  // so its suggestions are never behind the keyboard.
  const boxes = useSuggestionScroll();
  const showFriendBox = () => boxes.showBox('friends', 'friend-box');
  const showPlayerBox = () => boxes.showBox('opposition', 'player-box');
  const showTeamResults = () => boxes.showBox('opposition', 'team-search');
  const waitingForOpposition = awaitingConfirmation && half && v2!.captain_of === 'a' && !opposition?.open && booking.status !== 'confirmed';

  // ---- Invite friends -----------------------------------------------------
  const [username, setUsername] = useState('');
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [invited, setInvited] = useState<string | null>(null);

  // S20, Book together: the friend, picked once it arrives; removable.
  const [friend, setFriend] = useState<PreselectFriend | null>(null);
  const friendPicked = useRef(false);
  useEffect(() => {
    if (!preselectFriend || friendPicked.current) return;
    friendPicked.current = true;
    setFriend(preselectFriend);
  }, [preselectFriend]);

  async function inviteFriend() {
    if (!friend || !onInviteFriendById || inviting) return;
    setInviting(true);
    setInviteError(null);
    setInvited(null);
    const error = await onInviteFriendById(friend.profile_id);
    setInviting(false);
    if (error) setInviteError(error);
    else {
      setInvited(friend.name);
      setFriend(null);
    }
  }

  async function invite(chosen?: string) {
    const name = (chosen ?? username).trim();
    if (!name || inviting) return;
    setInviting(true);
    setInviteError(null);
    setInvited(null);
    const error = await onInviteFriend(name);
    setInviting(false);
    if (error) setInviteError(error);
    else {
      setInvited(name);
      setUsername('');
    }
  }

  // ---- Invite opposition ---------------------------------------------------
  const [player, setPlayer] = useState('');
  const [players, setPlayers] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [teams, setTeams] = useState<TeamResult[]>([]);
  // R1: suggestions while typing (search_teams through the screen).
  const teamList = useSuggestionsOpen();
  const teamResult = useSearchSuggestions(query, { teams: true, searchTeams: onSearchTeams });
  // R1: players suggested under Invite by username (search_players).
  const friendList = useSuggestionsOpen();
  const friendResult = useSearchSuggestions(username, { players: true });
  // R5a fix 3: and under the opposition's Player's username.
  const playerList = useSuggestionsOpen();
  const playerResult = useSearchSuggestions(player, { players: true });
  // S20, Team vs team: the friend's team starts picked, once it arrives.
  const teamPicked = useRef(false);
  useEffect(() => {
    if (!preselectTeam || teamPicked.current) return;
    teamPicked.current = true;
    setTeams((list) => (list.some((team) => team.id === preselectTeam.id) ? list : [...list, preselectTeam]));
  }, [preselectTeam]);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  // S20A, Play as (Panos, 28 November): the team he plays as when he invites
  // a team. Never one he's inviting; the server's default until he picks.
  const playAsOptions = playAsTeams.filter((team) => !teams.some((invited) => invited.id === team.team_id));
  const [playAsPick, setPlayAsPick] = useState<{ teamId: string | null } | null>(null);
  const playAsChosen = playAsPick ? playAsPick.teamId : (playAsTeams.find((team) => team.is_default)?.team_id ?? null);
  const playAs = playAsOptions.some((team) => team.team_id === playAsChosen) ? playAsChosen : null;
  const showPlayAs = teams.length > 0 && playAsOptions.length > 0;

  function addPlayer(username?: string) {
    const name = (username ?? player).trim();
    if (!name) return;
    setPlayers((list) => (list.includes(name) ? list : [...list, name]));
    setPlayer('');
    playerList.hide();
  }

  function search(text: string) {
    setQuery(text);
    teamList.show();
    showTeamResults();
  }

  function toggleTeam(team: TeamResult) {
    setTeams((list) => (list.some((item) => item.id === team.id) ? list.filter((item) => item.id !== team.id) : [...list, team]));
  }

  async function send() {
    if (sending || (players.length === 0 && teams.length === 0)) return;
    setSending(true);
    setSendError(null);
    setSent(false);
    const error = await onInviteOpposition({ usernames: players, teamIds: teams.map((team) => team.id), sideATeamId: teams.length > 0 ? playAs : null });
    setSending(false);
    if (error) setSendError(error);
    else {
      setSent(true);
      setPlayers([]);
      setTeams([]);
    }
  }

  // The booking page's rows (InviteUsername): tapping one fills the box,
  // its Invite pill invites that username at once.
  const friendRows = inviteSuggestions(friendResult.players, username).map((p) =>
    playerSuggestion(p, {
      testID: `after-pay-invite-suggestion-${p.id}`,
      onPress: () => {
        friendList.hide();
        setUsername(p.username);
        setInviteError(null);
      },
      action: {
        label: t('community.invite.invite'),
        testID: `after-pay-invite-suggestion-${p.id}-invite`,
        onPress: () => {
          friendList.hide();
          void invite(p.username);
        },
      },
    }),
  );
  // The same rows for the opposition; Invite adds the player to the invites
  // that Send invites sends, as Add does.
  const playerRows = inviteSuggestions(playerResult.players, player).map((p) =>
    playerSuggestion(p, {
      testID: `after-pay-opposition-suggestion-${p.id}`,
      onPress: () => {
        playerList.hide();
        setPlayer(p.username);
      },
      action: {
        label: t('community.invite.invite'),
        testID: `after-pay-opposition-suggestion-${p.id}-invite`,
        onPress: () => addPlayer(p.username),
      },
    }),
  );
  const teamRows = teamResult.teams.map((team) => {
    const picked = teams.some((item) => item.id === team.id);
    return teamSuggestion(team, {
      testID: `after-pay-team-${team.id}`,
      onPress: () => toggleTeam(team),
      action: {
        label: picked ? t('payments.afterPay.added') : t('payments.afterPay.add'),
        variant: picked ? 'dark' : 'secondary',
        accessibilityLabel: picked ? t('booking.detail.remove', { name: team.name }) : t('payments.afterPay.addName', { name: team.name }),
        onPress: () => toggleTeam(team),
      },
    });
  });

  // R5a: a list on screen: dragging scrolls the names, the keyboard stays.
  const listOpen =
    (friendList.open && friendResult.active) || (playerList.open && playerResult.active) || (teamList.open && teamResult.active);

  return (
    <View style={styles.screen}>
      <ScrollView
        ref={boxes.scrollRef}
        testID="after-pay-page"
        contentContainerStyle={styles.content}
        style={{ marginBottom: keyboardInset }}
        {...suggestionScrollProps(listOpen)}
        {...keyboardScrollProps}>
        {/* The one night hero (Futty Redesign 2, 03 Booked). */}
        <View style={styles.hero}>
          <View style={styles.check} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <IconSymbol name="checkmark" size={controlSize.circle.md} color={colors.greenInk} />
          </View>
          <Text variant="display" tone="onNight" accessibilityRole="header" style={styles.center}>
            {v2?.pitch_label ?? venue.name}
          </Text>
          <FactRow>
            {v2?.pitch_label ? <FactPill onNight label={venue.name} /> : null}
            <FactPill onNight label={slotLabel(booking.booking_day, booking.start_time, booking.end_time)} />
            {/* QA 24 November, S4: the payment went through; Confirmed once
                the payment webhook has confirmed the booking on the server.
                Retest 14 December: Held or Paid as the server says, and
                "Confirming" until it has said. */}
            {heroStatus ? (
              <NightStatusPill testID="after-pay-status" status={heroStatus} />
            ) : (
              <FactPill onNight wrap testID="after-pay-confirming" label={t('payments.inFlight.confirming')} />
            )}
          </FactRow>
          {heroStatus && paidLine ? <FactPill onNight testID="after-pay-amount" label={paidLine} /> : null}
        </View>

        {captain ? (
          <View style={styles.section} testID="after-pay-invite-friends" onLayout={boxes.place('friends')}>
            {inviteMany ? (
              <InviteMany
                testIDPrefix="after-pay"
                circles
                extra={<QuickAction testID="after-pay-share" icon="square.and.arrow.up" label={t('ui.icons.share')} onPress={onShare} />}
                {...inviteMany}
              />
            ) : (
              <View style={styles.inline}>
                <QuickAction testID="after-pay-share" icon="square.and.arrow.up" label={t('ui.icons.share')} onPress={onShare} />
              </View>
            )}
            {friend && onInviteFriendById ? (
              <View style={styles.inline}>
                <Chip
                  testID={`after-pay-friend-${friend.profile_id}`}
                  label={friend.name}
                  selected
                  onPress={() => setFriend(null)}
                />
                <Button testID="after-pay-invite-friend" label={t('community.invite.invite')} onPress={inviteFriend} loading={inviting} />
              </View>
            ) : null}
            <View style={styles.inline} testID="after-pay-invite-box" onLayout={boxes.place('friend-box')}>
              <View style={styles.grow}>
                <TextField
                  variant="search"
                  label={t('auth.common.username')}
                  placeholder={t('booking.invite.typeUsername')}
                  value={username}
                  onChangeText={(text) => {
                    setUsername(text);
                    setInviteError(null);
                    friendList.show();
                    showFriendBox();
                  }}
                  onFocus={() => {
                    friendList.show();
                    showFriendBox();
                  }}
                  onBlur={boxes.leaveBox}
                  autoCapitalize="none"
                  autoCorrect={false}
                  {...searchInputProps}
                  error={inviteError ?? undefined}
                  helper={invited ? t('addPlayer.sent', { name: invited }) : undefined}
                  editable={!inviting}
                />
              </View>
              <Button testID="after-pay-invite" label={t('community.invite.invite')} variant="secondary" onPress={() => void invite()} loading={inviting} disabled={!username.trim()} />
            </View>
            <SearchSuggestions testID="after-pay-invite-suggestions" result={friendResult} open={friendList.open} players={friendRows} />
          </View>
        ) : null}

        {captain ? (
          <View style={styles.card}>
            <PublishSwitch
              testID="after-pay-publish-game"
              label={t('payments.afterPay.publishGame')}
              line={t('payments.afterPay.publishGameLine')}
              initial={v2?.posts.players != null}
              preselected={preselect === 'players'}
              onChange={onPublishGame}
            />
          </View>
        ) : null}

        {half && v2!.captain_of === 'a' && v2!.opposition?.found ? (
          <Banner tone="info" message={t('payments.afterPay.oppositionFound')} />
        ) : null}

        {opposition?.open ? (
          <View
            style={styles.card}
            testID="after-pay-opposition"
            onLayout={boxes.place('opposition')}>
            <SectionHeader title={t('booking.detail.inviteOpposition')} />
            {showFindOpponent ? (
              <View style={styles.pair}>
                <Button testID="after-pay-find-opponent" label={t('bookSearch.findMatch.findOpponent')} icon="magnifyingglass" onPress={onFindOpponent!} />
              </View>
            ) : null}
            <View style={styles.inline} testID="after-pay-opposition-box" onLayout={boxes.place('player-box')}>
              <View style={styles.grow}>
                <TextField
                  label={t('payments.afterPay.playerUsername')}
                  value={player}
                  onChangeText={(text) => {
                    setPlayer(text);
                    playerList.show();
                    showPlayerBox();
                  }}
                  onFocus={() => {
                    playerList.show();
                    showPlayerBox();
                  }}
                  onBlur={boxes.leaveBox}
                  autoCapitalize="none"
                  autoCorrect={false}
                  testID="after-pay-opposition-username"
                  {...searchInputProps}
                />
              </View>
              <Button testID="after-pay-add-player" label={t('payments.afterPay.add')} variant="secondary" onPress={() => addPlayer()} disabled={!player.trim()} />
            </View>
            <SearchSuggestions testID="after-pay-opposition-suggestions" result={playerResult} open={playerList.open} players={playerRows} />
            <View
              testID="after-pay-team-search-wrap"
              onLayout={boxes.place('team-search')}>
              <TextField
                testID="after-pay-team-search"
                variant="search"
                label={t('payments.afterPay.searchTeams')}
                placeholder={t('payments.afterPay.searchTeams')}
                value={query}
                onChangeText={search}
                onFocus={() => {
                  teamList.show();
                  showTeamResults();
                }}
                onBlur={boxes.leaveBox}
                autoCorrect={false}
                {...searchInputProps}
              />
            </View>
            <SearchSuggestions testID="after-pay-team-suggestions" result={teamResult} open={teamList.open} teams={teamRows} />
            {players.length + teams.length > 0 ? (
              <View style={styles.chips}>
                {players.map((name) => (
                  <Chip
                    key={`p-${name}`}
                    testID={`after-pay-player-${name}`}
                    label={name}
                    selected
                    onPress={() => setPlayers((list) => list.filter((n) => n !== name))}
                  />
                ))}
                {teams.map((team) => (
                  <Chip
                    key={`t-${team.id}`}
                    testID={`after-pay-team-chip-${team.id}`}
                    label={team.name}
                    selected
                    onPress={() => toggleTeam(team)}
                  />
                ))}
              </View>
            ) : null}
            {showPlayAs ? (
              <View style={styles.group} testID="after-pay-play-as">
                <Text variant="callout" tone="inkMuted">
                  {t('stats.opponent.playAs')}
                </Text>
                <View style={styles.chips}>
                  {playAsOptions.map((team) => (
                    <Chip
                      key={team.team_id}
                      testID={`after-pay-play-as-${team.team_id}`}
                      label={team.name}
                      selected={playAs === team.team_id}
                      onPress={() => setPlayAsPick({ teamId: team.team_id })}
                    />
                  ))}
                  <Chip
                    testID="after-pay-play-as-none"
                    label={t('payments.afterPay.noTeam')}
                    selected={playAs === null}
                    onPress={() => setPlayAsPick({ teamId: null })}
                  />
                </View>
              </View>
            ) : null}
            <View style={styles.inline}>
              <Button
                testID="after-pay-send-opposition"
                label={t('payments.afterPay.sendInvites')}
                onPress={send}
                loading={sending}
                disabled={players.length === 0 && teams.length === 0}
              />
            </View>
            {sendError ? <Banner tone="danger" message={sendError} /> : null}
            {sent ? (
              <Text variant="callout" tone="inkMuted">
                {t('payments.afterPay.invitesSent')}
              </Text>
            ) : null}
            <PublishSwitch
              testID="after-pay-publish-opposition"
              label={t('booking.posts.publish')}
              line={t('payments.afterPay.publishOppositionLine')}
              initial={v2!.posts.opposition !== null}
              preselected={preselect === 'opposition'}
              onChange={onPublishOpposition}
            />
          </View>
        ) : null}

        {waitingForOpposition ? (
          // R5a: the opposition invite's place, until the booking is confirmed.
          <View style={styles.card} testID="after-pay-opposition-waiting" accessibilityLabel={t('payments.afterPay.loadingOppositionLabel')}>
            <SkeletonText lines={1} variant="headline" />
            <SkeletonBlock width="100%" height={controlSize.input} />
            <SkeletonBlock width="100%" height={controlSize.input * 2} />
            <SkeletonBlock width="100%" height={controlSize.input} />
            <SkeletonBlock width="100%" height={controlSize.input} />
            <SkeletonBlock width="100%" height={controlSize.input} />
          </View>
        ) : null}

        {/* S5A: only what the venue has entered. */}
        {atVenue && (atVenue.food.length > 0 || atVenue.amenities.length > 0) ? (
          <View style={styles.section} testID="after-pay-at-venue">
            <SectionHeader title={t('payments.afterPay.atVenue')} />
            <FoodCards
              testID="after-pay-food"
              cards={atVenue.food}
              onPress={bookingMenu ? () => router.push(bookingMenuRoute(bookingMenu, detail.booking.id)) : undefined}
            />
            {bookingMenu?.mode === 'readOnly' && atVenue.food.length > 0 ? (
              <Text variant="caption" tone="inkMuted">
                {t('venueOrders.booking.opensOnDay')}
              </Text>
            ) : null}
            <AmenityIcons testID="after-pay-amenities" amenities={atVenue.amenities.map((kind) => ({ kind }))} />
          </View>
        ) : null}
      </ScrollView>
      <StickyActionBar actionTestID="after-pay-done" actionLabel={t('payments.afterPay.goToBooking')} onPress={onDone} />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl },
  section: { gap: space.md },
  group: { gap: space.xs },
  // The one night hero (radius 28): the green check circle, then the facts.
  hero: {
    backgroundColor: colors.night,
    borderRadius: radius.hero,
    padding: space.xl,
    gap: space.md,
    alignItems: 'center',
  },
  check: {
    width: controlSize.circle.quick * 1.4,
    height: controlSize.circle.quick * 1.4,
    borderRadius: radius.pill,
    backgroundColor: colors.green,
    borderWidth: space.sm,
    borderColor: colors.onNightPill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: { textAlign: 'center' },
  // Cards: surface, radius 24, no heavy border.
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: space.lg, gap: space.md },
  inline: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
  pair: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  grow: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
}));
