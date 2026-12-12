// Rankings → Team of the Week (images 15 and 27; match-record.md decision
// 1k): the week (‹ 16–22 Nov ›) and what it counts, the kind (General or
// League) and area pickers, the team on a pitch, then the Player of the week.
// Opens on General · the viewer's city, else All Cyprus. A non-Premium viewer
// sees "Get Premium to be eligible". Everything shown is as the server
// picked and placed it. A6b: Share under the Player of the week. The arrows
// reach every picked week and keep the chosen team; a week it has no team,
// or nobody was eligible, says "No team that week" (Panos, 1 December; "that week" from the Android re-check, 12 December: every week shown is a finished one).
// Futty Redesign 2 (R4b): the week arrows are circles, what it counts is one
// grey pill per fact, the pickers are pills and the chosen option is filled.
// 9A Futty Night (spec 15 section 0.2.1): the facts are Team of the Week's
// small labels, in its colour on its Soft; the pickers and the pitch stay as
// they were.
import { router } from 'expo-router';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';

import { AdBanner } from '@/components/ads/ad-banner';
import { FeaturePill } from '@/components/home/tint-circle';
import { factsOf } from '@/components/match/competition-row';
import { PlayerOfTheWeekCard } from '@/components/match/player-of-the-week-card';
import { TotwPitch } from '@/components/match/totw-pitch';
import { TotwShare } from '@/components/match/totw-share';
import { Banner } from '@/components/ui/banner';
import { EmptyState } from '@/components/ui/empty-state';
import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconButton } from '@/components/ui/icon-button';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Sheet } from '@/components/ui/sheet';
import { SkeletonBlock, SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { hairline, radius, space } from '@/constants/futty-theme';
import { totwAreaText } from '@/lib/match/area-name';
import {
  areaOptions,
  cityKey,
  kindLabel,
  pickDefaultTeam,
  scopeCaption,
  weekRangeLabel,
  type TeamOfTheWeek,
} from '@/lib/match/stats-api';
import { t, useTranslation } from '@/lib/i18n';
import { useTeamOfTheWeekPlayers, useTeamOfTheWeekWeeks, useTeamsOfTheWeek } from '@/lib/match/use-stats';
import { makeStyles, useTheme } from '@/lib/theme';
import { useProfile } from '@/lib/use-profile';

export type TeamOfTheWeekViewProps = {
  format: string;
  /** A team to open on (a notification or the Home card named it), in this format. */
  initialTeam?: TeamOfTheWeek | null;
  /** The empty state's button. */
  onSeePowerRanking: () => void;
};

/** N4b-5d: read when shown, in the language shown then. */
export function noTeamThisWeek(): string {
  return t('games.totw.noTeamThisWeek');
}

type Picker = 'kind' | 'area' | null;

/** General · All Cyprus for a week and format with no team yet: what the
 *  pickers show until one is chosen (the server's own words for "all"). */
const ALL = 'all';
function islandWide(week: string, format: string): TeamOfTheWeek {
  // area_name is never shown for area 'all' (totwAreaText names it).
  return { id: [ALL, week, format].join(':'), week_start: week, kind: 'general', area: ALL, area_key: ALL, area_name: '', league_id: null, format, matches: 0 };
}

/** The same team on any week: General · Limassol, League · Limassol League. */
const sameScope = (a: TeamOfTheWeek, b: TeamOfTheWeek) => a.kind === b.kind && a.area === b.area && a.area_key === b.area_key;

function PickerButton({ label, onPress, testID, accessibilityLabel }: { label: string; onPress: () => void; testID: string; accessibilityLabel: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [styles.picker, pressed && styles.pressed]}>
      <Text variant="callout">{label}</Text>
      <IconSymbol name="chevron.down" size={ICON.small} color={colors.ink} />
    </Pressable>
  );
}

function OptionRow({ label, selected, onPress, testID }: { label: string; selected: boolean; onPress: () => void; testID: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.option, selected && styles.optionSelected, pressed && styles.pressed]}>
      <Text variant="body" style={[styles.optionLabel, selected && styles.onSelected]}>
        {label}
      </Text>
      {selected ? (
        <View style={styles.check}>
          <IconSymbol name="checkmark" size={ICON.small} color={colors.greenInk} />
        </View>
      ) : null}
    </Pressable>
  );
}

