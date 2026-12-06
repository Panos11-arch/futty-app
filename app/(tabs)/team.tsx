import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, View, type LayoutChangeEvent } from 'react-native';

import { AddPlayerRow } from '@/components/add-player-row';
import { suggestionScrollProps, useSuggestionScroll } from '@/components/booking/suggestion-scroll';
import { ProfileSheetHost, useOpenPlayer } from '@/components/friends/profile-sheet';
import { LookingForGamesSection } from '@/components/match/opponent/looking-for-games-section';
import { TeamBadge } from '@/components/match/team-badge';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { EmptyState } from '@/components/ui/empty-state';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { IconButton } from '@/components/ui/icon-button';
import { ListRow } from '@/components/ui/list-row';
import { SectionHeader } from '@/components/ui/section-header';
import { Sheet } from '@/components/ui/sheet';
import { SkeletonBlock, SkeletonText } from '@/components/ui/skeleton';
import type { StatRingTone } from '@/components/ui/stat-ring';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { space, type ColorName } from '@/constants/futty-theme';
import { useAuth } from '@/lib/auth';
import { haptic } from '@/lib/haptics';
import { teamHref } from '@/lib/messages';
import { makeStyles, useTheme } from '@/lib/theme';
import { TEAM_PREMIUM_ENABLED } from '@/lib/premium';
import {
  cancelTeamInvite,
  deleteTeam,
  describeTeamError,
  fetchPendingTeamInvites,
  getTeamRoster,
  hasTeamPremium,
  leaveTeam,
  passCaptaincy,
  PREMIUM_FORMAT_PRICES,
  removeTeamMember,
  type PendingTeamInvite,
  type RosterMember,
  type Team,
} from '@/lib/teams';
import { playHref } from '@/lib/play-segments';
import { useMyTeams } from '@/lib/use-my-teams';
import { useProfile } from '@/lib/use-profile';
import { avatarLook } from '@/lib/avatar';
import { keyboardScrollProps, useKeyboardInset } from '@/lib/keyboard';

type PremiumFormat = '9-a-side' | '11-a-side';

function roleLabel(role: string) {
  if (role === 'captain') return 'Captain';
  if (role === 'substitute') return 'Substitute';
  return 'Player';
}

/** R4c (Futty Redesign 2): a stat as a ring, not a tile; the wrapper speaks it as before. */
// Panos's phone check (4 December): Goals and XP showed a tiny number,
// because StatRing is a fixed circle that shrinks a long number to fit. This
// card draws its own rings in StatRing's look, all one size, set once for
// the widest number it can realistically show (XP 99999) at the current text
// size, so every number is the normal ring number and no ring changes size
// as a team's numbers grow. At 200% the card wraps to fewer rings per row.
const RING_TONES: Record<StatRingTone, ColorName> = { green: 'green', warning: 'ratingTop', info: 'info', neutral: 'border' };
const RING_MIN = 64;
const RING_STROKE = 3;
const WIDEST_NUMBER = '99999';

function ringSizeFor(numberWidth: number) {
  return Math.max(RING_MIN, Math.ceil(numberWidth + 2 * (RING_STROKE + space.xs)));
}

function StatTile({
  label,
  value,
  tone = 'neutral',
  size,
}: {
  label: string;
  value: string | number;
  tone?: StatRingTone;
  size: number;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View
      style={[styles.statTile, { width: size }]}
      accessible
      accessibilityLabel={`${label} ${value}`}
      testID={`team-stat-${label}`}>
      <View
        testID="stat-ring-circle"
        style={[styles.ring, { width: size, height: size, borderRadius: size / 2, borderColor: colors[RING_TONES[tone]] }]}>
        <Text variant="number" tabular testID={`team-stat-number-${label}`} style={styles.centred}>
          {String(value)}
        </Text>
      </View>
      <Text variant="caption" tone="inkMuted" style={styles.centred}>
        {label}
      </Text>
    </View>
  );
}

