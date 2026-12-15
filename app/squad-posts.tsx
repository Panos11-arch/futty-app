import { usePaymentSheet } from '@stripe/stripe-react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FactPill, FactRow } from '@/components/booking/booking-pills';
import { PostActions } from '@/components/booking/post-actions';
import { TintCircle } from '@/components/home/tint-circle';
import { ProfileSheetHost } from '@/components/friends/profile-sheet';
import { PlayerNameLink, TeamNameLink } from '@/components/match/name-links';
import { PublishGames } from '@/components/booking/publish-games';
import { TeamHeadToHead } from '@/components/match/head-to-head';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { EmptyState } from '@/components/ui/empty-state';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text, type TextTone } from '@/components/ui/text';
import { hairline, radius, space } from '@/constants/futty-theme';
import { makeStyles } from '@/lib/theme';
import { gameFormatLabel } from '@/lib/i18n/game-format';
import { walletPayOptions } from '@/lib/wallet-pay';
import { useAuth } from '@/lib/auth';
import { publishBooking, unpublishPost } from '@/lib/booking-opposition';
import {
  fetchPublishableBookings,
  getBookingPostQuotes,
  isPostShown,
  type BookingPostQuote,
  type PublishableBooking,
} from '@/lib/booking-posts';
import { useLoad } from '@/lib/booking-search';
import { createSharePayment } from '@/lib/booking-shares';
import { describeFunctionError } from '@/lib/edge-functions';
import { tCount } from '@/lib/i18n/format';
import { cityLabel } from '@/lib/city-label';
import { useTranslation } from '@/lib/i18n';
import { formatMatchWhen } from '@/lib/match/format';
import { describeSquadError } from '@/lib/squad-errors';
import {
  cancelOppositionOffer,
  describeOppositionPostNeed,
  describePlayerPostNeed,
  getSquadPostPrices,
  leaveSquadPost,
  offerOpposition,
  skillLevelLabel,
  tierLabel,
  type SquadPostPrice,
} from '@/lib/squads';
import { formatEuros } from '@/lib/money/format';
import { supabase } from '@/lib/supabase';
import { useMyTeams } from '@/lib/use-my-teams';
import { useSquadPosts, type SquadPostWithDetails } from '@/lib/use-squad-posts';
import { ruleText } from '@/lib/rules';
import { useRules } from '@/lib/use-rules';

// Cancelling a matched opposition post is blocked from 30 minutes before
// kickoff onward — matches cancel_opposition_offer's server-side check
// (supabase/scores.sql).
const CANCEL_WINDOW_MS = 30 * 60 * 1000;

type View_ = 'players' | 'opposition';

/** A rule's minutes in words ("15 minutes", "1 hour"), as lib/rules'
 *  minutesText says them, in the app's language (P1b's cancel.* words). */
function minutesWords(n: number): string {
  return n > 0 && n % 60 === 0 ? tCount('cancel.hours', n / 60) : tCount('cancel.minutes', n);
}

/** One labelled fact on a post card — where, when, how many needed, how
 *  many spots are left. R5a: one grey pill per fact, its label and value. */
function Fact({ label, value, tone = 'ink' }: { label: string; value: string; tone?: TextTone }) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <View style={styles.fact} accessible accessibilityLabel={t('bookSearch.posts.fact', { label, value })}>
      <Text variant="caption" tone="inkMuted">
        {label}
      </Text>
      <Text variant="callout" tone={tone} tabular>
        {value}
      </Text>
    </View>
  );
}

/** R5a (the Community post card's look): a circle in front of the title,
 *  and the post's place and format as grey pills under it. */
function PostHead({
  post,
  icon,
  title,
  facts,
}: {
  post: SquadPostWithDetails;
  icon: 'person.crop.circle.badge.plus' | 'person.2.fill';
  title: ReactNode;
  facts: (string | null | undefined)[];
}) {
  const styles = useStyles();
  return (
    <View style={styles.cardHead}>
      <View style={styles.headRow}>
        <View testID={`squad-post-circle-${post.id}`} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <TintCircle icon={icon} tone="positive" />
        </View>
        <View style={styles.flex}>{title}</View>
      </View>
      <View testID={`squad-post-facts-${post.id}`}>
        <FactRow>
          {facts
            .filter((f): f is string => Boolean(f))
            .map((f, i) => (
              <FactPill key={`${i}-${f}`} label={f} wrap />
            ))}
        </FactRow>
      </View>
    </View>
  );
}