/** The team on its pitch, `footer` (the Premium line), then the banner ad (G4a; none without a team). */
function TeamBody({ team, footer }: { team: TeamOfTheWeek; footer: ReactNode }) {
  const { t } = useTranslation();
  const players = useTeamOfTheWeekPlayers(team);
  if (players.status === 'loading') {
    return (
      <>
        <View testID="totw-team-skeleton">
          <SkeletonBlock width="100%" height={420} />
        </View>
        {footer}
      </>
    );
  }
  if (players.status === 'error') {
    return (
      <>
        <Banner tone="danger" message={t('games.totw.teamFailed')} action={{ label: t('ui.tryAgain'), onPress: players.reload }} />
        {footer}
      </>
    );
  }
  if (!players.shape || players.players.length === 0) {
    return (
      <>
        <EmptyState icon="trophy.fill" message={noTeamThisWeek()} feature="teamOfWeek" />
        {footer}
      </>
    );
  }
  const potw = players.players.find((p) => p.player_of_the_week) ?? null;
  return (
    <>
      <TotwPitch players={players.players} shape={players.shape} />
      {potw ? <PlayerOfTheWeekCard player={potw} /> : null}
      {/* A6b: the team card for anyone, and "I made Team of the Week" for a picked player. */}
      <TotwShare team={team} players={players.players} />
      {footer}
      <AdBanner testID="rankings-totw-ad" />
    </>
  );
}

