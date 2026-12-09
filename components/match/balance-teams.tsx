// Balance teams on the match page (docs/specs/match-record.md decision
// 1f.5; 05-product section 4). Only the booker of a pickup sees it, before
// the sides lock. balance_match_teams splits the players by level and
// returns each side's average, shown here; the page then reloads the sides.
// R4c: each side is a pill row with its circle in front and the average as
// a small grey pill; the button fits its label.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { PlayerPillRow } from '@/components/match/page-section';
import { TeamBadge } from '@/components/match/team-badge';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { StatusPill } from '@/components/ui/status-pill';
import { controlSize, space } from '@/constants/futty-theme';
import { describeLevelError, STALE_LEVEL_ERRORS } from '@/lib/match/level-errors';
import { formatLevel, type BalancedTeams } from '@/lib/match/levels';
import { balanceMatchTeams } from '@/lib/match/levels-api';
import { t, useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';

export type BalanceTeamsProps = {
  matchId: string;
  /** The side labels, e.g. Bibs and Non-bibs. */
  labels: { a: string; b: string };
  onBalanced: () => void;
};

/** N4b-5c: read when shown, in the language shown then. */
const average = (side: BalancedTeams['sideA']) =>
  side.players.length === 0 || side.average === null
    ? t('stats.teams.balance.noPlayers')
    : t('stats.teams.balance.average', { level: formatLevel(side.average) });

const count = (n: number) => tCount('stats.teams.balance.players', n);

export function BalanceTeams({ matchId, labels, onBalanced }: BalanceTeamsProps) {
  useTranslation();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BalancedTeams | null>(null);

  const balance = async () => {
    setSending(true);
    setError(null);
    const { result: teams, error: balanceError } = await balanceMatchTeams(matchId);
    setSending(false);
    if (balanceError || !teams) {
      setError(describeLevelError(balanceError ?? { message: '' }));
      if (balanceError && STALE_LEVEL_ERRORS.has(balanceError.message)) onBalanced();
      return;
    }
    setResult(teams);
    onBalanced();
  };

  return (
    <View style={styles.stack} testID="balance-teams">
      {result ? (
        <View testID="balance-result" style={styles.list}>
          <SideRow label={labels.a} side={result.sideA} testID="balance-side-a" />
          <SideRow label={labels.b} side={result.sideB} testID="balance-side-b" />
        </View>
      ) : null}
      {error ? <Banner tone="danger" message={error} /> : null}
      <Button
        label={result ? t('stats.teams.balance.again') : t('stats.teams.balance.button')}
        variant={result ? 'secondary' : 'primary'}
        onPress={balance}
        loading={sending}
        testID="balance-teams-button"
      />
    </View>
  );
}

function SideRow({ label, side, testID }: { label: string; side: BalancedTeams['sideA']; testID: string }) {
  return (
    <PlayerPillRow
      name={label}
      subtitle={count(side.players.length)}
      circle={<TeamBadge name={label} size={controlSize.circle.md} />}
      trailing={<StatusPill label={average(side)} size="sm" testID={`${testID}-average`} />}
      accessibilityLabel={t('stats.teams.balance.sideSpoken', { label, players: count(side.players.length), average: average(side) })}
      testID={testID}
    />
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.md },
  list: { gap: space.xs },
});