/** The card's rings, sized by a hidden "99999" measured at the current text size. */
function TeamStatRings({ team, winRate }: { team: Team; winRate: number | null }) {
  const styles = useStyles();
  const [numberWidth, setNumberWidth] = useState(0);
  const size = ringSizeFor(numberWidth);
  return (
    <View style={styles.statsGrid}>
      <Text
        variant="number"
        tabular
        testID="team-stats-probe"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        onLayout={(e) => setNumberWidth(e.nativeEvent.layout.width)}
        style={styles.probe}>
        {WIDEST_NUMBER}
      </Text>
      <StatTile label="Played" value={team.played} tone="info" size={size} />
      <StatTile label="Won" value={team.won} tone="green" size={size} />
      <StatTile label="Drawn" value={team.drawn} size={size} />
      <StatTile label="Lost" value={team.lost} size={size} />
      <StatTile label="Goals" value={team.goals} tone="info" size={size} />
      <StatTile label="XP" value={team.xp} tone="warning" size={size} />
      {winRate !== null ? <StatTile label="Win rate" value={`${winRate}%`} tone="green" size={size} /> : null}
    </View>
  );
}

/** premium_9aside/premium_11aside are only ever set by verify-team-purchase
 *  after a real Apple purchase (supabase/team-premium-payments.sql). "Buy"
 *  navigates to the same /premium-plan popup every other Premium entry
 *  point uses (account/premium.tsx, the League tab's "Buy Team Premium"
 *  prompts) — this row used to open its own separate useIAP purchase
 *  directly, which was a second, divergent path to the exact same purchase
 *  and the actual bug report: it meant this was the one place in the app
 *  that didn't show the plan/price/bullets confirmation screen before
 *  charging anything. There is now exactly one place that ever calls
 *  requestPurchase() for Team Premium — app/premium-plan.tsx. */
function TeamPremiumRow({ team, format }: { team: Team; format: PremiumFormat }) {
  const styles = useStyles();
  const enabled = hasTeamPremium(team, format);

  return (
    <ListRow
      variant="pill"
      leading={{ icon: 'crown.fill' }}
      title={`${format} — €${PREMIUM_FORMAT_PRICES[format]}/season`}
      trailing={
        enabled ? (
          <View style={styles.premiumActive}>
            <Text variant="callout" tone="success">
              Active
            </Text>
            {/* Team Premium is a one-time (non-consumable) purchase, so unlike
                a subscription there's no "cancel" for Apple to manage — the
                only way it ever comes off is a refund, which only Apple can
                approve. This just opens their own refund-request flow;
                apple-server-notifications already reacts correctly once/if
                Apple grants one (see supabase/team-premium-forfeit.sql). */}
            <Button
              label="Request a refund"
              variant="plain"
              onPress={() => Linking.openURL('https://reportaproblem.apple.com/')}
            />
          </View>
        ) : Platform.OS === 'ios' ? (
          <Button
            label="Buy"
            variant="secondary"
            onPress={() =>
              router.push({
                pathname: '/premium-plan',
                params: { plan: `team-${format}`, teamId: team.id },
              })
            }
          />
        ) : (
          <Text variant="callout" tone="inkMuted">
            iOS only for now
          </Text>
        )
      }
    />
  );
}

function TeamPremiumSection({ team }: { team: Team }) {
  const styles = useStyles();
  return (
    <View style={styles.section}>
      <SectionHeader title="Team Premium" />
      <Text variant="callout" tone="inkMuted">
        Needed for 9-a-side and 11-a-side leagues.
      </Text>
      <View style={styles.rows}>
        <TeamPremiumRow team={team} format="9-a-side" />
        <TeamPremiumRow team={team} format="11-a-side" />
      </View>
    </View>
  );
}

const memberName = (member: RosterMember) => member.full_name || member.username || 'Player';

/** S20A: the confirm sheet's button for leaving or deleting the team. */
const CONFIRM = {
  leave: { label: 'Leave team', testID: 'team-leave-confirm' },
  delete: { label: 'Delete team', testID: 'team-delete-confirm' },
} as const;

