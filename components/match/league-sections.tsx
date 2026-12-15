// The league join flow, moved unchanged from the old Play → Leagues screen
// (app/(tabs)/leagues.tsx before S9). S10's competition page shows it on its
// season card while sign-up is open; its standings now come from the server
// (get_competition_standings, components/competition/standings-tab.tsx).
// R4e (Panos, 4 December): Register new team opens a sheet: Team name first,
// your own teams that can join this league suggested under it, and "This
// team name already exists." from the live check (a name exists once in all
// of Futty). Seasons start by themselves when sign-up fills; there is no
// Start season button.
// Team name is not focused on open (Panos, 5 December): the keyboard opening
// while the sheet slid in left the sheet off screen behind the scrim. The
// keyboard opens when Team name is tapped, once the sheet is in place.
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';

import { AddPlayerRow } from '@/components/add-player-row';
import { FactPill } from '@/components/booking/booking-pills';
import { suggestionScrollProps } from '@/components/booking/suggestion-scroll';
import { Chip } from '@/components/chip';
import { TeamNameLink } from '@/components/match/name-links';
import { TeamBadge } from '@/components/match/team-badge';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ListRow } from '@/components/ui/list-row';
import { Sheet } from '@/components/ui/sheet';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import { controlSize, hairline, radius, space } from '@/constants/futty-theme';
import { cityLabel } from '@/lib/city-label';
import { useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { gameFormatLabel } from '@/lib/i18n/game-format';
import { describeLeagueError } from '@/lib/league-errors';
import { leagueFormatOpen, registerTeamForLeague, useSquadNotPremium, type League } from '@/lib/leagues';
import { ISLAND_WIDE, normaliseScope } from '@/lib/match/league-directory';
import { isPremiumPlayer } from '@/lib/premium';
import { supabase } from '@/lib/supabase';
import {
  createTeam,
  getTeamRoster,
  ROSTER_SIZE_PRESETS,
  teamNameTaken,
  useTeamNameCheck,
  type RosterMember,
  type Team,
} from '@/lib/teams';
import { makeStyles, useTheme } from '@/lib/theme';
import { useLeagueTeams } from '@/lib/use-league-teams';
import { useMyTeams, type MyTeam } from '@/lib/use-my-teams';
import { useProfile } from '@/lib/use-profile';
import { useRules } from '@/lib/use-rules';

const CITIES = ['Nicosia', 'Limassol', 'Larnaca', 'Paphos'];

function ErrorText({ children }: { children: string }) {
  return (
    <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
      {children}
    </Text>
  );
}

function Note({ children }: { children: string }) {
  return (
    <Text variant="callout" tone="inkMuted">
      {children}
    </Text>
  );
}

/** The server's team_name_key, letter for letter (the migration
 *  match_team_names_and_seasons has the same two tables): accents and final
 *  sigma first, then Greek letters that look like Latin ones. */
export const TEAM_NAME_ACCENTS: readonly [string, string] = [
  'άέήίόύώΐΰϊϋΆΈΉΊΌΎΏΪΫàáâäãåèéêëìíîïòóôöõùúûüñçς',
  'αεηιουωιυιυαεηιουωιυaaaaaaeeeeiiiiooooouuuuncσ',
];
export const TEAM_NAME_LOOKALIKES: readonly [string, string] = ['αβεζηικμνορτυχ', 'abezhikmnoptyx'];

function translate(text: string, [from, to]: readonly [string, string]) {
  return Array.from(text, (c) => {
    const i = from.indexOf(c);
    return i < 0 ? c : to[i];
  }).join('');
}

/** Team names compared as the server does (team_name_key): white space runs
 *  as one space, trimmed, lower case; Greek and Latin accents dropped, final
 *  sigma as sigma; then Greek look-alike letters as Latin ("ΑΕΚ" = "AEK"). */
export function teamNameKey(name: string) {
  const lower = name.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
  return translate(translate(lower, TEAM_NAME_ACCENTS), TEAM_NAME_LOOKALIKES);
}

/** At most this many of your teams under Team name. */
const MAX_SUGGESTIONS = 5;

/** R4e: your own teams (as captain) whose name contains what you typed,
 *  names that start with it first, at most 5. Pass the teams that can join
 *  this league (eligibleTeams). */
export function suggestOwnTeams(teams: MyTeam[], typed: string): Team[] {
  const key = teamNameKey(typed);
  if (!key) return [];
  const hits = teams.filter(({ team, role }) => role === 'captain' && teamNameKey(team.name).includes(key)).map(({ team }) => team);
  const startsWith = hits.filter((t) => teamNameKey(t.name).startsWith(key));
  const rest = hits.filter((t) => !teamNameKey(t.name).startsWith(key));
  return [...startsWith, ...rest].slice(0, MAX_SUGGESTIONS);
}

/** Above this headline size (points, after the phone's text size) a
 *  suggestion's button goes under its name instead of beside it. */
const SIDE_BY_SIDE_HEADLINE = 26;

/** Panos, 6 December: the just-created card's Add a player boxes scroll up
 *  with their names above the keyboard, and dragging the names keeps the
 *  keyboard and the list, as the Team tab's do since PR 377 (the screen's
 *  ScrollView owns the scroll: components/booking/suggestion-scroll.ts). Keys
 *  given to showBox are the card's, from the outside in; the screen adds its own. */
export type JoinBoxes = {
  place: (key: string) => (e: LayoutChangeEvent) => void;
  showBox: (...keys: string[]) => void;
  leaveBox: () => void;
  setListOpen: (key: string, open: boolean) => void;
};

/**
 * Registers a team for a league — the one place team creation happens now,
 * rather than as a standalone "Team" feature. Lets the captain pick any of
 * their existing teams not already in this league, or create a new one and
 * populate its roster right here before finishing.
 */
function JoinLeagueControl({
  leagueId,
  format,
  joinLabel,
  registeredTeamIds,
  defaultCity,
  onJoined,
  boxes,
  refreshRound = 0,
}: {
  leagueId: string;
  format: string;
  joinLabel: string;
  registeredTeamIds: Set<string>;
  defaultCity?: string;
  onJoined: () => void;
  boxes?: JoinBoxes;
  /** Goes up on the screen's pull to refresh (Premium is checked again). */
  refreshRound?: number;
}) {
  const styles = useStyles();
  const { type } = useTheme();
  const { t } = useTranslation();
  const myTeams = useMyTeams();
  const myProfile = useProfile();
  // 9-a-side and 11-a-side open by a server rule (app_rules), not a constant.
  const rulesState = useRules().state;
  const rules = rulesState.status === 'ready' ? rulesState.rules : null;

  // '7-a-side' -> 7. Not a real database constraint (roster_size is just a
  // number a team is created with), but it's the same mapping the roster
  // size presets below use — matching a team to a format by its size keeps
  // an existing 11-a-side team from cluttering the 5-a-side join list as if
  // it were a real option, which was crowding out "Register a new team".
  const expectedRosterSize = Number(format.split('-')[0]) || null;

  const { fontScale } = useWindowDimensions();
  const stacked = type.headline.fontSize * fontScale > SIDE_BY_SIDE_HEADLINE;
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const nameCheck = useTeamNameCheck(name);
  // create_team said team_name_taken for this name (until it changes).
  const [takenByServer, setTakenByServer] = useState<string | null>(null);
  // What opens once the sheet has left the screen (iOS shows one Modal at a time).
  const [afterSheet, setAfterSheet] = useState<(() => void) | null>(null);
  const [city, setCity] = useState(defaultCity ?? CITIES[0]);
  const [rosterSize, setRosterSize] = useState(expectedRosterSize ?? ROSTER_SIZE_PRESETS[3]);
  const [subSlots, setSubSlots] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A team you're actively filling the roster for — either just created, or
  // an existing-but-incomplete team resumed via "Finish register" below.
  const [justCreated, setJustCreated] = useState<Team | null>(null);
  const [justCreatedRoster, setJustCreatedRoster] = useState<RosterMember[] | null>(null);

  const loadJustCreatedRoster = useCallback((teamId: string) => {
    getTeamRoster(teamId).then(({ data }) => setJustCreatedRoster(data ?? []));
  }, []);

  useEffect(() => {
    if (!justCreated) {
      setJustCreatedRoster(null);
      return;
    }
    loadJustCreatedRoster(justCreated.id);
  }, [justCreated?.id, loadJustCreatedRoster]);

  // Premium to play (Panos, 7 December): the members without Premium, checked
  // when the card opens, on coming back to the app, when a player is added
  // and on pull to refresh; Register waits for them (Anghelo's call).
  const notPremium = useSquadNotPremium(justCreated?.id ?? null, justCreated !== null);
  const recheckPremium = notPremium.recheck;
  useEffect(() => {
    if (refreshRound > 0) recheckPremium();
  }, [refreshRound, recheckPremium]);

  const setListOpen = boxes?.setListOpen;
  const addPlayerOpen = useCallback((open: boolean) => setListOpen?.('player', open), [setListOpen]);
  const addSubstituteOpen = useCallback((open: boolean) => setListOpen?.('substitute', open), [setListOpen]);
  // (my call) AddPlayerRow reports its list opening and closing, not going
  // away: once the card closes (Register, Finish later), its lists are closed,
  // so a drag closes the keyboard again.
  const cardOpen = justCreated !== null;
  useEffect(() => {
    if (cardOpen) return;
    setListOpen?.('player', false);
    setListOpen?.('substitute', false);
  }, [cardOpen, setListOpen]);

  if (myTeams.status === 'loading') return <SkeletonText lines={2} />;
  if (myTeams.status === 'error') {
    return (
      <Banner
        tone="danger"
        message={t('leagues.join.loadTeams')}
        action={{ label: t('ui.tryAgain'), onPress: myTeams.reload }}
      />
    );
  }

  const inviterUsername = myProfile.status === 'ready' ? myProfile.profile.username : null;
  const eligibleTeams = myTeams.teams.filter(
    ({ team }) =>
      !registeredTeamIds.has(team.id) &&
      (expectedRosterSize === null || team.roster_size === expectedRosterSize)
  );

  // One team per captain per league — enforced again server-side
  // (already_have_team_in_league), this just avoids offering an action
  // that would only bounce back as an error.
  const alreadyHaveTeamHere = myTeams.teams.some(
    ({ team, role }) => role === 'captain' && registeredTeamIds.has(team.id)
  );

  if (alreadyHaveTeamHere && !justCreated) {
    return <Note>{t('leagues.join.alreadyIn')}</Note>;
  }

  // 9-a-side and 11-a-side: "coming soon" until a founder opens them
  // (app_rules; Panos, 7 December). The server refuses them too.
  if (!leagueFormatOpen(format, rules)) {
    return <Note>{t('premiumToPlay.comingSoon', { format: gameFormatLabel(format) })}</Note>;
  }

  if (justCreated) {
    // roster_size counts the captain as the first main-squad slot
    // (teams.sql), and the fetched roster already includes that row, so no
    // manual "-1" is needed here the way a session-only added-count would.
    const mainCount = justCreatedRoster ? justCreatedRoster.filter((m) => m.role !== 'substitute').length : 0;
    const subCount = justCreatedRoster ? justCreatedRoster.filter((m) => m.role === 'substitute').length : 0;
    const mainRemaining = justCreated.roster_size - mainCount;
    const subRemaining = justCreated.substitute_slots - subCount;
    const rosterReady = justCreatedRoster !== null && mainRemaining <= 0;
    const needPremium = notPremium.players ?? [];
    const canRegister = rosterReady && needPremium.length === 0;

    const justCreatedId = justCreated.id;
    function onMemberAdded() {
      loadJustCreatedRoster(justCreatedId);
      recheckPremium();
    }

    async function finishRegistration() {
      if (!justCreated || !canRegister || busy) return;
      setBusy(true);
      setError(null);

      const { error: joinError } = await registerTeamForLeague(leagueId, justCreated.id);
      setBusy(false);

      if (joinError) {
        setError(describeLeagueError(joinError));
        return;
      }

      setJustCreated(null);
      setCreating(false);
      onJoined();
    }

    return (
      <View onLayout={boxes?.place('add-card')} testID="register-team-roster">
        <Card style={styles.section}>
          <Note>
            {!justCreatedRoster
              ? t('leagues.join.loadingRoster')
              : !rosterReady
                ? tCount('leagues.join.moreNeeded', mainRemaining)
                : t('leagues.join.squadReady')}
          </Note>

          {needPremium.length > 0 ? (
            <View style={styles.section} testID="register-team-need-premium">
              <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
                {t('premiumToPlay.needPremium', { names: needPremium.map((p) => p.name).join(', ') })}
              </Text>
              {isPremiumPlayer(myProfile) === false ? (
                <Button
                  label={t('premiumToPlay.goPremium')}
                  variant="secondary"
                  onPress={() => router.push({ pathname: '/premium-plan', params: { plan: 'personal' } })}
                  disabled={busy}
                  testID="register-team-go-premium"
                />
              ) : null}
            </View>
          ) : null}

          {justCreatedRoster ? (
            <>
              <AddPlayerRow
                teamId={justCreated.id}
                teamName={justCreated.name}
                inviterUsername={inviterUsername}
                role="player"
                remaining={mainRemaining}
                onAdded={onMemberAdded}
                onLayout={boxes?.place('add-player')}
                onShowBox={boxes ? () => boxes.showBox('add-card', 'add-player') : undefined}
                onLeaveBox={boxes?.leaveBox}
                onListOpenChange={addPlayerOpen}
              />
              <AddPlayerRow
                teamId={justCreated.id}
                teamName={justCreated.name}
                inviterUsername={inviterUsername}
                role="substitute"
                remaining={subRemaining}
                onAdded={onMemberAdded}
                onLayout={boxes?.place('add-substitute')}
                onShowBox={boxes ? () => boxes.showBox('add-card', 'add-substitute') : undefined}
                onLeaveBox={boxes?.leaveBox}
                onListOpenChange={addSubstituteOpen}
              />
            </>
          ) : (
            <SkeletonText lines={2} />
          )}

          {error ? <ErrorText>{error}</ErrorText> : null}

          <Button label={joinLabel} fullWidth onPress={finishRegistration} disabled={!canRegister} loading={busy} />
          <Button
            label={t('leagues.join.finishLater')}
            variant="secondary"
            fullWidth
            onPress={() => {
              setJustCreated(null);
              setCreating(false);
              myTeams.reload();
            }}
            disabled={busy}
          />
        </Card>
      </View>
    );
  }

  const nameTaken = nameCheck?.taken === true || (takenByServer !== null && takenByServer === name.trim());
  const suggestions = suggestOwnTeams(eligibleTeams, name);

  function closeSheet(then?: () => void) {
    if (then) setAfterSheet(() => then);
    setCreating(false);
  }

  function sheetGone() {
    const next = afterSheet;
    setAfterSheet(null);
    setName('');
    setTakenByServer(null);
    setError(null);
    next?.();
  }

  /** The same step as "Finish register". */
  function pickTeam(team: Team) {
    setJustCreated(team);
  }

  async function createTeamOnly() {
    if (!name.trim() || nameTaken || busy) return;
    setBusy(true);
    setError(null);

    const typed = name.trim();
    const { data: team, error: createError } = await createTeam(typed, city, rosterSize, subSlots);
    setBusy(false);

    if (createError || !team) {
      if (createError?.message === 'team_name_taken') setTakenByServer(typed);
      else setError(describeLeagueError(createError!));
      return;
    }

    myTeams.reload();
    closeSheet(() => setJustCreated(team as unknown as Team));
  }

  return (
    <View style={styles.section}>
      <Button label={t('leagues.join.registerNew')} onPress={() => setCreating(true)} disabled={busy} />

      {error && !creating ? <ErrorText>{error}</ErrorText> : null}

      {/* Every row here is one of the CURRENT user's own teams not yet in
       *  this league — i.e. an incomplete registration by definition, so
       *  "Finish register" is the one action every row needs (it opens the
       *  same roster/register screen either way: still filling the roster,
       *  or already full and ready to hit Register). No separate "Join" —
       *  it duplicated this with a button that just bounced back with
       *  roster_incomplete for anything not already full. */}
      {eligibleTeams.length > 0 ? (
        <Card padded={false}>
          {eligibleTeams.map(({ team }) => (
            <ListRow
              key={team.id}
              title={team.name}
              trailing={
                <Button label={t('leagues.join.finishRegister')} variant="secondary" onPress={() => setJustCreated(team)} disabled={busy} />
              }
            />
          ))}
        </Card>
      ) : null}

      <Sheet
        visible={creating}
        onClose={() => closeSheet()}
        onDismissed={sheetGone}
        title={t('leagues.join.registerNew')}
        closeOnSwipe="handle"
        primaryAction={{
          label: t('leagues.join.createTeam'),
          onPress: createTeamOnly,
          loading: busy,
          disabled: !name.trim() || nameTaken,
          testID: 'register-team-create',
        }}
        secondaryAction={{ label: t('leagues.join.cancel'), disabled: busy, testID: 'register-team-cancel' }}>
        <ScrollView {...suggestionScrollProps(suggestions.length > 0)} contentContainerStyle={styles.sheetContent}>
          <TextField
            testID="register-team-name"
            label={t('leagues.join.teamName')}
            value={name}
            onChangeText={(text) => {
              setName(text);
              setError(null);
            }}
            placeholder={t('leagues.join.teamName')}
            editable={!busy}
            maxLength={40}
            error={nameTaken ? teamNameTaken() : undefined}
          />

          {suggestions.length > 0 ? (
            <View style={styles.suggestions} accessibilityLabel={t('leagues.join.yourTeams')}>
              {suggestions.map((team) => {
                const action = t('leagues.join.finishRegister');
                return (
                  <View
                    key={team.id}
                    testID={`register-suggestion-${team.id}`}
                    style={[styles.suggestion, stacked && styles.suggestionStacked]}>
                    <View style={styles.suggestionTeam}>
                      <TeamBadge name={team.name} kitColour={team.kit_colour} size={controlSize.circle.md} />
                      <View style={styles.flex}>
                        <Text variant="headline">{team.name}</Text>
                        {team.city ? (
                          <View style={styles.wrapRow}>
                            <FactPill label={cityLabel(team.city)} />
                          </View>
                        ) : null}
                      </View>
                    </View>
                    <Button
                      label={action}
                      variant="secondary"
                      accessibilityLabel={t('leagues.join.finishRegisterTeam', { name: team.name })}
                      onPress={() => closeSheet(() => pickTeam(team))}
                      disabled={busy}
                    />
                  </View>
                );
              })}
            </View>
          ) : null}

          <Note>{t('leagues.join.squadSize')}</Note>
          <View style={styles.wrapRow}>
            {ROSTER_SIZE_PRESETS.map((size) => (
              <Chip
                key={size}
                label={String(size)}
                selected={size === rosterSize}
                onPress={() => setRosterSize(size)}
              />
            ))}
          </View>

          <Note>{t('leagues.join.subsOptional')}</Note>
          <View style={styles.wrapRow}>
            {[0, 1, 2, 3, 4].map((count) => (
              <Chip
                key={count}
                label={count === 0 ? t('leagues.join.none') : String(count)}
                selected={count === subSlots}
                onPress={() => setSubSlots(count)}
              />
            ))}
          </View>

          <Note>{t('leagues.join.city')}</Note>
          <View style={styles.wrapRow}>
            {CITIES.map((c) => (
              <Chip key={c} label={t(`leagues.cities.${c.toLowerCase()}`)} selected={c === city} onPress={() => setCity(c)} />
            ))}
          </View>

          {error ? <ErrorText>{error}</ErrorText> : null}
        </ScrollView>
      </Sheet>
    </View>
  );
}

/**
 * The join flow on the competition page's season card (S10), while sign-up
 * is open: "Join" for an island-wide league, "Register" for a city league in
 * sign-up, "Join waiting pool" once it is in divisions. The teams already
 * anywhere under the league (the pool and every division) aren't offered.
 */
export function CompetitionJoin({
  hub,
  leagues,
  onChanged,
  boxes,
  refreshRound,
}: {
  hub: League;
  leagues: League[];
  onChanged: () => void;
  /** The screen's scroll for the Add a player boxes (JoinBoxes). */
  boxes?: JoinBoxes;
  /** Goes up on the screen's pull to refresh. */
  refreshRound?: number;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [treeTeamIds, setTreeTeamIds] = useState<Set<string>>(new Set());
  const [loadKey, setLoadKey] = useState(0);
  const standard = normaliseScope(hub.scope) === ISLAND_WIDE;
  const treeIds = [hub.id, ...leagues.filter((l) => l.parent_league_id === hub.id).map((l) => l.id)];
  const treeKey = treeIds.join(',');

  useEffect(() => {
    supabase
      .from('league_teams')
      .select('team_id')
      .in('league_id', treeKey.split(','))
      .then(({ data }) => setTreeTeamIds(new Set((data ?? []).map((row) => row.team_id))));
  }, [treeKey, loadKey]);

  const changed = useCallback(() => {
    setLoadKey((k) => k + 1);
    onChanged();
  }, [onChanged]);

  // The join flow's place in the screen's scroll, before the card's own keys.
  const joinBoxes: JoinBoxes | undefined = boxes && { ...boxes, showBox: (...keys) => boxes.showBox('join', ...keys) };

  if (!standard && hub.stage === 'season') return null;

  return (
    <View style={styles.section} onLayout={boxes?.place('join')} testID="competition-join-wrap">
      <JoinLeagueControl
        leagueId={hub.id}
        format={hub.format}
        joinLabel={t(standard ? 'leagues.join.join' : hub.stage === 'divisions' ? 'leagues.join.joinPool' : 'leagues.join.register')}
        registeredTeamIds={treeTeamIds}
        defaultCity={standard ? undefined : hub.scope.trim()}
        onJoined={changed}
        boxes={joinBoxes}
        refreshRound={refreshRound}
      />
    </View>
  );
}

/** The waiting pool of a city league in divisions: its team names. */
export function WaitingPool({ hubId }: { hubId: string }) {
  const pool = useLeagueTeams(hubId);
  const { t } = useTranslation();
  if (pool.status !== 'ready' || pool.rows.length === 0) return null;
  return (
    <Card testID="standings-waiting-pool">
      <Text variant="headline">{t('leagues.standings.waitingPool')}</Text>
      {pool.rows.map((r) => (
        <TeamNameLink key={r.team_id} teamId={r.team_id} name={r.team_name} testID={`waiting-pool-team-${r.team_id}`} />
      ))}
    </Card>
  );
}

const useStyles = makeStyles(({ colors, type }) => ({
  flex: { flex: 1 },
  content: { gap: space.xl, padding: space.lg, paddingBottom: space.xxl },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  section: { gap: space.sm },
  buttonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  sheetContent: { gap: space.md },
  suggestions: { gap: space.sm },
  // A pill row: the team's badge circle, its name and city, and the action.
  suggestion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.sm,
    paddingRight: space.md,
    borderRadius: radius.pill,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  // At large text: the action under the name, and a card's corners (a pill
  // that tall would cut the corners off its words).
  suggestionStacked: { flexDirection: 'column', alignItems: 'stretch', borderRadius: radius.card, padding: space.md },
  suggestionTeam: { flexGrow: 1, flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    gap: space.xs,
  },
  tableRowDivider: { borderTopWidth: hairline, borderTopColor: colors.border },
  tableRowMine: { backgroundColor: colors.brandSoft },
  tableTeam: { flex: 1 },
  tableStat: { minWidth: space.xxl, textAlign: 'right' },
  tablePts: { fontFamily: type.title.fontFamily },
}));
