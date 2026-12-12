// S7 (Futty Redesign 2, 05 Community): a confirmed result of a followed team
// or player. The score only: no ratings or goals here. Share makes the
// match's story card.
import { router } from 'expo-router';

import { ActorRow } from '@/components/community/actor-row';
import { Pill } from '@/components/community/pill';
import { ResultShare } from '@/components/community/result-share';
import { ScorePanel, type ScoreSide } from '@/components/community/score-panel';
import { Card } from '@/components/ui/card';
import { space } from '@/constants/futty-theme';
import type { MatchResultItem } from '@/lib/community';
import { resultSubtitle, scoreLabel, scoreText, winnerSide } from '@/lib/community-feed';
import { teamHref } from '@/lib/messages';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import { sideName } from '@/lib/match/side-name';

function side(label: string, teamId: string | null, winner: boolean): ScoreSide {
  if (!teamId) return { label, winner };
  return { label, winner, testID: `feed-result-team-${teamId}`, onPress: () => router.push(teamHref(teamId)) };
}

export function MatchResultCard({ item, now }: { item: MatchResultItem; now?: Date }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const winner = winnerSide(item);
  return (
    <Card testID={`feed-result-${item.item_id}`} style={styles.card}>
      <ActorRow
        item={item}
        subtitle={resultSubtitle(item, now)}
        pill={item.league ? <Pill label={t('community.result.league')} testID={`feed-result-league-${item.item_id}`} /> : null}
      />
      <ScorePanel
        a={side(sideName(item.side_a_label), item.side_a_team_id, winner === 'a')}
        b={side(sideName(item.side_b_label), item.side_b_team_id, winner === 'b')}
        score={scoreText(item)}
        scoreLabel={scoreLabel(item)}
        testIDs={{
          panel: `feed-result-panel-${item.item_id}`,
          score: `feed-result-score-${item.item_id}`,
          nameA: `feed-result-name-a-${item.item_id}`,
          nameB: `feed-result-name-b-${item.item_id}`,
        }}
      />
      {/* A forfeit has no score, so no story card. */}
      {item.forfeit_side ? null : <ResultShare matchId={item.item_id} />}
    </Card>
  );
}

const useStyles = makeStyles(() => ({
  card: { gap: space.md },
}));
