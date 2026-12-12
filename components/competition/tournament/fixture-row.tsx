// S10A: one tournament match in a list (SofaScore 12, 13): the Cyprus day
// and its status (the kick-off time, FT, or AP after penalties), both teams
// with their kit badges, the score, and the shootout ("AP 4 : 3") when there
// was one. The row opens the match once it has one. Futty Redesign 2 (R4b):
// a match card (match-card.tsx) with the score or time in a night pill.
import { router } from 'expo-router';
import { View } from 'react-native';

import { MatchCard } from '@/components/competition/match-card';
import { KitTeamLink } from '@/components/competition/tournament/kit-team-link';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import {
  fixtureDateLabel,
  fixtureStatusLabel,
  shootoutText,
  type TournamentFixture,
} from '@/lib/match/tournament-api';
import { formatScore, scoreSpeech } from '@/lib/match/score-format';
import { makeStyles } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';
import { useEfekTimes } from '@/lib/calendar/event-time-context';

export function FixtureRow({ fixture }: { fixture: TournamentFixture; first?: boolean }) {
  const styles = useStyles();
  // Bug hunt 12 Dec (bug 11): an EFEK tournament's days and times in UK time.
  const shown = { efek: useEfekTimes() };
  const { t } = useTranslation();
  const done = fixture.status === 'completed';
  const homeWon = done && fixture.winnerTeamId != null && fixture.winnerTeamId === fixture.homeTeamId;
  const awayWon = done && fixture.winnerTeamId != null && fixture.winnerTeamId === fixture.awayTeamId;
  const shootout = shootoutText(fixture);
  const home = fixture.homeTeamName ?? t('leagues.matches.tbd');
  const away = fixture.awayTeamName ?? t('leagues.matches.tbd');
  const open = fixture.matchId ? () => router.push({ pathname: '/match/[id]', params: { id: fixture.matchId! } }) : undefined;
  const status = fixtureStatusLabel(fixture, shown);
  const scored = fixture.homeScore != null && fixture.awayScore != null;
  const label = [
    fixtureDateLabel(fixture, shown),
    status,
    scored ? scoreSpeech(home, fixture.homeScore!, fixture.awayScore!, away) : `${home}, ${away}`,
    shootout ?? '',
  ]
    .filter((s) => s.trim())
    .join(', ');
  return (
    <View style={styles.item}>
      <MatchCard
        testID={`tournament-match-${fixture.fixtureId}`}
        accessibilityLabel={label}
        onPress={open}
        facts={[fixtureDateLabel(fixture, shown), scored ? status : '']}
        score={scored ? formatScore(fixture.homeScore, fixture.awayScore) : status}
        under={
          shootout ? (
            <Text variant="caption" tone="inkMuted" tabular testID={`tournament-match-pens-${fixture.fixtureId}`}>
              {shootout}
            </Text>
          ) : undefined
        }
        home={
          <KitTeamLink
            stacked
            teamId={fixture.homeTeamId}
            name={home}
            kitColour={fixture.homeKitColour}
            bold={homeWon}
            tone={awayWon ? 'inkMuted' : 'ink'}
          />
        }
        away={
          <KitTeamLink
            stacked
            teamId={fixture.awayTeamId}
            name={away}
            kitColour={fixture.awayKitColour}
            bold={awayWon}
            tone={homeWon ? 'inkMuted' : 'ink'}
          />
        }
      />
    </View>
  );
}

const useStyles = makeStyles(() => ({
  item: { marginBottom: space.sm },
}));
