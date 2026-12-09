// Two captains (decided 22 November): after logging, the caller waits for
// the other captain, or their scores differ and he can change his (up to 3
// tries; the first matching pair confirms the match).
//
// "Message <captain>" (follow-up to S13): below Change score, the chat
// between the current captains of the two teams of this match, even outside
// a league. Only for a game between two teams; the server decides the rest.
import { View } from 'react-native';

import { MessageCaptainButton } from '@/components/match/log-score/message-captain-button';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { t, useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { sideLabel, triesLeft, type MatchLog, type Score } from '@/lib/match/log-score';
import { scoreLine } from '@/lib/match/score-format';
import { makeStyles } from '@/lib/theme';

/** N4b-5a: read when shown, in the language shown then. */
export const mismatchLine = (): string => t('match.log.mismatchLine');
export const waitingLine = (): string => t('match.log.waitingLine');

function ScoreRow({ log, title, score, testID }: { log: MatchLog; title: string; score: Score; testID: string }) {
  const styles = useStyles();
  return (
    <View style={styles.row} testID={testID}>
      <Text variant="callout" tone="inkMuted">
        {title}
      </Text>
      <Text variant="headline" tabular>{scoreLine(sideLabel(log, 'a'), score.a, score.b, sideLabel(log, 'b'))}</Text>
    </View>
  );
}

export function ScoreMismatch({ log, onChange }: { log: MatchLog; onChange: () => void }) {
  const { t } = useTranslation();
  const styles = useStyles();
  const left = triesLeft(log);
  return (
    <View style={styles.wrap} testID="log-score-mismatch">
      <Text variant="display" accessibilityRole="header">
        {t('match.log.scoresDiffer')}
      </Text>
      <Card>
        <View style={styles.rows}>
          {log.myEntry ? <ScoreRow log={log} title={t('match.log.yourScore')} score={log.myEntry} testID="log-score-mine" /> : null}
          {log.theirEntry ? <ScoreRow log={log} title={t('match.log.theirCaptain')} score={log.theirEntry} testID="log-score-theirs" /> : null}
        </View>
      </Card>
      <Text variant="callout" tone="danger" accessibilityRole="alert">
        {mismatchLine()}
      </Text>
      <Text variant="callout" tone="inkMuted" tabular testID="log-score-tries">
        {tCount('match.log.triesLeft', left)}
      </Text>
      <View style={styles.actions}>
        <Button label={t('match.log.changeScore')} onPress={onChange} testID="log-score-change" />
        {bothTeams(log) ? <MessageCaptainButton matchId={log.matchId} /> : null}
      </View>
    </View>
  );
}

/** A game between two teams: each side has one. */
function bothTeams(log: MatchLog): boolean {
  return log.sides.length === 2 && log.sides.every((one) => !!one.teamId);
}

export function ScoreWaiting({ log, onChange, onOpenMatch }: { log: MatchLog; onChange: () => void; onOpenMatch: () => void }) {
  const { t } = useTranslation();
  const styles = useStyles();
  return (
    <View style={styles.wrap} testID="log-score-waiting">
      <Text variant="display" accessibilityRole="header">
        {t('match.log.scoreLogged')}
      </Text>
      {log.myEntry ? (
        <Card>
          <ScoreRow log={log} title={t('match.log.yourScore')} score={log.myEntry} testID="log-score-mine" />
        </Card>
      ) : null}
      <Text variant="callout" tone="inkMuted">
        {waitingLine()}
      </Text>
      <View style={styles.actions}>
        <Button label={t('match.openMatch')} onPress={onOpenMatch} testID="post-match-open-match" />
        <Button label={t('match.log.changeScore')} variant="secondary" onPress={onChange} testID="log-score-change" />
      </View>
    </View>
  );
}

const useStyles = makeStyles(() => ({
  wrap: { gap: space.lg, padding: space.lg },
  rows: { gap: space.md },
  row: { gap: space.xs },
  // R4c: pills that fit their labels, side by side when they fit.
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
}));