export function TeamOfTheWeekView({ format, initialTeam, onSeePowerRanking }: TeamOfTheWeekViewProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const profile = useProfile();
  const myCity = profile.status === 'ready' ? cityKey(profile.profile.city) : null;
  const notPremium = profile.status === 'ready' && !profile.profile.is_premium;

  const weeks = useTeamOfTheWeekWeeks();
  const weekList = useMemo(() => (weeks.status === 'ready' ? weeks.weeks : []), [weeks]);
  const [weekIndex, setWeekIndex] = useState(0);
  useEffect(() => {
    if (!initialTeam) return;
    const i = weekList.indexOf(initialTeam.week_start);
    if (i >= 0) setWeekIndex(i);
  }, [initialTeam, weekList]);
  const week = weekList[weekIndex] ?? null;

  const teams = useTeamsOfTheWeek(week, format);
  const teamList = useMemo(() => (teams.status === 'ready' ? teams.teams : []), [teams]);
  // The team chosen (or opened on): the same one on every week.
  const [chosen, setChosen] = useState<TeamOfTheWeek | null>(initialTeam ?? null);
  const team = chosen ? (teamList.find((option) => sameScope(option, chosen)) ?? null) : pickDefaultTeam(teamList, myCity);
  // What the pickers show: the chosen one even on a week it has no team.
  // Bug hunt 12 Dec (bug 17): with nothing chosen and no team in this format
  // that week, General · All Cyprus, so the pickers and tags never vanish.
  const shown = team ?? chosen ?? (week && teams.status === 'ready' ? islandWide(week, format) : null);
  const offered = shown && !team && !teamList.some((option) => sameScope(option, shown)) ? [...teamList, shown] : teamList;
  const kinds = (['general', 'league'] as const).filter((k) => offered.some((option) => option.kind === k));
  const [picker, setPicker] = useState<Picker>(null);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([weeks.reload(), teams.reload()]);
    setRefreshing(false);
  };

  const chooseKind = (kind: TeamOfTheWeek['kind']) => {
    const first = kind === 'general' ? pickDefaultTeam(areaOptions(offered, 'general'), myCity) : areaOptions(offered, 'league')[0];
    if (first) setChosen(first);
    setPicker(null);
  };
  const chooseArea = (option: TeamOfTheWeek) => {
    setChosen(option);
    setPicker(null);
  };

  const premium = notPremium ? (
    <View testID="totw-premium-banner">
      <Banner
        tone="info"
        message={t('games.totw.getPremium')}
        action={{ label: t('games.totw.seePlans'), onPress: () => router.push('/account/premium') }}
      />
    </View>
  ) : null;
  const showsTeam = !!week && teams.status === 'ready' && !!team;

  return (
    <ScrollView
      testID="totw-view"
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      {weeks.status === 'loading' ? (
        <View testID="totw-skeleton" style={styles.skeleton}>
          <SkeletonText lines={2} variant="title" />
          <SkeletonBlock width="100%" height={420} />
        </View>
      ) : null}
      {weeks.status === 'error' ? (
        <Banner tone="danger" message={t('games.totw.loadFailed')} action={{ label: t('ui.tryAgain'), onPress: weeks.reload }} />
      ) : null}
      {weeks.status === 'ready' && weekList.length === 0 ? (
        <EmptyState icon="trophy.fill" message={t('games.totw.noTeamYet')} feature="teamOfWeek" action={{ label: t('games.totw.seePowerRanking'), onPress: onSeePowerRanking }} />
      ) : null}

      {week ? (
        <>
          <View style={styles.weekRow}>
            <IconButton
              icon="chevron.left"
              accessibilityLabel={t('games.totw.previousWeek')}
              onPress={() => setWeekIndex(weekIndex + 1)}
              disabled={weekIndex >= weekList.length - 1}
              variant="surface"
              testID="totw-week-prev"
            />
            <View style={styles.weekText}>
              {/* Bug hunt 12 Dec (bug 17): the latest week, the last finished
                  one, says so. Its slot stays on older weeks, so nothing moves. */}
              <Text
                variant="caption"
                tone="inkMuted"
                testID="totw-last-week"
                accessibilityElementsHidden={weekIndex !== 0}
                importantForAccessibility={weekIndex === 0 ? 'auto' : 'no-hide-descendants'}
                style={weekIndex === 0 ? undefined : styles.hidden}>
                {t('stats.rankings.totw.lastWeek')}
              </Text>
              <Text variant="title" tabular testID="totw-week">
                {weekRangeLabel(week)}
              </Text>
              {shown ? (
                <View testID="totw-caption" style={styles.facts}>
                  {factsOf(scopeCaption(shown)).map((fact) => (
                    <FeaturePill key={fact} label={fact} feature="teamOfWeek" testID="totw-fact" />
                  ))}
                </View>
              ) : null}
            </View>
            <IconButton
              icon="chevron.right"
              accessibilityLabel={t('games.totw.nextWeek')}
              onPress={() => setWeekIndex(weekIndex - 1)}
              disabled={weekIndex === 0}
              variant="surface"
              testID="totw-week-next"
            />
          </View>

          {teams.status === 'loading' ? (
            <View testID="totw-teams-skeleton">
              <SkeletonBlock width="100%" height={420} />
            </View>
          ) : null}
          {teams.status === 'error' ? (
            <Banner tone="danger" message={t('games.totw.loadFailed')} action={{ label: t('ui.tryAgain'), onPress: teams.reload }} />
          ) : null}
          {teams.status === 'ready' && shown ? (
            <View style={styles.pickers}>
              <PickerButton
                testID="totw-kind"
                label={kindLabel(shown.kind)}
                accessibilityLabel={t('games.totw.teamPicker', { kind: kindLabel(shown.kind) })}
                onPress={() => setPicker('kind')}
              />
              <PickerButton
                testID="totw-area"
                label={totwAreaText(shown)}
                accessibilityLabel={t('games.totw.areaPicker', { area: totwAreaText(shown) })}
                onPress={() => setPicker('area')}
              />
            </View>
          ) : null}
          {showsTeam ? <TeamBody key={team.id} team={team} footer={premium} /> : null}
          {teams.status === 'ready' && !team ? <EmptyState icon="trophy.fill" message={noTeamThisWeek()} feature="teamOfWeek" /> : null}
        </>
      ) : null}

      {showsTeam ? null : premium}

      <Sheet visible={picker === 'kind'} onClose={() => setPicker(null)} title={t('games.totw.team')}>
        <View style={styles.options}>
          {kinds.map((k) => (
            <OptionRow
              key={k}
              testID={`totw-kind-option-${k}`}
              label={kindLabel(k)}
              selected={shown?.kind === k}
              onPress={() => chooseKind(k)}
            />
          ))}
        </View>
      </Sheet>
      <Sheet visible={picker === 'area'} onClose={() => setPicker(null)} title={t('games.totw.area')}>
        <View style={styles.options}>
          {shown
            ? areaOptions(offered, shown.kind).map((option) => (
                <OptionRow
                  key={option.id}
                  testID={`totw-area-option-${option.id}`}
                  label={totwAreaText(option)}
                  selected={sameScope(option, shown)}
                  onPress={() => chooseArea(option)}
                />
              ))
            : null}
        </View>
      </Sheet>
    </ScrollView>
  );
}

const CHECK = space.xl;

const useStyles = makeStyles(({ colors }) => ({
  // Room under the last card for the floating tab bar.
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl * 3 },
  skeleton: { gap: space.lg },
  weekRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  weekText: { flex: 1, alignItems: 'center', gap: space.xs },
  hidden: { opacity: 0 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.xs },
  pickers: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  picker: {
    minHeight: MIN_TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pressed: { opacity: 0.7 },
  options: { gap: space.xs, paddingBottom: space.md },
  option: {
    minHeight: MIN_TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  optionSelected: { backgroundColor: colors.selectedFill, borderColor: colors.selectedFill },
  optionLabel: { flex: 1 },
  onSelected: { color: colors.onSelected },
  check: {
    width: CHECK,
    height: CHECK,
    borderRadius: radius.pill,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
