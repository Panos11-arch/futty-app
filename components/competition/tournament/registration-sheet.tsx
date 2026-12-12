// S10A: a captain registers one of his teams (S20A) for a tournament, or
// changes its squad until the deadline: the team, its kit colour (the badge
// is the colour with its initials), and the squad from the team's players
// (starters plus up to the tournament's subs). S10B: the captain marks each
// picked player as a starter or a sub (Panos, 28 November): the first picked
// are starters, then subs; a tap on the role swaps it. The server checks
// every rule again (captain, deadline, squad size, starters, members, one
// squad per player). Make a team (Panos, 1 December) closes this sheet; the
// page opens New team once it has gone (onDismissed), and brings this sheet
// back with the new team picked (preferTeamId). T1 (Panos, 6 December): the
// captain registers with 1 up to the maximum and adds players until the
// deadline; the first picked are starters up to the format's number, then
// subs, and a sub only once the starters are full. While starters are
// missing, "{n} of {min} starters. Add players before {deadline}." A
// tournament without a deadline still needs the full starters. Premium to
// play (Panos, 7 December): every picked player needs Premium; the sheet
// names those who don't and Register waits for them (Anghelo's call), with Go
// Premium for a captain without it. The server refuses anyway
// (squad_not_premium).
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Dimensions, RefreshControl, ScrollView, View } from 'react-native';

import { kitLabel } from '@/components/community/new-team-sheet';
import { TeamBadge } from '@/components/match/team-badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { ListRow } from '@/components/ui/list-row';
import { SectionHeader } from '@/components/ui/section-header';
import { Sheet } from '@/components/ui/sheet';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { space, type KitColourName } from '@/constants/futty-theme';
import { avatarLook } from '@/lib/avatar';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import { useSquadNotPremium } from '@/lib/leagues';
import { registerTeam, setSquad, type Tournament } from '@/lib/match/tournament-api';
import { describeTournamentError } from '@/lib/match/tournament-errors';
import { roleChipLabel, roleLabel, rolesLine, squadRolesOk, startersShortLine } from '@/lib/tournament-entry';
import { getTeamRoster, KIT_COLOURS, teamKit, type RosterMember } from '@/lib/teams';
import { isPremiumPlayer } from '@/lib/premium';
import { makeStyles, useTheme } from '@/lib/theme';
import type { MyTeam } from '@/lib/use-my-teams';
import { useProfile } from '@/lib/use-profile';

export type RegistrationMode = 'register' | 'edit';

/** My captained teams that can still register (not deleted, not already in). */
export function teamsToRegister(myTeams: MyTeam[], tournament: Pick<Tournament, 'myTeams'>): MyTeam[] {
  const registered = new Set((tournament.myTeams ?? []).map((t) => t.teamId));
  return myTeams.filter((m) => m.role === 'captain' && !m.team.deleted_at && !registered.has(m.team.id));
}

type RosterState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; players: RosterMember[] };

