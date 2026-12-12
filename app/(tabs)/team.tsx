import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, View, type LayoutChangeEvent } from 'react-native';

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
import {
  cancelTeamInvite,
  deleteTeam,
  describeTeamError,
  fetchPendingTeamInvites,
  getTeamRoster,
  leaveTeam,
  passCaptaincy,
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
import { i18n, t, useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { cityLabel } from '@/lib/player-card';
import { useTeamSeasonStats } from '@/lib/match/use-stats';
import { formatLevel } from '@/lib/match/levels';
import { useTeamLevel } from '@/lib/match/use-team-level';
import { gameFormatLabel } from '@/lib/i18n/game-format';

/** "Captain", "Substitute" or "Player", in the player's language. */
function roleLabel(role: string) {
  if (role === 'captain') return t('profile.roles.captain');
  if (role === 'substitute') return t('profile.roles.substitute');
  return t('profile.roles.player');
}

/** R4c (Futty Redesign 2): a stat as a ring, not a tile; the wrapper speaks it as before. */
// Panos's phone check (4 December): Goals and XP showed a tiny number,
// because StatRing is a fixed circle that shrinks a long number to fit. This
// card draws its own rings in StatRing's look, all one size, set once for
// the widest number it can realistically show (99999 goals) at the current text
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
  word,
  value,
  tone = 'neutral',
  size,
}: {
  /** The stat's key in the words files. Its testIDs keep the English word ("team-stat-Played"). */
  word: string;
  value: string | number;
  tone?: StatRingTone;
  size: number;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const label = t(word);
  const id = i18n.t(word, { lng: 'en' });
  return (
    <View
      style={[styles.statTile, { width: size }]}
      accessible
      accessibilityLabel={t('stats.teams.team.statSpoken', { label, value })}
      testID={`team-stat-${id}`}>
      <View
        testID="stat-ring-circle"
        style={[styles.ring, { width: size, height: size, borderRadius: size / 2, borderColor: colors[RING_TONES[tone]] }]}>
        <Text variant="number" tabular testID={`team-stat-number-${id}`} style={styles.centred}>
          {String(value)}
        </Text>
      </View>
      <Text variant="caption" tone="inkMuted" style={styles.centred}>
        {label}
      </Text>
    </View>
  );
}

/**
 * The card's rings, sized by a hidden "99999" measured at the current text size.
 *
 * Android bug hunt 12 Dec (bug 6): the rings read the server's record for the
 * team's whole history (team_season_stats, the same as the team page), not
 * the old teams.played / won / goals counters, which only the friendly path
 * before the match system writes. Confirmed matches where a side is this
 * team count; a Bibs / Non-bibs pickup has no team, so it counts for the
 * players only. While loading each ring shows a dash in the same slot; an
 * error is one line with Try again.
 *
 * 12 December: a line under the rings says they count team matches only, and
 * the team level replaces the XP ring (match-record.md point 6). The level is
 * the server's team_level for the team's first saved format (Anghelo), one
 * decimal as player levels are, with the format and the Provisional pill
 * player levels use, each fact its own pill. Loading, an error or no saved
 * format: a dash in the same slot.
 */
function TeamStatRings({ team }: { team: Team }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [numberWidth, setNumberWidth] = useState(0);
  const size = ringSizeFor(numberWidth);
  const season = useTeamSeasonStats(team.id, ALL_TIME);
  const ready = season.status === 'ready';
  const stats = ready ? season.stats : null;
  const shown = (n: number | undefined) => (ready ? (n ?? 0) : DASH);
  const winRate = stats && stats.played > 0 ? Math.round((stats.won / stats.played) * 100) : null;
  return (
    <View style={styles.statsBlock}>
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
        <StatTile word="stats.teams.team.stats.played" value={shown(stats?.played)} tone="info" size={size} />
        <StatTile word="stats.teams.team.stats.won" value={shown(stats?.won)} tone="green" size={size} />
        <StatTile word="stats.teams.team.stats.drawn" value={shown(stats?.drawn)} size={size} />
        <StatTile word="stats.teams.team.stats.lost" value={shown(stats?.lost)} size={size} />
        <StatTile word="profile.stats.goals" value={shown(stats?.goals_for)} tone="info" size={size} />
        {winRate !== null ? (
          <StatTile word="profile.stats.winRate" value={t('stats.teams.team.percent', { value: winRate })} tone="green" size={size} />
        ) : null}
      </View>
      <Text variant="caption" tone="inkMuted" style={styles.centred} testID="team-stats-team-only">
        {t('stats.teams.team.stats.teamOnly')}
      </Text>
      <TeamLevelRow teamId={team.id} />
      {season.status === 'error' ? (
        <View testID="team-stats-error">
          <Banner tone="danger" message={t('stats.rankings.season.loadFailed')} action={{ label: t('ui.tryAgain'), onPress: season.reload }} />
        </View>
      ) : null}
    </View>
  );
}

/** The team's level, its format and Provisional (12 December). */
function TeamLevelRow({ teamId }: { teamId: string }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { state } = useTeamLevel(teamId);
  const level = state.status === 'ready' ? state : null;
  const shown = level?.level != null ? formatLevel(level.level) : DASH;
  return (
    <View style={styles.levelRow}>
      <Text variant="headline" testID="team-level">
        {t('profile.level', { level: shown })}
      </Text>
      {level?.format ? <StatusPill label={gameFormatLabel(level.format)} tone="neutral" size="sm" testID="team-level-format" /> : null}
      {level?.level != null && level.provisional ? (
        <StatusPill label={t('stats.teams.level.provisional')} tone="neutral" size="sm" testID="team-level-provisional" />
      ) : null}
    </View>
  );
}

/** The whole history, as the team page's "All" (bug hunt 12 Dec, bug 6). */
const ALL_TIME = { kind: 'all' } as const;
const DASH = '–';

const memberName = (member: RosterMember) => member.full_name || member.username || t('match.player');

/** S20A: the confirm sheet's button for leaving or deleting the team (words read when shown). */
const CONFIRM = {
  leave: { labelKey: 'stats.teams.team.leave', testID: 'team-leave-confirm' },
  delete: { labelKey: 'stats.teams.team.delete', testID: 'team-delete-confirm' },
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
  useTranslation();
  if (state.status === 'loading' || (state.status === 'ready' && state.invites.length === 0)) return null;
  return (
    <View style={styles.section}>
      <SectionHeader title={t('ui.status.pending')} />
      {state.status === 'error' ? (
        <View style={styles.inline}>
          <Text variant="callout" tone="danger">
            {state.message}
          </Text>
          <Button label={t('ui.tryAgain')} variant="plain" onPress={onRetry} testID="team-pending-retry" />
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
                    accessibilityLabel={t('stats.teams.team.cancelInvite', { name: invite.name })}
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
  useTranslation();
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
          accessibilityLabel={t('stats.teams.team.open', { name: team.name })}
          onPress={() => router.push(teamHref(team.id))}
          style={({ pressed }) => [styles.teamHeader, pressed && styles.pressed]}>
          <TeamBadge name={team.name} kitColour={team.kit_colour} size={space.xxl + space.lg} />
          <View style={styles.flex}>
            <Text variant="headline">{team.name}</Text>
            <StatusPill label={team.city ? cityLabel(team.city) : t('stats.teams.team.noCity')} size="sm" testID="team-city" />
          </View>
        </Pressable>

        <TeamStatRings team={team} />
      </Card>

      {/* S20C: captain only; the server checks the captain too. */}
      {isCaptain ? <LookingForGamesSection teamId={team.id} /> : null}

      <View style={styles.section}>
        <SectionHeader
          title={
            team.substitute_slots > 0
              ? tCount('stats.teams.team.rosterSubs', team.substitute_slots, { size: team.roster_size })
              : t('stats.teams.team.roster', { size: team.roster_size })
          }
        />

        {error ? (
          <Banner
            tone="danger"
            message={t('stats.teams.team.rosterError')}
            action={{ label: t('ui.tryAgain'), onPress: loadRoster }}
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
            label={showRoster ? t('stats.teams.team.hideTeam') : t('stats.teams.team.viewTeam')}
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
                            accessibilityLabel={t('stats.teams.team.options', { name })}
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
          <Button label={t('stats.teams.team.delete')} variant="destructive" onPress={() => setConfirm('delete')} testID="team-delete" />
        ) : (
          <Button label={t('stats.teams.team.leave')} variant="secondary" onPress={() => setConfirm('leave')} testID="team-leave" />
        )
      ) : null}

      <Sheet visible={acting !== null} onClose={closeSheets} title={acting ? memberName(acting) : ''}>
        <View style={styles.sheetActions}>
          <Button
            label={t('stats.teams.team.makeCaptain')}
            variant="secondary"
            loading={busy}
            disabled={busy}
            onPress={() => acting && run(() => passCaptaincy(team.id, acting.profile_id), memberDone)}
            testID="team-member-make-captain"
          />
          <Button
            label={t('stats.teams.team.remove')}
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
        title={t(CONFIRM[confirm ?? 'leave'].labelKey)}
        primaryAction={{
          label: t(CONFIRM[confirm ?? 'leave'].labelKey),
          testID: CONFIRM[confirm ?? 'leave'].testID,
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
        secondaryAction={{ label: t('match.cancel') }}>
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
  useTranslation();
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
          message={t('stats.teams.team.teamsError')}
          action={{ label: t('ui.tryAgain'), onPress: myTeams.reload }}
        />
      ) : null}

      {myTeams.status === 'ready' && teams.length === 0 ? (
        <EmptyState
          icon="person.2.fill"
          message={t('stats.teams.team.noTeam')}
          action={{ label: t('stats.teams.team.browseLeagues'), onPress: () => router.push('/leagues') }}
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
  statsBlock: { gap: space.md },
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
  levelRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: space.sm, minHeight: MIN_TOUCH },
  rows: { gap: space.sm },
  inline: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  sheetActions: { gap: space.sm },
}));
