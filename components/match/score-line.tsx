// One line for a match: side a, the score (or the kickoff time, or why
// there is no score), side b. Scores and times use tabular figures; times
// are Cyprus time. Never says "void" (17, rules for every prompt).
// R4c: the middle sits in the night score pill R4b and Community use, in the
// one score format ("4 : 0"); why there is no score is a small grey pill.
import { View } from 'react-native';

import { ScorePill } from '@/components/competition/score-pill';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { formatKickoff } from '@/lib/match/format';
import { formatScore, scoreSpeech } from '@/lib/match/score-format';
import type { MatchListItem, MatchStatus, Side } from '@/lib/match/types';
import { makeStyles } from '@/lib/theme';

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

/** Why a match has no score, by its status (also the match page's status pill). */
export const STATUS_CAPTIONS: Partial<Record<MatchStatus, string>> = {
  void: 'Cancelled',
  played: 'Waiting for the result',
  disputed: 'Disputed · not in stats',
  no_result: 'No result entered',
};

/** "Away FC pulled out", "Home FC didn't show". */
export function forfeitCaption(team: string, reason: string | null | undefined): string {
  return reason === 'no_show' ? `${team} didn't show` : `${team} pulled out`;
}

export function scoreLineContent(item: MatchListItem): ScoreLineContent {
  const { a, b } = item.sides;
  const teams = `${a.label} v ${b.label}`;
  const time = formatKickoff(item.match.kickoff_at);
  const r = item.result;
  const withCaption = (caption: string): ScoreLineContent => ({
    centre: DASH,
    caption,
    winner: null,
    spoken: `${teams}. ${caption}`,
  });

  switch (item.match.status) {
    case 'scheduled':
      return { centre: time, caption: null, winner: null, spoken: `${teams}, kicks off at ${time}` };
    case 'void': {
      const cancelled = STATUS_CAPTIONS[item.match.status]!;
      return { centre: time, caption: cancelled, winner: null, spoken: `${teams}, ${time}. ${cancelled}` };
    }
    case 'played':
    case 'disputed':
    case 'no_result':
      return withCaption(STATUS_CAPTIONS[item.match.status]!);
    case 'confirmed':
      break;
  }

  if (r?.forfeit_side) {
    const team = r.forfeit_side === 'a' ? a.label : b.label;
    const caption = forfeitCaption(team, r.forfeit_reason);
    return {
      centre: 'Forfeit',
      caption,
      winner: r.forfeit_side === 'a' ? 'b' : 'a',
      spoken: `${teams}, forfeit. ${caption}`,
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
  return withCaption(STATUS_CAPTIONS.played!);
}

export function ScoreLine({ item }: { item: MatchListItem }) {
  const styles = useStyles();
  const content = scoreLineContent(item);
  // Names are never cut: they wrap inside their half of the row.
  const label = (side: Side) => (
    <Text
      variant={content.winner === side ? 'headline' : 'body'}
      style={[styles.team, side === 'a' ? styles.teamA : styles.teamB]}>
      {item.sides[side].label}
    </Text>
  );

  return (
    <View testID="score-line" accessible accessibilityLabel={content.spoken} style={styles.wrap}>
      <View style={styles.row}>
        {label('a')}
        <ScorePill text={content.centre} testID="score-line-pill" />
        {label('b')}
      </View>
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
  caption: { alignItems: 'center' },
}));
