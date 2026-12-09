// One line for a match: side a, the score (or the kickoff time, or why
// there is no score), side b. Scores and times use tabular figures; times
// are Cyprus time. Never says "void" (17, rules for every prompt).
// R4c: the middle sits in the night score pill R4b and Community use, in the
// one score format ("4 : 0"); why there is no score is a small grey pill.
import { useState } from 'react';
import { View, type TextLayoutLine } from 'react-native';

import { ScorePill } from '@/components/competition/score-pill';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { formatKickoff } from '@/lib/match/format';
import { formatScore, scoreSpeech } from '@/lib/match/score-format';
import type { MatchListItem, MatchStatus, Side } from '@/lib/match/types';
import { makeStyles } from '@/lib/theme';
import { t, useTranslation } from '@/lib/i18n';

export type ScoreLineContent = {
  /** The middle: a score, "Forfeit", a dash or the kickoff time. */
  centre: string;
  /** Why there is no score, or who forfeited. */
  caption: string | null;
  /** The side shown in bold: the winner. */
  winner: Side | null;
  /** The whole line as a screen reader says it. */
  spoken: string;
};

/** "No score yet": a dash, not a score. */
const DASH = '–';

/** The statuses that say why a match has no score. */
const CAPTIONED: Partial<Record<MatchStatus, string>> = {
  void: 'match.status.cancelled',
  played: 'match.status.played',
  disputed: 'match.status.disputed',
  no_result: 'match.status.noResult',
};

/** Why a match has no score, by its status (also the match page's status
 *  pill). N4b-5a: read when shown, in the language shown then. */
export function statusCaption(status: MatchStatus): string | null {
  const key = CAPTIONED[status];
  return key ? t(key) : null;
}

/** "Away FC pulled out", "Home FC didn't show". */
export function forfeitCaption(team: string, reason: string | null | undefined): string {
  return reason === 'no_show' ? t('match.status.didntShow', { team }) : t('match.status.pulledOut', { team });
}

export function scoreLineContent(item: MatchListItem): ScoreLineContent {
  const { a, b } = item.sides;
  const teams = t('match.versus', { a: a.label, b: b.label });
  const time = formatKickoff(item.match.kickoff_at);
  const r = item.result;
  const withCaption = (caption: string): ScoreLineContent => ({
    centre: DASH,
    caption,
    winner: null,
    spoken: t('match.spoken.withCaption', { teams, caption }),
  });

  switch (item.match.status) {
    case 'scheduled':
      return { centre: time, caption: null, winner: null, spoken: t('match.spoken.kicksOff', { teams, time }) };
    case 'void': {
      const cancelled = statusCaption(item.match.status)!;
      return { centre: time, caption: cancelled, winner: null, spoken: t('match.spoken.cancelled', { teams, time, caption: cancelled }) };
    }
    case 'played':
    case 'disputed':
    case 'no_result':
      return withCaption(statusCaption(item.match.status)!);
    case 'confirmed':
      break;
  }

  if (r?.forfeit_side) {
    const team = r.forfeit_side === 'a' ? a.label : b.label;
    const caption = forfeitCaption(team, r.forfeit_reason);
    return {
      centre: t('match.forfeit'),
      caption,
      winner: r.forfeit_side === 'a' ? 'b' : 'a',
      spoken: t('match.spoken.forfeit', { teams, caption }),
    };
  }
  if (r && r.side_a_score !== null && r.side_b_score !== null) {
    return {
      centre: formatScore(r.side_a_score, r.side_b_score),
      caption: null,
      winner: r.outcome === 'side_a_won' ? 'a' : r.outcome === 'side_b_won' ? 'b' : null,
      spoken: scoreSpeech(a.label, r.side_a_score, r.side_b_score, b.label),
    };
  }
  return withCaption(statusCaption('played')!);
}