/** A neutral pill for a team's level or the payment mode. */
function Tag({ label }: { label: string }) {
  const styles = useStyles();
  return (
    <View style={styles.tag}>
      <Text variant="caption">{label}</Text>
    </View>
  );
}

/** S22 (b): the posting team's page, or none for a team that is gone
 *  ("Unknown team", from useSquadPosts, in the app's language), which stays text. */
function postTeamId(post: SquadPostWithDetails, unknownTeam: string): string | null {
  return post.team_name && post.team_name !== unknownTeam ? post.team_id : null;
}

function Quote({ text }: { text: string }) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <View style={styles.quote}>
      <Text variant="callout" tone="inkMuted">
        {t('bookSearch.quote', { text })}
      </Text>
    </View>
  );
}

function ErrorText({ children }: { children: string }) {
  return (
    <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
      {children}
    </Text>
  );
}

function PlayersPostCard({
  post,
  price,
  quote,
  onChanged,
}: {
  post: SquadPostWithDetails;
  /** The server's price per player; none while loading, on error or when
   *  the server has none for this post. */
  price?: SquadPostPrice;
  /** B4: a Booking v2 post's quote (booking_post_quotes); none for older posts. */
  quote?: BookingPostQuote;
  onChanged: () => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const spotsLeft = (post.players_needed ?? 0) - post.joined_count;
  const full = spotsLeft <= 0;

  async function leave() {
    setBusy(true);
    setError(null);
    const { error: leaveError } = await leaveSquadPost(post.id);
    setBusy(false);
    if (leaveError) setError(describeSquadError(leaveError));
    else onChanged();
  }

  const need = describePlayerPostNeed(post);

  return (
    <Card testID="players-post" style={styles.card}>
      <PostHead
        post={post}
        icon="person.crop.circle.badge.plus"
        title={<Text variant="headline">{post.venue_name}</Text>}
        facts={[post.venue_city ? cityLabel(post.venue_city) : t('bookSearch.unknownCity'), gameFormatLabel(post.format), post.level ? skillLevelLabel(post.level) : null]}
      />

      {need ? <Quote text={need} /> : null}

      <View style={styles.facts}>
        <Fact label={t('bookSearch.posts.when')} value={formatMatchWhen(post.scheduled_at)} />
        <Fact label={t('bookSearch.posts.needed')} value={String(post.players_needed ?? 0)} />
        <Fact
          label={full ? t('bookSearch.posts.status') : t('bookSearch.posts.spotsLeft')}
          value={full ? t('bookSearch.posts.full') : String(spotsLeft)}
          tone={full ? 'inkMuted' : 'ink'}
        />
        {price && !quote ? (
          <Fact label={t('bookSearch.posts.price')} value={t('bookSearch.posts.each', { price: formatEuros(price.share_cents) })} />
        ) : null}
      </View>

      {post.roster.length > 0 ? (
        <View testID={`squad-post-roster-${post.id}`} style={styles.roster}>
          {post.roster.map((player, index) => (
            <View key={player.profileId ?? `house-${index}`} style={styles.rosterRow}>
              {/* S22 (b): a player opens their profile; venue staff are text. */}
              <View style={styles.flex}>
                <PlayerNameLink
                  profileId={player.isHousePlayer ? null : player.profileId}
                  name={player.name}
                  variant="callout"
                  testID={player.profileId ? `squad-post-player-${player.profileId}` : undefined}
                />
              </View>
              {/* No tier when the server held back xp (across a block). */}
              {player.isHousePlayer || player.tier ? (
                <Text variant="caption" tone="inkMuted">
                  {player.isHousePlayer ? t('bookSearch.venueStaff') : tierLabel(player.tier ?? '')}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}

      {quote ? (
        <V2Actions post={post} quote={quote} onChanged={onChanged} />
      ) : (
        <>
          {error ? <ErrorText>{error}</ErrorText> : null}
          {post.joined_by_me ? (
            <Button label={t('bookSearch.posts.cancel')} variant="secondary" onPress={leave} loading={busy} />
          ) : (
            <Button
              label={full ? t('bookSearch.posts.full') : t('bookSearch.posts.joinAndPay')}
              onPress={() => router.push({ pathname: '/join-squad-post', params: { postId: post.id } })}
              disabled={full}
            />
          )}
        </>
      )}
    </Card>
  );
}

/** B4: a Booking v2 post's action (Join, Accept as opponent, Unpublish, View
 *  booking), priced by the server for its side. */
function V2Actions({ post, quote, onChanged }: { post: SquadPostWithDetails; quote: BookingPostQuote; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function unpublish() {
    setBusy(true);
    setError(null);
    const failed = await unpublishPost(post.id);
    setBusy(false);
    if (failed) setError(failed);
    else onChanged();
  }

  return (
    <PostActions
      kind={post.type}
      quote={quote}
      joinedByMe={post.joined_by_me}
      busy={busy}
      error={error}
      onUnpublish={unpublish}
      onJoin={() => router.push({ pathname: '/join-squad-post', params: { postId: post.id } })}
      onAccept={() => router.push({ pathname: '/opposition-invite', params: { postId: post.id } })}
      onView={() => {
        if (post.venue_booking_id) router.push({ pathname: '/booking/[id]', params: { id: post.venue_booking_id } });
      }}
    />
  );
}

/** B4: a Booking v2 opposition post: side B's price and "Accept as
 *  opponent", from the server. Its quote may still be loading. */
function V2OppositionPostCard({
  post,
  quote,
  onChanged,
}: {
  post: SquadPostWithDetails;
  quote?: BookingPostQuote;
  onChanged: () => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <Card testID="opposition-post" style={styles.card}>
      <PostHead
        post={post}
        icon="person.2.fill"
        title={
          post.team_name ? (
            <TeamNameLink teamId={postTeamId(post, t('bookSearch.unknownTeam'))} name={post.team_name} variant="headline" testID={`squad-post-team-${post.id}`} />
          ) : post.organiser_name ? (
            // Bug hunt 15 December, bug 7: the organiser, as Find a match
            // names him; the venue is the first pill (it was there twice).
            <PlayerNameLink profileId={post.posted_by} name={post.organiser_name} variant="headline" testID={`squad-post-organiser-${post.id}`} />
          ) : (
            <Text variant="headline">{post.venue_name}</Text>
          )
        }
        facts={[post.venue_name, post.venue_city ? cityLabel(post.venue_city) : t('bookSearch.unknownCity'), gameFormatLabel(post.format)]}
      />
      <View style={styles.facts}>
        <Fact label={t('bookSearch.posts.when')} value={formatMatchWhen(post.scheduled_at)} />
        <Fact label={t('bookSearch.posts.playersASide')} value={String(post.players_needed ?? 0)} />
      </View>
      {quote ? <V2Actions post={post} quote={quote} onChanged={onChanged} /> : <SkeletonText lines={1} />}
    </Card>
  );
}

function OppositionPostCard({ post, onChanged }: { post: SquadPostWithDetails; onChanged: () => void }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { user } = useAuth();
  const myTeams = useMyTeams();
  const { initPaymentSheet, presentPaymentSheet } = usePaymentSheet();
  const [offering, setOffering] = useState(false);
  const [teamId, setTeamId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const captainTeams =
    myTeams.status === 'ready'
      ? myTeams.teams.filter((m) => m.role === 'captain' && m.team.id !== post.team_id)
      : [];

  // Either side of a matched post — the original poster's team or the team
  // that offered — can cancel it, so this checks both, not just the one the
  // "Offer" form above cares about.
  const myCaptainTeamIds =
    myTeams.status === 'ready'
      ? new Set(myTeams.teams.filter((m) => m.role === 'captain').map((m) => m.team.id))
      : new Set<string>();
  const isMyMatch =
    post.status === 'matched' &&
    ((post.team_id ? myCaptainTeamIds.has(post.team_id) : false) ||
      (post.matched_team_id ? myCaptainTeamIds.has(post.matched_team_id) : false));
  const canCancel = isMyMatch && new Date(post.scheduled_at).getTime() - CANCEL_WINDOW_MS > Date.now();

  async function submitOffer() {
    if (!teamId || busy) return;
    setBusy(true);
    setError(null);

    const { error: offerError } = await offerOpposition(post.id, teamId);
    if (offerError) {
      setBusy(false);
      setError(describeSquadError(offerError));
      return;
    }

    if (!post.venue_booking_id || !user) {
      // No real booking behind this post (or, in practice, always signed in
      // to have gotten this far) — nothing to hold, the match itself is
      // already locked in by offer_opposition above.
      setBusy(false);
      setOffering(false);
      onChanged();
      return;
    }

    // On a Gipedo Pano booking, offer_opposition (migration
    // 20261113130016_pay_gipedo_review_fixes) creates one pending share:
    // this captain's hold, to place within 15 minutes. It's fetched fresh
    // here rather than trusted from client state, same reasoning as
    // join-squad-post.tsx. Other bookings give the offering captain no
    // share, so there is nothing to pay below.
    const { data: share, error: shareError } = await supabase
      .from('booking_payment_shares')
      .select('id')
      .eq('booking_id', post.venue_booking_id)
      .eq('profile_id', user.id)
      .maybeSingle();

    if (shareError) {
      setBusy(false);
      setError(shareError.message);
      return;
    }

    if (!share) {
      // Not a Gipedo Pano booking (or a free one): no hold to place; the
      // match is already on.
      setBusy(false);
      setOffering(false);
      onChanged();
      return;
    }

    // From here on, a failed or cancelled hold must not leave this match
    // "on": cancel_opposition_offer withdraws the offer, cancels this
    // captain's hold share, releases any payment it started and reopens the
    // post (gipedo_withdraw_offer).
    async function rollbackOffer() {
      await cancelOppositionOffer(post.id);
    }

    const { data: intent, error: intentError } = await createSharePayment(share.id);
    if (intentError || !intent?.clientSecret) {
      await rollbackOffer();
      setBusy(false);
      setError(intentError ? await describeFunctionError(intentError) : t('bookSearch.posts.paymentStartFailed'));
      return;
    }

    const { error: initError } = await initPaymentSheet({
      merchantDisplayName: 'Futty',
      ...walletPayOptions,
      paymentIntentClientSecret: intent.clientSecret,
    });
    if (initError) {
      await rollbackOffer();
      setBusy(false);
      setError(initError.message);
      return;
    }

    const { error: presentError } = await presentPaymentSheet();
    if (presentError) {
      await rollbackOffer();
      setBusy(false);
      if (presentError.code !== 'Canceled') setError(presentError.message);
      return;
    }

    setBusy(false);
    setOffering(false);
    onChanged();

    // Only now — the offering captain's own hold actually succeeded — tell
    // both rosters they're playing and owe their own share. Fire-and-forget:
    // a push failing here must never undo a match that already went
    // through.
    supabase.functions
      .invoke('notify-opposition-matched', { body: { postId: post.id, payerProfileId: user.id } })
      .catch(() => {});
  }

  async function cancelMatch() {
    setBusy(true);
    setError(null);
    const { error: cancelError } = await cancelOppositionOffer(post.id);
    setBusy(false);
    if (cancelError) setError(describeSquadError(cancelError));
    else onChanged();
  }

  const need = describeOppositionPostNeed(post);

  return (
    <Card testID="opposition-post" style={styles.card}>
      <PostHead
        post={post}
        icon="person.2.fill"
        title={
          <View style={styles.teamNameRow}>
            <TeamNameLink teamId={postTeamId(post, t('bookSearch.unknownTeam'))} name={post.team_name ?? ''} variant="headline" testID={`squad-post-team-${post.id}`} />
            {post.team_level ? <Tag label={tierLabel(post.team_level)} /> : null}
            {post.payment_mode === 'gipedo_pano' ? <Tag label={t('venueToday.paymentModes.gipedoPano')} /> : null}
          </View>
        }
        facts={[
          post.venue_name,
          post.venue_city ? cityLabel(post.venue_city) : t('bookSearch.unknownCity'),
          gameFormatLabel(post.format),
          post.level ? skillLevelLabel(post.level) : null,
        ]}
      />

      {need ? <Quote text={need} /> : null}

      <View style={styles.facts}>
        <Fact label={t('bookSearch.posts.where')} value={post.venue_name} />
        <Fact label={t('bookSearch.posts.when')} value={formatMatchWhen(post.scheduled_at)} />
        <Fact
          label={t('bookSearch.posts.status')}
          value={
            post.status === 'matched'
              ? post.matched_team_name
                ? t('bookSearch.posts.matchedVs', { team: post.matched_team_name })
                : t('bookSearch.posts.matched')
              : t('bookSearch.posts.open')
          }
          tone={post.status === 'matched' ? 'success' : 'ink'}
        />
      </View>

      {post.status === 'matched' ? (
        <>
          <Button
            label={t('bookSearch.posts.viewFixture')}
            variant="plain"
            onPress={() => router.push({ pathname: '/fixture-confirmed', params: { kind: 'squad', id: post.id } })}
          />
          {error ? <ErrorText>{error}</ErrorText> : null}
          {isMyMatch ? (
            canCancel ? (
              <Button label={t('bookSearch.posts.cancel')} variant="secondary" onPress={cancelMatch} loading={busy} />
            ) : (
              <Text variant="callout" tone="inkMuted">
                {t('bookSearch.squadErrors.too_late_to_cancel')}
              </Text>
            )
          ) : null}
        </>
      ) : offering ? (
        <>
          {captainTeams.length === 0 ? (
            <Text variant="callout" tone="inkMuted">
              {t('bookSearch.posts.captainFirst')}
            </Text>
          ) : (
            <View style={styles.wrapRow}>
              {captainTeams.map(({ team }) => (
                <Chip
                  key={team.id}
                  label={team.name}
                  selected={teamId === team.id}
                  onPress={() => setTeamId(team.id)}
                />
              ))}
            </View>
          )}
          {/* A3b-2b: head-to-head before accepting (05 section 3). */}
          {teamId && post.team_id ? (
            <TeamHeadToHead teamId={teamId} opponentTeamId={post.team_id} teamName={captainTeams.find((c) => c.team.id === teamId)?.team.name ?? t('bookSearch.posts.yourTeam')} opponentName={post.team_name ?? t('bookSearch.posts.them')} />
          ) : null}
          {post.payment_mode === 'gipedo_pano' ? (
            <View>
              <Text variant="callout" tone="inkMuted">
                {t('bookSearch.posts.gipedoLoserPays')}
              </Text>
              <Text variant="callout" tone="inkMuted">
                {t('bookSearch.posts.gipedoHolds')}
              </Text>
              <Text variant="callout" tone="inkMuted">
                {ruleText(
                  (r) => t('bookSearch.posts.holdWithin', { duration: minutesWords(r.payment_window_minutes) }),
                  t('bookSearch.posts.holdNow'),
                )}
              </Text>
            </View>
          ) : (
            <Text variant="callout" tone="inkMuted">
              {t('bookSearch.posts.split')}
            </Text>
          )}
          {error ? <ErrorText>{error}</ErrorText> : null}
          <View style={styles.wrapRow}>
            {captainTeams.length > 0 ? (
              <Button label={t('bookSearch.posts.offerAndPay')} onPress={submitOffer} disabled={!teamId} loading={busy} />
            ) : null}
            <Button label={t('bookSearch.posts.cancel')} variant="secondary" onPress={() => setOffering(false)} disabled={busy} />
          </View>
        </>
      ) : (
        <Button label={t('bookSearch.posts.offerToPlay')} onPress={() => setOffering(true)} />
      )}
    </Card>
  );
}

/** Each "Need players" post's price per player, from squad_post_prices. Null
 *  while loading, on error, and for the other view: cards then show no price. */
function usePlayerPostPrices(posts: SquadPostWithDetails[] | null): Map<string, SquadPostPrice> | null {
  const [prices, setPrices] = useState<Map<string, SquadPostPrice> | null>(null);
  const key = posts ? posts.map((p) => p.id).join(',') : null;

  useEffect(() => {
    setPrices(null);
    if (key === null) return;
    let current = true;
    getSquadPostPrices(key ? key.split(',') : []).then((result) => {
      if (current) setPrices(result);
    });
    return () => {
      current = false;
    };
  }, [key]);

  return prices;
}

/** B4: each Booking v2 post's quote (booking_post_quotes), for both views.
 *  Null while loading or on error: older posts' cards don't need it, and
 *  Booking v2 opposition posts wait for it. */
function useBookingPostQuotes(posts: SquadPostWithDetails[] | null): Map<string, BookingPostQuote> | null {
  const [quotes, setQuotes] = useState<Map<string, BookingPostQuote> | null>(null);
  // Refetched when a post fills, closes or is matched, not on every render.
  const key = posts ? posts.map((p) => `${p.id}:${p.status}:${p.joined_count}`).join(',') : null;

  useEffect(() => {
    setQuotes(null);
    if (key === null) return;
    let current = true;
    const ids = key ? key.split(',').map((k) => k.split(':')[0]) : [];
    getBookingPostQuotes(ids).then((result) => {
      if (current) setQuotes(result);
    });
    return () => {
      current = false;
    };
  }, [key]);

  return quotes;
}

/** B4: "Your games": publish or unpublish the games I captain. */
function YourGames({ kind, onChanged }: { kind: View_; onChanged: () => void }) {
  const load = useCallback(() => fetchPublishableBookings(), []);
  const { state, reload } = useLoad<PublishableBooking[]>('mine', load);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(bookingId: string, action: () => Promise<string | null>) {
    setBusyId(bookingId);
    setError(null);
    const failed = await action();
    setBusyId(null);
    if (failed) setError(failed);
    void reload();
    onChanged();
  }

  if (state.status !== 'ready') return null;
  return (
    <PublishGames
      kind={kind}
      games={state.data}
      busyId={busyId}
      error={error}
      onPublish={(bookingId) => void run(bookingId, () => publishBooking(bookingId, kind))}
      onUnpublish={(postId) => {
        const game = state.data.find((g) => g.players_post_id === postId || g.opposition_post_id === postId);
        void run(game?.booking_id ?? postId, () => unpublishPost(postId));
      }}
    />
  );
}

// S22 (b): one profile sheet for the screen's players.
export default function SquadPostsScreen() {
  return (
    <ProfileSheetHost>
      <SquadPosts />
    </ProfileSheetHost>
  );
}

function SquadPosts() {
  // Spec 13's rules for the numbers in this screen's text (P10): loads them
  // and re-renders when they arrive.
  const styles = useStyles();
  const { t } = useTranslation();
  useRules();
  const params = useLocalSearchParams<{ view?: string }>();
  const [view, setView] = useState<View_>(params.view === 'opposition' ? 'opposition' : 'players');
  const posts = useSquadPosts(view);
  const prices = usePlayerPostPrices(view === 'players' && posts.status === 'ready' ? posts.posts : null);
  const quotes = useBookingPostQuotes(posts.status === 'ready' ? posts.posts : null);
  const shown =
    posts.status === 'ready' ? posts.posts.filter((post) => isPostShown(quotes?.get(post.id) ?? null, post.joined_by_me)) : [];

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <Stack.Screen options={{ title: t('bookSearch.posts.title') }} />
      <ScrollView contentContainerStyle={styles.content}>
        <SegmentedControl
          options={[
            { value: 'players', label: t('venueToday.needPlayers.title') },
            { value: 'opposition', label: t('bookSearch.posts.needOpposition') },
          ]}
          value={view}
          onChange={setView}
          accessibilityLabel={t('bookSearch.posts.title')}
        />

        <YourGames kind={view} onChanged={posts.reload} />

        {posts.status === 'loading' ? (
          <Card testID="squads-skeleton">
            <SkeletonText lines={4} />
          </Card>
        ) : null}
        {posts.status === 'error' ? (
          <Banner
            tone="danger"
            message={t('bookSearch.posts.loadFailed')}
            action={{ label: t('ui.tryAgain'), onPress: posts.reload }}
          />
        ) : null}
        {posts.status === 'ready' && shown.length === 0 ? (
          <EmptyState
            icon="person.2.fill"
            message={t('bookSearch.noOpenGames')}
            action={{ label: t('home.actions.findMatch'), onPress: () => router.push({ pathname: '/squads', params: { view } }) }}
          />
        ) : null}

        {shown.map((post) =>
          view === 'players' ? (
            <PlayersPostCard
              key={post.id}
              post={post}
              price={prices?.get(post.id)}
              quote={quotes?.get(post.id)}
              onChanged={posts.reload}
            />
          ) : quotes?.get(post.id) || post.side ? (
            <V2OppositionPostCard key={post.id} post={post} quote={quotes?.get(post.id)} onChanged={posts.reload} />
          ) : (
            <OppositionPostCard key={post.id} post={post} onChanged={posts.reload} />
          )
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  content: { gap: space.md, padding: space.lg, paddingBottom: space.xxl },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  card: { gap: space.md },
  cardHead: { gap: space.sm },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  teamNameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  fact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.md,
    paddingVertical: space.xs + 2,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
  },
  tag: {
    borderRadius: radius.pill,
    borderWidth: hairline,
    borderColor: colors.border,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
  },
  quote: {
    borderLeftWidth: space.xs / 2,
    borderLeftColor: colors.border,
    paddingLeft: space.md,
    paddingVertical: space.xs,
  },
  roster: {
    gap: space.xs,
    borderTopWidth: hairline,
    borderTopColor: colors.border,
    paddingTop: space.sm,
  },
  rosterRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
}));