export function RegistrationSheet({
  visible,
  mode,
  tournament,
  myTeams,
  onClose,
  onDone,
  onMakeTeam,
  onDismissed,
  preferTeamId,
}: {
  visible: boolean;
  mode: RegistrationMode;
  tournament: Tournament;
  myTeams: MyTeam[];
  onClose: () => void;
  /** Registered or saved: reload the page. */
  onDone: () => void;
  /** No team to register: S20A's new-team sheet. */
  onMakeTeam: () => void;
  /** Once the sheet has left the screen (the next sheet opens here). */
  onDismissed?: () => void;
  /** The team to pick on opening, when it can register (a team just made). */
  preferTeamId?: string | null;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const profile = useProfile();
  const editing = mode === 'edit' ? (tournament.myTeams ?? []).find((m) => m.isCaptain && m.canEditSquad) ?? null : null;
  const choices = useMemo(() => teamsToRegister(myTeams, tournament), [myTeams, tournament]);
  const [teamId, setTeamId] = useState<string | null>(null);
  const [kit, setKit] = useState<KitColourName>(KIT_COLOURS[0]);
  const [squad, setSquadIds] = useState<string[]>([]);
  const [subs, setSubs] = useState<string[]>([]);
  const [roster, setRoster] = useState<RosterState>({ status: 'loading' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const min = tournament.squadMin ?? 0;
  const max = tournament.squadMax ?? 0;
  // T1: 1 or more before the deadline; the full starters without one.
  const least = tournament.registrationDeadline ? 1 : min;

  const selectedTeam = editing ? null : choices.find((c) => c.team.id === teamId) ?? null;
  const activeTeamId = editing ? editing.teamId : selectedTeam?.team.id ?? null;
  const activeName = editing ? editing.teamName : selectedTeam?.team.name ?? '';

  // Premium to play: the picked players without Premium, checked on opening,
  // on coming back to the app and on pull to refresh.
  const notPremium = useSquadNotPremium(activeTeamId, visible);
  const [refreshing, setRefreshing] = useState(false);
  const needPremium = (notPremium.players ?? []).filter((p) => squad.includes(p.profileId));
  const goPremium = useRef(false);

  // Opening: the first team (or the team being edited), its kit, its squad.
  useEffect(() => {
    if (!visible) return;
    setError(null);
    if (editing) {
      const ids = editing.squad.map((p) => p.profileId);
      setSquadIds(ids);
      const marked = editing.squad.filter((p) => p.role === 'sub').map((p) => p.profileId);
      setSubs(editing.squad.some((p) => p.role) ? marked : ids.slice(min));
      return;
    }
    const first = choices.find((c) => c.team.id === preferTeamId) ?? choices[0] ?? null;
    setTeamId(first?.team.id ?? null);
    setKit(teamKit(first?.team ?? {}) ?? KIT_COLOURS[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  useEffect(() => {
    if (!visible || !activeTeamId) return;
    let live = true;
    setRoster({ status: 'loading' });
    void getTeamRoster(activeTeamId).then(({ data, error: rosterError }) => {
      if (!live) return;
      if (rosterError) {
        setRoster({ status: 'error' });
        return;
      }
      const players = (data ?? []) as RosterMember[];
      setRoster({ status: 'ready', players });
      if (!editing) {
        const ids = players.length <= max ? players.map((p) => p.profile_id) : [];
        setSquadIds(ids);
        setSubs(ids.slice(min));
      }
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, activeTeamId]);

  function pickTeam(id: string) {
    setTeamId(id);
    const team = choices.find((c) => c.team.id === id)?.team;
    setKit(teamKit(team ?? {}) ?? KIT_COLOURS[0]);
  }

  function toggle(profileId: string) {
    haptic.tap();
    if (squad.includes(profileId)) {
      const left = squad.filter((id) => id !== profileId);
      const leftSubs = subs.filter((id) => id !== profileId);
      setSquadIds(left);
      // A starter out: the first sub picked takes his place (T1: starters
      // first, then subs; my call).
      setSubs(subs.includes(profileId) ? leftSubs : left.filter((id) => leftSubs.includes(id)).slice(1));
      return;
    }
    setSquadIds([...squad, profileId]);
    // A starter while starters are missing, else a sub.
    if (squad.length - subs.length >= min) setSubs([...subs, profileId]);
  }

  function toggleRole(profileId: string) {
    haptic.tap();
    setSubs((s) => (s.includes(profileId) ? s.filter((id) => id !== profileId) : [...s, profileId]));
  }

  async function save() {
    if (!activeTeamId || busy) return;
    setBusy(true);
    setError(null);
    const { error: saveError } = editing
      ? await setSquad(tournament.id, activeTeamId, squad, subs)
      : await registerTeam(tournament.id, activeTeamId, kit, squad, subs);
    setBusy(false);
    if (saveError) {
      haptic.error();
      setError(describeTournamentError(saveError));
      return;
    }
    haptic.success();
    onDone();
    onClose();
  }

  const starters = squad.length - subs.length;
  const rolesOk = squadRolesOk(squad.length, subs.length, min);
  const sizeOk = squad.length >= least && squad.length <= max && rolesOk;
  // Only when the roles are right, so it never says "Add players" to fix a swap.
  // Bug hunt 12 Dec (bug 11): EFEK in UK time.
  const short = rolesOk ? startersShortLine(starters, min, tournament.registrationDeadline, tournament.efek === true) : null;

  function openPremium() {
    // The plans open once this sheet has gone (a screen can't open over it).
    goPremium.current = true;
    onClose();
  }

  function dismissed() {
    if (goPremium.current) {
      goPremium.current = false;
      router.push({ pathname: '/premium-plan', params: { plan: 'personal' } });
    }
    onDismissed?.();
  }

  function refresh() {
    setRefreshing(true);
    notPremium.recheck();
    setRefreshing(false);
  }

  if (!editing && choices.length === 0) {
    return (
      <Sheet visible={visible} onClose={onClose} onDismissed={onDismissed} title={t('leagues.register.title')}>
        <View style={styles.empty} testID="tournament-register-empty">
          <Text variant="body" tone="inkMuted">
            {t('leagues.register.noTeam')}
          </Text>
          <Button label={t('leagues.register.makeTeam')} onPress={onMakeTeam} testID="tournament-register-make-team" fullWidth />
        </View>
      </Sheet>
    );
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      onDismissed={dismissed}
      title={t(editing ? 'leagues.register.editTitle' : 'leagues.register.title')}
      primaryAction={{
        label: t(editing ? 'leagues.register.saveSquad' : 'leagues.register.register'),
        onPress: () => void save(),
        loading: busy,
        disabled: !sizeOk || !activeTeamId || needPremium.length > 0,
        testID: 'tournament-register-submit',
      }}>
      <View style={styles.preview}>
        <TeamBadge name={activeName || t('leagues.register.team')} kitColour={editing ? editing.kitColour : kit} size={space.xxl + space.lg} />
        <Text variant="headline">{activeName}</Text>
      </View>
      {!editing && choices.length > 1 ? (
        <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={t('leagues.register.team')}>
          {choices.map((c) => (
            <Chip
              key={c.team.id}
              label={c.team.name}
              selected={c.team.id === teamId}
              onPress={() => pickTeam(c.team.id)}
              testID={`tournament-register-team-${c.team.id}`}
            />
          ))}
        </View>
      ) : null}
      {!editing ? (
        <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={t('leagues.register.kit')}>
          {KIT_COLOURS.map((k) => (
            <Chip
              key={k}
              label={kitLabel(k)}
              selected={kit === k}
              onPress={() => setKit(k)}
              testID={`tournament-register-kit-${kitLabel(k).toLowerCase()}`}
            />
          ))}
        </View>
      ) : null}
      <SectionHeader title={t('leagues.register.squad', { size: squad.length, range: `${min}–${max}` })} />
      {short ? (
        <Text variant="callout" tone="inkMuted" testID="tournament-register-short">
          {short}
        </Text>
      ) : null}
      {squad.length > 0 && !rolesOk ? (
        <Text variant="callout" tone="danger" testID="tournament-register-roles">
          {rolesLine(starters, subs.length)}
        </Text>
      ) : null}
      {roster.status === 'loading' ? (
        <View testID="tournament-register-roster-skeleton">
          <SkeletonText lines={3} />
        </View>
      ) : roster.status === 'error' ? (
        <Text variant="callout" tone="danger">
          {t('leagues.register.playersFailed')}
        </Text>
      ) : (
        <ScrollView
          style={styles.list}
          nestedScrollEnabled
          testID="tournament-register-roster"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
          {roster.players.map((p) => {
            const name = p.full_name ?? p.username ?? t('leagues.register.player');
            const checked = squad.includes(p.profile_id);
            return (
              <ListRow
                key={p.profile_id}
                testID={`tournament-register-player-${p.profile_id}`}
                title={name}
                leading={{ avatar: { name, kit: avatarLook(p) } }}
                trailing={
                  checked ? (
                    <View style={styles.role}>
                      {/* The chip shows the short form («Αναπλ.», glossary); VoiceOver reads
                          the role in full («Αναπληρωματικός/ή») and can still change it. */}
                      <View
                        testID={`tournament-register-role-${p.profile_id}-voice`}
                        accessible
                        accessibilityRole="button"
                        accessibilityLabel={roleLabel(subs.includes(p.profile_id) ? 'sub' : 'starter')}
                        accessibilityState={{ selected: !subs.includes(p.profile_id), disabled: squad.length <= min }}
                        accessibilityActions={[{ name: 'activate' }]}
                        onAccessibilityAction={() => {
                          if (squad.length > min) toggleRole(p.profile_id);
                        }}>
                        <Chip
                          label={roleChipLabel(subs.includes(p.profile_id) ? 'sub' : 'starter')}
                          selected={!subs.includes(p.profile_id)}
                          // No sub while starters are missing (T1).
                          disabled={squad.length <= min}
                          onPress={() => toggleRole(p.profile_id)}
                          testID={`tournament-register-role-${p.profile_id}`}
                        />
                      </View>
                      <IconSymbol name="checkmark.circle.fill" size={space.xl} color={colors.ink} />
                    </View>
                  ) : null
                }
                onPress={() => toggle(p.profile_id)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked }}
                accessibilityLabel={name}
              />
            );
          })}
        </ScrollView>
      )}
      {needPremium.length > 0 ? (
        <View style={styles.needPremium} testID="tournament-register-need-premium">
          <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
            {t('premiumToPlay.needPremium', { names: needPremium.map((p) => p.name).join(', ') })}
          </Text>
          {isPremiumPlayer(profile) === false ? (
            <Button
              label={t('premiumToPlay.goPremium')}
              variant="secondary"
              onPress={openPremium}
              testID="tournament-register-go-premium"
              fullWidth
            />
          ) : null}
        </View>
      ) : null}
      {error ? (
        <Text variant="callout" tone="danger" accessibilityLiveRegion="polite" testID="tournament-register-error">
          {error}
        </Text>
      ) : null}
    </Sheet>
  );
}

const useStyles = makeStyles(() => ({
  preview: { alignItems: 'center', gap: space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  empty: { alignItems: 'center', gap: space.lg, paddingVertical: space.lg },
  list: { maxHeight: Dimensions.get('window').height / 3 },
  role: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  needPremium: { gap: space.sm },
}));