/** A break between two lines falls inside a word: a letter or digit on both
 *  sides of it. Works with both platforms' onTextLayout lines: iOS keeps the
 *  space a line broke at on the end of the line, Android may leave it off or
 *  start the next line with it, so each line is found in the label itself.
 *  A break after a hyphen or slash is between words. */
export function breaksMidWord(label: string, lines: Pick<TextLayoutLine, 'text'>[]): boolean {
  let at = 0;
  for (let i = 0; i < lines.length - 1; i++) {
    const text = lines[i].text.trim();
    if (!text) continue;
    const found = label.indexOf(text, at);
    if (found < 0) return false;
    at = found + text.length;
    const before = label[at - 1];
    const after = label[at];
    if (after !== undefined && WORD.test(before) && WORD.test(after)) return true;
  }
  return false;
}

const WORD = /[\p{L}\p{N}]/u;

type Layout = 'row' | 'stacked';

export function ScoreLine({ item }: { item: MatchListItem }) {
  useTranslation();
  const styles = useStyles();
  const content = scoreLineContent(item);
  const names = `${item.sides.a.label}\u0000${item.sides.b.label}`;
  // Panos's phone check (4 December): names wrap only between words. A
  // hidden copy of the row is measured first; if a name would break inside a
  // word there, the names go on their own lines around the pill. Nothing
  // shows until that is decided, so the row never jumps once drawn.
  const [measured, setMeasured] = useState<{ names: string; a?: boolean; b?: boolean }>({ names });
  const current = measured.names === names ? measured : { names };
  const decided = current.a !== undefined && current.b !== undefined;
  const layout: Layout = current.a || current.b ? 'stacked' : 'row';
  const onLines = (side: Side) => (e: { nativeEvent: { lines: Pick<TextLayoutLine, 'text'>[] } }) => {
    const broken = breaksMidWord(item.sides[side].label, e.nativeEvent.lines);
    setMeasured((m) => ({ ...(m.names === names ? m : { names }), [side]: broken }));
  };

  const label = (side: Side, where: 'row' | 'stacked' | 'probe') => (
    <Text
      key={side}
      testID={where === 'probe' ? `score-line-probe-${side}` : where === 'stacked' ? `score-line-name-${side}` : undefined}
      variant={content.winner === side ? 'headline' : 'body'}
      onTextLayout={where === 'probe' ? onLines(side) : undefined}
      style={where === 'stacked' ? styles.stackedName : [styles.team, side === 'a' ? styles.teamA : styles.teamB]}>
      {item.sides[side].label}
    </Text>
  );
  const pill = (testID?: string) => <ScorePill text={content.centre} testID={testID} />;

  return (
    <View testID="score-line" accessible accessibilityLabel={content.spoken} style={styles.wrap}>
      <View
        testID="score-line-probe"
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.row, styles.probe]}>
        {label('a', 'probe')}
        {pill()}
        {label('b', 'probe')}
      </View>
      {layout === 'stacked' ? (
        <View testID="score-line-stacked" style={styles.stacked}>
          {label('a', 'stacked')}
          {pill('score-line-pill')}
          {label('b', 'stacked')}
        </View>
      ) : (
        <View testID="score-line-row" style={[styles.row, !decided && styles.undecided]}>
          {label('a', 'row')}
          {pill('score-line-pill')}
          {label('b', 'row')}
        </View>
      )}
      {content.caption ? (
        <View style={styles.caption}>
          <StatusPill label={content.caption} size="sm" testID="score-line-caption" />
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  wrap: { gap: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  team: { flex: 1, flexShrink: 1 },
  teamA: { textAlign: 'right' },
  teamB: { textAlign: 'left' },
  // The measuring copy: the row's own width, drawn but never seen or read.
  probe: { position: 'absolute', top: 0, left: 0, right: 0, opacity: 0 },
  undecided: { opacity: 0 },
  stacked: { alignItems: 'center', gap: space.xs },
  stackedName: { alignSelf: 'stretch', textAlign: 'center' },
  caption: { alignItems: 'center' },
}));
