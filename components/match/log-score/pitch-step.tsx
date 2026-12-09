// Steps 2 and 3, Goals and Assists (images 08, 10, 11): the pitch drawn top
// down, the caller's side on the bottom half, each player a circle with
// their name and − / + beside it. Both halves are open only when the caller
// logs both sides (a pickup he booked, or he paid for both sides); otherwise
// the other half is locked with its score only. No positions: where a
// circle stands is only a picture. On Goals each player of the caller's
// sides has a small "Didn't play" control (decision 1l): everyone played
// unless he marks them; a player who didn't play is greyed out and can't
// score or assist.
import { View } from 'react-native';

import { StepButton } from '@/components/match/log-score/step-button';
import { Avatar } from '@/components/ui/avatar';
import { DISABLED_OPACITY, ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import {
  assistsCounter,
  assistsLogged,
  canTogglePlayed,
  changeAssists,
  changeGoals,
  changeOwnGoals,
  goalsCounter,
  goalsLogged,
  isOut,
  lockedLine,
  otherSide,
  pitchRows,
  playerKit,
  playerName,
  sideLabel,
  sidePlayers,
  togglePlayed,
  type Draft,
  type MatchLog,
  type MatchLogPlayer,
} from '@/lib/match/log-score';
import { scoreLine } from '@/lib/match/score-format';
import type { Side } from '@/lib/match/types';
import { makeStyles, useTheme } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';

export type PitchMode = 'goals' | 'assists';

export type PitchStepProps = {
  log: MatchLog;
  draft: Draft;
  mode: PitchMode;
  onChange: (draft: Draft) => void;
};

/** The bottom half is the caller's side (side a when he logs both). */
export function pitchSides(log: Pick<MatchLog, 'writableSides'>): { bottom: Side; top: Side } {
  const single = log.writableSides.length === 1;
  const bottom = single ? log.writableSides[0] : 'a';
  return { bottom, top: otherSide(bottom) };
}

/** The step and pitch ids (Goals keeps the scorers editor's old scorers-editor id). */
const IDS = {
  goals: { step: { testID: 'post-match-step-goals' }, pitch: { testID: 'scorers-editor' } },
  assists: { step: { testID: 'post-match-step-assists' }, pitch: { testID: 'log-score-assists-pitch' } },
} as const;

export function PitchStep({ log, draft, mode, onChange }: PitchStepProps) {
  const { t } = useTranslation();
  const styles = useStyles();
  const { top, bottom } = pitchSides(log);
  const title = mode === 'goals' ? t('match.log.steps.goals') : t('match.log.steps.assists');
  return (
    <View style={styles.wrap} {...IDS[mode].step}>
      <View style={styles.titleRow}>
        <Text variant="title" accessibilityRole="header">
          {title}
        </Text>
        <Text variant="headline" tabular style={styles.scoreLine} testID="log-score-score-line">
          {scoreLine(sideLabel(log, 'a'), draft.score.a, draft.score.b, sideLabel(log, 'b'))}
        </Text>
      </View>
      <View style={styles.counters}>
        <Counter log={log} draft={draft} side={top} mode={mode} />
        <Counter log={log} draft={draft} side={bottom} mode={mode} alignEnd />
      </View>
      <View style={styles.pitch} {...IDS[mode].pitch}>
        <View style={[styles.box, styles.boxTop]} />
        <Half log={log} draft={draft} side={top} mode={mode} onChange={onChange} at="top" />
        <View style={styles.halfway}>
          <View style={styles.circle} />
        </View>
        <Half log={log} draft={draft} side={bottom} mode={mode} onChange={onChange} at="bottom" />
        <View style={[styles.box, styles.boxBottom]} />
      </View>
    </View>
  );
}

function Counter({
  log,
  draft,
  side,
  mode,
  alignEnd = false,
}: {
  log: MatchLog;
  draft: Draft;
  side: Side;
  mode: PitchMode;
  alignEnd?: boolean;
}) {
  const { t } = useTranslation();
  const styles = useStyles();
  const { colors } = useTheme();
  const label = sideLabel(log, side);
  const open = log.writableSides.includes(side);
  const done = open && mode === 'goals' && goalsLogged(draft, side) === draft.score[side];
  const text = !open
    ? t('match.log.sideLocked', { side: label })
    : t('match.log.sideCounter', { side: label, counter: mode === 'goals' ? goalsCounter(draft, side) : assistsCounter(draft, side) });
  return (
    <View style={[styles.counter, alignEnd && styles.counterEnd]} testID={`log-score-counter-${side}`}>
      <Text variant="callout" tone={done ? 'positive' : 'ink'} tabular style={styles.counterText}>
        {text}
      </Text>
      {done ? <IconSymbol name="checkmark" size={ICON.small} color={colors.positive} /> : null}
    </View>
  );
}

function Half({
  log,
  draft,
  side,
  mode,
  onChange,
  at,
}: PitchStepProps & { side: Side; at: 'top' | 'bottom' }) {
  const { t } = useTranslation();
  const styles = useStyles();
  const { colors } = useTheme();
  const label = sideLabel(log, side);

  if (!log.writableSides.includes(side)) {
    const goals = draft.score[side];
    return (
      <View style={[styles.half, styles.locked]} testID={`log-score-locked-${side}`} accessible accessibilityLabel={t('match.log.lockedLabel', { side: label, line: lockedLine() })}>
        <IconSymbol name="lock.fill" size={ICON.regular} color={colors.onNight} />
        <Text variant="headline" tone="onNight" style={styles.centre}>
          {mode === 'goals' ? tCount('match.log.lockedGoals', goals, { side: label }) : t('match.log.lockedAssists', { side: label })}
        </Text>
        <Text variant="callout" tone="onNightMuted" style={styles.centre}>
          {lockedLine()}
        </Text>
      </View>
    );
  }

  const rows = pitchRows(sidePlayers(log, side));
  // The player in front of the goal stands at the edge of the pitch.
  const ordered = at === 'top' ? rows : [...rows].reverse();
  const tally = mode === 'goals' ? draft.goals[side] : draft.assists[side];
  const full = mode === 'goals' ? goalsLogged(draft, side) >= draft.score[side] : assistsLogged(draft, side) >= draft.score[side];
  const change = (p: MatchLogPlayer, delta: 1 | -1) =>
    onChange(mode === 'goals' ? changeGoals(draft, side, p.playerId, delta) : changeAssists(draft, side, p.playerId, delta));

  return (
    <View style={styles.half} testID={`log-score-half-${side}`}>
      {ordered.map((row, i) => (
        <View key={i} style={styles.row}>
          {row.map((p) => (
            <PlayerSpot
              key={p.playerId}
              player={p}
              count={tally[p.playerId] ?? 0}
              mode={mode}
              mine={at === 'bottom'}
              canAdd={!full && !isOut(draft, p.playerId)}
              out={isOut(draft, p.playerId)}
              onTogglePlayed={
                mode === 'goals' && canTogglePlayed(log, p) ? () => onChange(togglePlayed(draft, side, p.playerId)) : undefined
              }
              onChange={(delta) => change(p, delta)}
            />
          ))}
        </View>
      ))}
      {mode === 'goals' ? (
        <OwnGoal
          side={side}
          label={label}
          count={draft.ownGoals[side]}
          canAdd={!full}
          onChange={(delta) => onChange(changeOwnGoals(draft, side, delta))}
        />
      ) : null}
      {mode === 'assists' && at === 'bottom' ? <GoalsLine log={log} draft={draft} side={side} /> : null}
    </View>
  );
}

function PlayerSpot({
  player,
  count,
  mode,
  mine,
  canAdd,
  out,
  onTogglePlayed,
  onChange,
}: {
  player: MatchLogPlayer;
  count: number;
  mode: PitchMode;
  mine: boolean;
  canAdd: boolean;
  /** Marked "Didn't play": greyed out. */
  out: boolean;
  /** Set when the caller may mark this player (Goals, his side, ticks open). */
  onTogglePlayed?: () => void;
  onChange: (delta: 1 | -1) => void;
}) {
  const { t } = useTranslation();
  const styles = useStyles();
  const name = playerName(player);
  const what = mode === 'goals' ? 'goal' : 'assist';
  return (
    <View
      style={[styles.spot, out && styles.spotOut]}
      accessibilityState={{ disabled: out }}
      testID={`log-score-player-${player.playerId}`}>
      <View>
        <View style={[styles.ring, mine && styles.ringMine]}>
          <Avatar name={name} kit={playerKit(player)} size={48} />
        </View>
        {count > 0 ? (
          <View
            style={[styles.bubble, mode === 'goals' ? styles.bubbleGoals : styles.bubbleAssists]}
            testID={`log-score-count-${player.playerId}`}>
            <Text variant="caption" tabular style={mode === 'goals' ? styles.bubbleGoalsText : styles.bubbleAssistsText}>
              {String(count)}
            </Text>
          </View>
        ) : null}
      </View>
      <Text variant="callout" tone="onNight" style={styles.name}>
        {name}
      </Text>
      <View style={styles.steppers}>
        <StepButton
          kind="minus"
          look="pitch"
          accessibilityLabel={t(mode === 'goals' ? 'match.log.oneGoalFewer' : 'match.log.oneAssistFewer', { name })}
          disabled={count === 0}
          onPress={() => onChange(-1)}
          testID={`log-score-${what}-minus-${player.playerId}`}
        />
        <StepButton
          kind="plus"
          look="pitch"
          accessibilityLabel={t(mode === 'goals' ? 'match.log.oneGoalMore' : 'match.log.oneAssistMore', { name })}
          disabled={!canAdd}
          onPress={() => onChange(1)}
          testID={`log-score-${what}-plus-${player.playerId}`}
        />
      </View>
      {onTogglePlayed ? (
        <Text
          accessibilityRole="checkbox"
          accessibilityLabel={t('match.log.didntPlayLabel', { name })}
          accessibilityState={{ checked: out }}
          onPress={onTogglePlayed}
          variant="caption"
          tone="onNight"
          style={[styles.didntPlay, out && styles.didntPlayOn]}
          testID={`log-score-didnt-play-${player.playerId}`}>
          {t('match.log.didntPlay')}
        </Text>
      ) : null}
    </View>
  );
}

function OwnGoal({
  side,
  label,
  count,
  canAdd,
  onChange,
}: {
  side: Side;
  label: string;
  count: number;
  canAdd: boolean;
  onChange: (delta: 1 | -1) => void;
}) {
  const { t } = useTranslation();
  const styles = useStyles();
  return (
    <View style={styles.ownGoal}>
      {count > 0 ? (
        <StepButton
          kind="minus"
          look="pitch"
          accessibilityLabel={t('match.log.ownGoalFewer', { side: label })}
          onPress={() => onChange(-1)}
          testID={`log-score-own-goal-minus-${side}`}
        />
      ) : null}
      <Text
        accessibilityRole="button"
        accessibilityLabel={t('match.log.ownGoalAdd', { side: label })}
        accessibilityState={{ disabled: !canAdd }}
        onPress={canAdd ? () => onChange(1) : undefined}
        variant="callout"
        tone="onNight"
        style={[styles.chip, !canAdd && styles.chipDisabled]}
        testID={`log-score-own-goal-${side}`}>
        {count > 0 ? t('match.log.ownGoalCount', { n: count }) : t('match.log.ownGoalPlus')}
      </Text>
    </View>
  );
}

/** Under the assists: who scored, for reference ("Goals: Panos 2 · Dimitris 1"). */
function GoalsLine({ log, draft, side }: { log: MatchLog; draft: Draft; side: Side }) {
  const { t } = useTranslation();
  const styles = useStyles();
  const scorers = sidePlayers(log, side)
    .filter((p) => (draft.goals[side][p.playerId] ?? 0) > 0)
    .map((p) => `${playerName(p)} ${draft.goals[side][p.playerId]}`);
  if (scorers.length === 0) return null;
  return (
    <Text variant="caption" tone="onNight" style={styles.goalsLine} numberOfLines={2} testID="log-score-goals-line">
      {t('match.log.goalsLine', { scorers: scorers.join(' · ') })}
    </Text>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  wrap: { gap: space.md, paddingHorizontal: space.lg },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  scoreLine: { flexShrink: 1, textAlign: 'right' },
  counters: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md },
  counter: { flexDirection: 'row', alignItems: 'center', gap: space.xs, flexShrink: 1 },
  counterEnd: { justifyContent: 'flex-end' },
  counterText: { flexShrink: 1 },
  pitch: { backgroundColor: colors.pitch, borderRadius: radius.card, overflow: 'hidden' },
  box: {
    alignSelf: 'center',
    width: '40%',
    height: space.xxl + space.xl,
    borderColor: colors.pitchLine,
    borderWidth: 2,
    position: 'absolute',
  },
  boxTop: { top: -2 },
  boxBottom: { bottom: -2 },
  halfway: { height: 2, backgroundColor: colors.pitchLine, alignItems: 'center', justifyContent: 'center' },
  circle: {
    width: space.xxl * 3,
    height: space.xxl * 3,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.pitchLine,
    position: 'absolute',
  },
  half: { paddingVertical: space.lg, paddingHorizontal: space.md, gap: space.lg, minHeight: space.xxl * 8 },
  locked: { backgroundColor: colors.night, alignItems: 'center', justifyContent: 'center', gap: space.sm },
  centre: { textAlign: 'center' },
  row: { flexDirection: 'row', justifyContent: 'space-around' },
  spot: { alignItems: 'center', gap: space.xs, width: '45%' },
  spotOut: { opacity: DISABLED_OPACITY },
  didntPlay: {
    borderWidth: 1,
    borderColor: colors.onNight,
    borderRadius: radius.pill,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
    overflow: 'hidden',
  },
  didntPlayOn: { backgroundColor: colors.night },
  ring: { borderRadius: radius.pill },
  ringMine: { borderWidth: 2, borderColor: colors.green },
  name: { maxWidth: '100%', textAlign: 'center' },
  steppers: { flexDirection: 'row', gap: space.sm },
  bubble: {
    position: 'absolute',
    top: -space.xs,
    right: -space.sm,
    minWidth: space.xl,
    height: space.xl,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.xs,
  },
  bubbleGoals: { backgroundColor: colors.ratingTop },
  bubbleGoalsText: { color: colors.onRatingTop },
  bubbleAssists: { backgroundColor: colors.infoLight },
  bubbleAssistsText: { color: colors.info },
  ownGoal: { flexDirection: 'row', alignSelf: 'flex-end', alignItems: 'center', gap: space.sm },
  chip: {
    borderWidth: 1,
    borderColor: colors.onNight,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: space.sm + space.xs / 2,
    minHeight: MIN_TOUCH,
    textAlignVertical: 'center',
    overflow: 'hidden',
  },
  chipDisabled: { opacity: 0.4 },
  goalsLine: { alignSelf: 'flex-end' },
}));
