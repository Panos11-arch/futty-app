import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AuthField } from '@/components/auth-form';
import { useTextScale } from '@/components/games/use-text-scale';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space, tabular } from '@/constants/futty-theme';
import { submitFixtureScore, type Fixture } from '@/lib/fixtures';
import { useTranslation } from '@/lib/i18n';
import { describeLeagueError } from '@/lib/league-errors';

/** Shared by the home screen, the League tab's "Your fixtures" teaser, and
 *  the full upcoming-fixtures list — same submit form wherever
 *  canLogFixtureScore says a captain can log this fixture's result. Futty
 *  Redesign 2 (R4b): the scores are 48 pt pills that widen with the text
 *  size, and Log score is an in-card pill that wraps under them when needed. */
export function FixtureScoreForm({ fixture, onSubmitted }: { fixture: Fixture; onSubmitted: () => void }) {
  const { t } = useTranslation();
  const [homeScore, setHomeScore] = useState('');
  const [awayScore, setAwayScore] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { scale } = useTextScale();
  const inputWidth = { width: Math.ceil(SCORE_WIDTH * Math.max(1, scale)) };

  async function submit() {
    if (!homeScore.trim() || !awayScore.trim() || busy) return;

    setBusy(true);
    setError(null);
    const { error: submitError } = await submitFixtureScore(fixture.id, Number(homeScore), Number(awayScore));
    setBusy(false);

    if (submitError) {
      setError(describeLeagueError(submitError));
    } else {
      setHomeScore('');
      setAwayScore('');
      onSubmitted();
    }
  }

  const homeName = fixture.home_team?.name ?? t('match.found.team');
  const awayName = fixture.away_team?.name ?? t('match.found.team');

  return (
    <View style={styles.form}>
      <Text variant="callout">{t('match.fixtures.versusLine', { home: homeName, away: awayName })}</Text>
      <View style={styles.inputsRow}>
        <AuthField
          value={homeScore}
          onChangeText={setHomeScore}
          placeholder="0"
          keyboardType="number-pad"
          accessibilityLabel={t('match.fixtures.teamScore', { name: homeName })}
          style={[styles.scoreInput, inputWidth]}
        />
        <Text variant="body" tone="inkMuted">
          –
        </Text>
        <AuthField
          value={awayScore}
          onChangeText={setAwayScore}
          placeholder="0"
          keyboardType="number-pad"
          accessibilityLabel={t('match.fixtures.teamScore', { name: awayName })}
          style={[styles.scoreInput, inputWidth]}
        />
        <Button
          label={t('match.fixtures.logScore')}
          size="sm"
          onPress={submit}
          disabled={!homeScore.trim() || !awayScore.trim()}
          loading={busy}
        />
      </View>
      {error ? (
        <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

/** A score box's width at 100% text. */
const SCORE_WIDTH = space.xxl * 2;

const styles = StyleSheet.create({
  form: { gap: space.sm },
  inputsRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  scoreInput: {
    minHeight: controlSize.input,
    borderRadius: radius.pill,
    textAlign: 'center',
    paddingHorizontal: space.sm,
    ...tabular,
  },
});
