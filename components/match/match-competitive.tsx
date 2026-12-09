// Game type on the match page: Competitive or Friendly (decided by Panos
// 25 November, docs/specs/match-record.md decision 1l item 11). Every game is
// Competitive by default. Everyone in the match sees which it is; the booker
// (in a named game either captain) can switch it while the match is
// scheduled and before kickoff (set_match_competitive checks again); after
// that it is read-only. A Friendly game never moves levels.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Banner } from '@/components/ui/banner';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { t, useTranslation } from '@/lib/i18n';
import { describeLevelError, STALE_LEVEL_ERRORS } from '@/lib/match/level-errors';
import { competitiveView } from '@/lib/match/levels';
import { setMatchCompetitive } from '@/lib/match/levels-api';
import type { ResultMatch } from '@/lib/match/result';
import type { Side } from '@/lib/match/types';

export type MatchCompetitiveProps = {
  match: ResultMatch;
  /** The side the viewer captains, or null. */
  captainSide: Side | null;
  onChanged: () => void;
  now?: number;
};

type Choice = 'competitive' | 'friendly';

/** N4b-5a: the labels are read when shown, in the language shown then. */
const OPTIONS: { value: Choice; readonly label: string }[] = [
  {
    value: 'competitive',
    get label() {
      return t('match.type.competitive');
    },
  },
  {
    value: 'friendly',
    get label() {
      return t('match.type.friendly');
    },
  },
];

export function MatchCompetitive({ match, captainSide, onChanged, now = Date.now() }: MatchCompetitiveProps) {
  const { t } = useTranslation();
  const view = competitiveView(match, captainSide, now);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const change = async (choice: Choice) => {
    const competitive = choice === 'competitive';
    if (sending || competitive === view.isCompetitive) return;
    setSending(true);
    setError(null);
    const { error: changeError } = await setMatchCompetitive(match.match.id, competitive);
    setSending(false);
    if (changeError) {
      setError(describeLevelError(changeError));
      if (STALE_LEVEL_ERRORS.has(changeError.message)) onChanged();
      return;
    }
    onChanged();
  };

  return (
    <View style={styles.stack} testID="match-competitive">
      {/* R4c: the game type as a small pill. */}
      <StatusPill
        label={view.isCompetitive ? t('match.type.competitive') : t('match.type.friendly')}
        tone={view.isCompetitive ? 'info' : 'neutral'}
        testID="competitive-label"
      />
      <Text variant="callout" tone="inkMuted">
        {view.isCompetitive ? t('match.type.countsLine') : t('match.type.friendlyLine')}
      </Text>
      {view.editable ? (
        <View style={styles.stack} testID="competitive-switch">
          <SegmentedControl
            options={OPTIONS}
            value={view.isCompetitive ? 'competitive' : 'friendly'}
            onChange={change}
            accessibilityLabel={t('match.type.switchLabel')}
          />
        </View>
      ) : null}
      {error ? <Banner tone="danger" message={error} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.sm },
});
