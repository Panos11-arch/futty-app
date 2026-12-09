// A match in a list (recent matches, upcoming fixtures): the score line,
// when and where in Cyprus time, and the viewer's result when it counts for
// them (decisions 1b.2 and 1b.3: viewerSide is null otherwise). The chevron
// shows only with onPress; screens pass it for confirmed matches only, since
// only they have a match page (05 section 3, match-record.md section 7).
//
// R4c (Futty Redesign 2): a white row (radius 24) with the viewer's result
// circle in front, the score in the night score pill, the day, time and
// venue as small grey pills, and a circle chevron at the end.
import { View } from 'react-native';

import { ResultCircle } from '@/components/match/result-circle';
import { ScoreLine, scoreLineContent } from '@/components/match/score-line';
import { Card } from '@/components/ui/card';
import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { SkeletonText } from '@/components/ui/skeleton';
import { StatusPill } from '@/components/ui/status-pill';
import { radius, space } from '@/constants/futty-theme';
import { formResult } from '@/lib/match/form';
import { formatKickoff, formatMatchDate, formatMatchWhen } from '@/lib/match/format';
import type { FormResult, MatchListItem } from '@/lib/match/types';
import { makeStyles, useTheme } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';

export type MatchRowProps =
  | {
      item: MatchListItem;
      onPress?: () => void;
      /** The viewer's result as a server view gave it (player_recent_matches); shown as is. */
      viewerResult?: FormResult;
      loading?: false;
    }
  | { loading: true; item?: undefined; onPress?: undefined; viewerResult?: undefined };

/** The trailing chevron's circle, as on ListRow's pill rows. */
const CHEVRON = 36;

export function MatchRow(props: MatchRowProps) {
  const { t } = useTranslation();
  const styles = useStyles();
  const { colors } = useTheme();
  if (props.loading) {
    return (
      <Card style={styles.card}>
        <View testID="match-row-skeleton">
          <SkeletonText lines={2} />
        </View>
      </Card>
    );
  }

  const { item, onPress, viewerResult } = props;
  const when = formatMatchWhen(item.match.kickoff_at);
  const result =
    viewerResult ?? (item.result && item.viewerSide ? formResult(item.result, item.viewerSide) : null);
  const spoken = [
    scoreLineContent(item).spoken,
    t('match.row.whenWhere', { when, venue: item.venueName }),
    result ? t(`match.row.you.${result}`) : null,
  ]
    .filter(Boolean)
    .join('. ');
  const facts = [formatMatchDate(item.match.kickoff_at), formatKickoff(item.match.kickoff_at), item.venueName].filter(Boolean);

  return (
    <Card onPress={onPress} accessibilityLabel={onPress ? spoken : undefined} style={styles.card} testID="match-row-card">
      {/* Without onPress, Card is a plain View and drops its label, so the row speaks for itself. */}
      <View
        testID="match-row"
        accessible={!onPress}
        accessibilityLabel={onPress ? undefined : spoken}
        style={styles.row}>
        {result ? (
          <View testID="match-row-result">
            <ResultCircle result={result} />
          </View>
        ) : null}
        <View style={styles.body}>
          <ScoreLine item={item} />
          <View testID="match-row-meta" style={styles.facts}>
            {facts.map((fact, i) => (
              <StatusPill key={`${i}-${fact}`} label={fact} size="sm" testID={`match-row-fact-${i}`} />
            ))}
          </View>
        </View>
        {onPress ? (
          <View testID="match-row-chevron" style={styles.chevron}>
            <IconSymbol name="chevron.right" size={ICON.small} color={colors.ink} />
          </View>
        ) : null}
      </View>
    </Card>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  card: { minHeight: MIN_TOUCH, padding: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  body: { flex: 1, gap: space.sm },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  chevron: {
    width: CHEVRON,
    height: CHEVRON,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