type PendingState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; invites: PendingTeamInvite[] };

/** S20A: the captain's open invites, each with Cancel. Hidden when there are none. */
function PendingInvites({ state, onRetry, onCancel }: {
  state: PendingState;
  onRetry: () => void;
  onCancel: (invite: PendingTeamInvite) => void;
}) {
  const styles = useStyles();
  const openPlayer = useOpenPlayer();
  if (state.status === 'loading' || (state.status === 'ready' && state.invites.length === 0)) return null;
  return (
    <View style={styles.section}>
      <SectionHeader title="Pending" />
      {state.status === 'error' ? (
        <View style={styles.inline}>
          <Text variant="callout" tone="danger">
            {state.message}
          </Text>
          <Button label="Try again" variant="plain" onPress={onRetry} testID="team-pending-retry" />
        </View>
      ) : (
        <View style={styles.rows}>
          {state.invites.map((invite) => (
            <View key={invite.invite_id}>
              <ListRow
                variant="pill"
                title={invite.name}
                leading={{ avatar: { name: invite.name } }}
                onPress={() => openPlayer(invite.profile_id)}
                testID={`team-invite-row-${invite.profile_id}`}
                trailing={
                  <IconButton
                    icon="xmark"
                    tone="inkMuted"
                    onPress={() => onCancel(invite)}
                    accessibilityLabel={`Cancel invite to ${invite.name}`}
                    testID={`team-invite-cancel-${invite.invite_id}`}
                  />
                }
              />
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

/** Panos, 6 December: the Add a player boxes scroll up with their names above
 *  the keyboard, and dragging the names keeps the keyboard and the list, as
 *  the booking page's boxes do (components/booking/suggestion-scroll.ts). */
type AddBoxes = {
  place: (key: string) => (e: LayoutChangeEvent) => void;
  showBox: (...keys: string[]) => void;
  leaveBox: () => void;
  setListOpen: (key: string, open: boolean) => void;
};

function TeamDetail({
  team,
  isCaptain,
  onTeamChanged,
  boxes,
}: {
  team: Team;
  isCaptain: boolean;
  onTeamChanged: () => void;
  boxes?: AddBoxes;
}) {
  const styles = useStyles();
  const openPlayer = useOpenPlayer();
  const myProfile = useProfile();
  const { user } = useAuth();
  const [roster, setRoster] = useState<RosterMember[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showRoster, setShowRoster] = useState(false);
  const [pending, setPending] = useState<PendingState>({ status: 'loading' });
  const [acting, setActing] = useState<RosterMember | null>(null);
  const [confirm, setConfirm] = useState<'leave' | 'delete' | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadRoster = useCallback(() => {
    setError(null);
    getTeamRoster(team.id).then(({ data, error: rosterError }) => {
      if (rosterError) setError(rosterError.message);
      else setRoster(data);
    });
  }, [team.id]);

  const loadPending = useCallback(() => {
    if (!isCaptain) return;
    setPending({ status: 'loading' });
    fetchPendingTeamInvites(team.id).then(
      (invites) => setPending({ status: 'ready', invites }),
      (e: Error) => setPending({ status: 'error', message: e.message }),
    );
  }, [team.id, isCaptain]);

  useEffect(() => {
    setRoster(null);
    setShowRoster(false);
    loadRoster();
  }, [team.id, loadRoster]);

  useEffect(() => {
    loadPending();
  }, [loadPending]);

  /** Runs a team action; on success refreshes, otherwise shows one line. */
  async function run(action: () => Promise<{ error: { message: string } | null }>, after: () => void) {
    if (busy) return;
    setBusy(true);
    setActionError(null);
    const { error: actionErr } = await action();
    setBusy(false);
    if (actionErr) {
      haptic.error();
      setActionError(describeTeamError(actionErr));
      return;
    }
    haptic.success();
    after();
  }

  function closeSheets() {
    setActing(null);
    setConfirm(null);
    setActionError(null);
  }

  const memberDone = () => {
    closeSheets();
    loadRoster();
    onTeamChanged();
  };

  async function cancelInvite(invite: PendingTeamInvite) {
    const { error: cancelError } = await cancelTeamInvite(invite.invite_id);
    if (cancelError) {
      haptic.error();
      setPending({ status: 'error', message: describeTeamError(cancelError) });
      return;
    }
    haptic.success();
    setPending((p) => (p.status === 'ready' ? { ...p, invites: p.invites.filter((i) => i.invite_id !== invite.invite_id) } : p));
  }

  const isLastMember = isCaptain && roster?.length === 1;

  const winRate = team.played > 0 ? Math.round((team.won / team.played) * 100) : null;
  const inviterUsername = myProfile.status === 'ready' ? myProfile.profile.username : null;

  // roster_size counts the captain as the first main-squad slot (teams.sql),
  // so "5 names" means the captain plus 4 more here, not 5 more.
  const mainCount = roster ? roster.filter((m) => m.role !== 'substitute').length : 0;
  const subCount = roster ? roster.filter((m) => m.role === 'substitute').length : 0;
  const mainRemaining = team.roster_size - mainCount;
  const subRemaining = team.substitute_slots - subCount;

  function memberAdded() {
    loadRoster();
    loadPending();
    onTeamChanged();
  }

  const setListOpen = boxes?.setListOpen;
  const addPlayerOpen = useCallback((open: boolean) => setListOpen?.('player', open), [setListOpen]);
  const addSubstituteOpen = useCallback((open: boolean) => setListOpen?.('substitute', open), [setListOpen]);

  return (
    <View style={styles.sections}>
      <Card style={styles.teamCard}>
        {/* S22: the badge and name open the team's public page. */}
        <Pressable
          testID="team-header-open"
          accessibilityRole="link"
          accessibilityLabel={`Open ${team.name}`}
          onPress={() => router.push(teamHref(team.id))}
          style={({ pressed }) => [styles.teamHeader, pressed && styles.pressed]}>
          <TeamBadge name={team.name} kitColour={team.kit_colour} size={space.xxl + space.lg} />
          <View style={styles.flex}>
            <Text variant="headline">{team.name}</Text>
            <StatusPill label={team.city ?? 'No city set'} size="sm" testID="team-city" />
          </View>
        </Pressable>

        <TeamStatRings team={team} winRate={winRate} />
      </Card>

      {isCaptain && TEAM_PREMIUM_ENABLED ? <TeamPremiumSection team={team} /> : null}

      {/* S20C: captain only; the server checks the captain too. */}
      {isCaptain ? <LookingForGamesSection teamId={team.id} /> : null}

      <View style={styles.section}>
        <SectionHeader
          title={`Roster (${team.roster_size} ${team.substitute_slots > 0 ? `+ ${team.substitute_slots} subs` : ''})`}
        />

        {error ? (
          <Banner
            tone="danger"
            message="Could not load roster."
            action={{ label: 'Try again', onPress: loadRoster }}
          />
        ) : null}
        {!roster && !error ? (
          <View testID="roster-skeleton">
            <SkeletonText lines={2} />
          </View>
        ) : null}

        {isCaptain && roster && (mainRemaining > 0 || subRemaining > 0) ? (
          <View onLayout={boxes?.place('add-card')}>
            <Card style={styles.section}>
              <AddPlayerRow
                teamId={team.id}
                teamName={team.name}
                inviterUsername={inviterUsername}
                role="player"
                remaining={mainRemaining}
                onAdded={memberAdded}
                onLayout={boxes?.place('add-player')}
                onShowBox={boxes ? () => boxes.showBox('detail', 'add-card', 'add-player') : undefined}
                onLeaveBox={boxes?.leaveBox}
                onListOpenChange={addPlayerOpen}
              />
              <AddPlayerRow
                teamId={team.id}
                teamName={team.name}
                inviterUsername={inviterUsername}
                role="substitute"
                remaining={subRemaining}
                onAdded={memberAdded}
                onLayout={boxes?.place('add-substitute')}
                onShowBox={boxes ? () => boxes.showBox('detail', 'add-card', 'add-substitute') : undefined}
                onLeaveBox={boxes?.leaveBox}
                onListOpenChange={addSubstituteOpen}
              />
            </Card>
          </View>
        ) : null}

        {roster ? (
          <Button
            label={showRoster ? 'Hide team' : 'View team'}
            variant="secondary"
            size="sm"
            onPress={() => setShowRoster((v) => !v)}
          />
        ) : null}

        {showRoster && roster ? (
          <View style={styles.rows}>
            {roster.map((member) => {
              const name = memberName(member);
              const canAct = isCaptain && member.profile_id !== user?.id;
              return (
                <View key={member.profile_id}>
                  <ListRow
                    variant="pill"
                    title={name}
                    leading={{ avatar: { name, kit: avatarLook(member) } }}
                    onPress={() => openPlayer(member.profile_id)}
                    accessibilityLabel={name}
                    testID={`team-roster-row-${member.profile_id}`}
                    trailing={
                      <View style={styles.inline}>
                        <StatusPill label={roleLabel(member.role)} size="sm" testID={`team-roster-role-${member.profile_id}`} />
                        {canAct ? (
                          <IconButton
                            icon="ellipsis"
                            accessibilityLabel={`Options for ${name}`}
                            onPress={() => setActing(member)}
                            testID={`team-member-actions-${member.profile_id}`}
                          />
                        ) : null}
                      </View>
                    }
                  />
                </View>
              );
            })}
          </View>
        ) : null}
      </View>

      {isCaptain ? <PendingInvites state={pending} onRetry={loadPending} onCancel={cancelInvite} /> : null}

      {roster ? (
        isLastMember ? (
          <Button label="Delete team" variant="destructive" onPress={() => setConfirm('delete')} testID="team-delete" />
        ) : (
          <Button label="Leave team" variant="secondary" onPress={() => setConfirm('leave')} testID="team-leave" />
        )
      ) : null}

      <Sheet visible={acting !== null} onClose={closeSheets} title={acting ? memberName(acting) : ''}>
        <View style={styles.sheetActions}>
          <Button
            label="Make captain"
            variant="secondary"
            loading={busy}
            disabled={busy}
            onPress={() => acting && run(() => passCaptaincy(team.id, acting.profile_id), memberDone)}
            testID="team-member-make-captain"
          />
          <Button
            label="Remove"
            variant="destructive"
            loading={busy}
            disabled={busy}
            onPress={() => acting && run(() => removeTeamMember(team.id, acting.profile_id), memberDone)}
            testID="team-member-remove"
          />
          {actionError ? (
            <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
              {actionError}
            </Text>
          ) : null}
        </View>
      </Sheet>

      <Sheet
        visible={confirm !== null}
        onClose={closeSheets}
        title={CONFIRM[confirm ?? 'leave'].label}
        primaryAction={{
          ...CONFIRM[confirm ?? 'leave'],
          loading: busy,
          onPress: () =>
            run(
              () => (confirm === 'delete' ? deleteTeam(team.id) : leaveTeam(team.id)),
              () => {
                closeSheets();
                onTeamChanged();
              },
            ),
        }}
        secondaryAction={{ label: 'Cancel' }}>
        <Text variant="callout" tone={actionError ? 'danger' : 'inkMuted'} accessibilityLiveRegion="polite">
          {actionError ?? team.name}
        </Text>
      </Sheet>
    </View>
  );
}

/** Your teams, shown in Play's Teams segment (app/(tabs)/play.tsx). Scrolls
 *  itself. `teamId` opens one team (app/account/activity/teams.tsx links to
 *  it) instead of whichever comes first. */
export function TeamContent({ teamId }: { teamId?: string }) {
  return (
    <ProfileSheetHost>
      <TeamContentInner teamId={teamId} />
    </ProfileSheetHost>
  );
}

/** S22: the team screen inside its profile sheet host. */
function TeamContentInner({ teamId }: { teamId?: string }) {
  const keyboardInset = useKeyboardInset();
  const styles = useStyles();
  const myTeams = useMyTeams();
  const [selectedId, setSelectedId] = useState<string | null>(teamId ?? null);

  // Play stays mounted, so a later link to another team arrives as a new prop.
  useEffect(() => {
    if (teamId) setSelectedId(teamId);
  }, [teamId]);

  const teams = myTeams.status === 'ready' ? myTeams.teams : [];
  const selected = teams.find((t) => t.team.id === selectedId) ?? teams[0] ?? null;

  const scroll = useSuggestionScroll();
  const [openLists, setOpenLists] = useState<Record<string, boolean>>({});
  const setListOpen = useCallback(
    (key: string, open: boolean) => setOpenLists((was) => (was[key] === open ? was : { ...was, [key]: open })),
    [],
  );
  const listOpen = Object.values(openLists).some(Boolean);
  const boxes: AddBoxes = { place: scroll.place, showBox: scroll.showBox, leaveBox: scroll.leaveBox, setListOpen };

  return (
    <ScrollView
      testID="team-content-scroll"
      ref={scroll.scrollRef}
      style={[styles.flex, { marginBottom: keyboardInset }]}
      contentContainerStyle={styles.content}
      {...suggestionScrollProps(listOpen)}
      {...keyboardScrollProps}>
      {myTeams.status === 'loading' ? (
        <Card testID="teams-skeleton" style={styles.teamCard}>
          <View style={styles.teamHeader}>
            <SkeletonBlock width={space.xxl + space.lg} height={space.xxl + space.lg} rounded="pill" />
            <View style={styles.flex}>
              <SkeletonText lines={2} />
            </View>
          </View>
          <SkeletonBlock width="100%" height={space.xxl * 2} />
        </Card>
      ) : null}

      {myTeams.status === 'error' ? (
        <Banner
          tone="danger"
          message="Could not load your teams."
          action={{ label: 'Try again', onPress: myTeams.reload }}
        />
      ) : null}

      {myTeams.status === 'ready' && teams.length === 0 ? (
        <EmptyState
          icon="person.2.fill"
          message="You’re not on a team yet."
          action={{ label: 'Browse leagues', onPress: () => router.push('/leagues') }}
        />
      ) : null}

      {teams.length > 1 ? (
        <View style={styles.wrapRow}>
          {teams.map(({ team }) => (
            <Chip
              key={team.id}
              label={team.name}
              selected={selected?.team.id === team.id}
              onPress={() => setSelectedId(team.id)}
            />
          ))}
        </View>
      ) : null}

      {selected ? (
        <View onLayout={scroll.place('detail')}>
          <TeamDetail
            team={selected.team}
            isCaptain={selected.role === 'captain'}
            onTeamChanged={myTeams.reload}
            boxes={boxes}
          />
        </View>
      ) : null}
    </ScrollView>
  );
}

/** /team is no longer a tab: it opens Play on Teams, keeping the team id. */
export default function TeamRoute() {
  const { teamId } = useLocalSearchParams<{ teamId?: string }>();
  return <Redirect href={playHref('teams', { teamId })} />;
}

const useStyles = makeStyles(({ colors }) => ({
  flex: { flex: 1 },
  // The last card clears the floating tab bar.
  content: { gap: space.md, padding: space.lg, paddingBottom: space.xxl * 2 },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  sections: { gap: space.xl },
  section: { gap: space.sm },
  teamCard: { gap: space.lg },
  teamHeader: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: MIN_TOUCH },
  pressed: { opacity: 0.7 },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-around', rowGap: space.md, columnGap: space.sm },
  statTile: { alignItems: 'center', gap: space.xs },
  ring: {
    borderWidth: RING_STROKE,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.xs,
  },
  centred: { textAlign: 'center' },
  // Drawn so it can be measured, never seen or read.
  probe: { position: 'absolute', opacity: 0, top: 0, left: 0 },
  rows: { gap: space.sm },
  premiumActive: { alignItems: 'flex-end' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  sheetActions: { gap: space.sm },
}));
