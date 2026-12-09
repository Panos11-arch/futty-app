// P4b: a La Rouleta round (design canvas row 2, screen 6). A group round
// (1 to 3) is its heading, its time and where it is now (the minute while
// it's played, FT once over, Next), then its two games, one per pitch.
// Round 4 is the finals: the final (1st v 2nd, pitch 1) and the third-place
// game (3rd v 4th, pitch 2), with their places until the table fills them,
// and "Waiting for scores" until every group game has a score.
//
// Each game is a match card (components/competition/match-card.tsx): the
// facts as grey pills (one each), the two teams, and the score or kick-off
// time in a night pill, with the shootout under it. A score a captain entered
// that isn't confirmed yet says so. The viewer's team name is bold. A game
// with a match opens it (that's where its score is logged).
import { router } from 'expo-router';
import { View } from 'react-native';

import { MatchCard } from '@/components/competition/match-card';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { t as translate, useTranslation } from '@/lib/i18n';
import { formatKickoff } from '@/lib/match/format';
import {
  pitchName,
  type RouletaGame,
  type RouletaPitch,
  type RouletaRound,
  type RouletaSide,
  type RoundTiming,
} from '@/lib/match/la-rouleta-games';
import { formatScore, scoreSpeech } from '@/lib/match/score-format';
import { shootoutText } from '@/lib/match/tournament-api';
import { makeStyles } from '@/lib/theme';

type GameProps = {
  game: RouletaGame;
  pitches: RouletaPitch[];
  myTeamIds: string[];
  /** The finals' leading facts: "Final" or "Third place". */
  stageLabel?: string;
};

function TeamName({ side, placeholder, mine, testID }: { side: RouletaSide | null; placeholder: string; mine: boolean; testID: string }) {
  const styles = useStyles();
  return (
    <Text
      variant={mine ? 'headline' : 'callout'}
      tone={side ? 'ink' : 'inkMuted'}
      style={styles.name}
      testID={testID}>
      {side?.name ?? placeholder}
    </Text>
  );
}

/** 1st and 2nd play the final; 3rd and 4th the third-place game. */
const PLACES = {
  final: ['laRouleta.games.place1', 'laRouleta.games.place2'],
  third: ['laRouleta.games.place3', 'laRouleta.games.place4'],
} as const;

function placeLabel(game: RouletaGame, home: boolean): string {
  return translate(PLACES[game.stage === 'final' ? 'final' : 'third'][home ? 0 : 1]);
}

export function RouletaGameCard({ game, pitches, myTeamIds, stageLabel }: GameProps) {
  const { t } = useTranslation();
  const home = game.home?.name ?? placeLabel(game, true);
  const away = game.away?.name ?? placeLabel(game, false);
  const scored = game.score !== null;
  const pens = game.score ? shootoutText({ homePens: game.score.pensA, awayPens: game.score.pensB }) : null;
  const unconfirmed = game.score !== null && !game.score.confirmed;
  const pitch = pitchName(pitches, game.pitch);
  const facts = [stageLabel ?? '', stageLabel ? formatKickoff(game.kickoffAt) : '', pitch ?? '', unconfirmed ? t('laRouleta.games.notConfirmed') : ''];
  const label = [
    ...facts,
    scored ? scoreSpeech(home, game.score!.a, game.score!.b, away) : `${home}, ${away}`,
    pens ?? '',
  ]
    .filter((s) => s.trim())
    .join(', ');
  const open = game.matchId ? () => router.push({ pathname: '/match/[id]', params: { id: game.matchId! } }) : undefined;
  return (
    <View>
      <MatchCard
        testID={`la-rouleta-game-${game.gameNo}`}
        accessibilityLabel={label}
        onPress={open}
        facts={facts}
        score={scored ? formatScore(game.score!.a, game.score!.b) : formatKickoff(game.kickoffAt)}
        under={
          pens ? (
            <Text variant="caption" tone="inkMuted" tabular testID={`la-rouleta-game-${game.gameNo}-pens`}>
              {pens}
            </Text>
          ) : undefined
        }
        home={
          <TeamName
            side={game.home}
            placeholder={home}
            mine={game.home !== null && myTeamIds.includes(game.home.teamId)}
            testID={`la-rouleta-game-${game.gameNo}-home`}
          />
        }
        away={
          <TeamName
            side={game.away}
            placeholder={away}
            mine={game.away !== null && myTeamIds.includes(game.away.teamId)}
            testID={`la-rouleta-game-${game.gameNo}-away`}
          />
        }
      />
    </View>
  );
}

/** Where a round is: its minute while live, FT once over, Next. */
function timingPill(timing: RoundTiming, minute: number | null) {
  if (timing === 'live' && minute !== null) {
    return { label: translate('laRouleta.games.minute', { minute }), tone: 'positive' as const };
  }
  if (timing === 'done') return { label: translate('leagues.status.ft'), tone: 'neutral' as const };
  if (timing === 'next') return { label: translate('laRouleta.games.next'), tone: 'info' as const };
  return null;
}

export function RoundCard({
  round,
  timing,
  minute,
  pitches,
  myTeamIds,
}: {
  round: RouletaRound;
  timing: RoundTiming;
  /** The minute being played, while live. */
  minute: number | null;
  pitches: RouletaPitch[];
  myTeamIds: string[];
}) {
  const { t } = useTranslation();
  const styles = useStyles();
  const pill = timingPill(timing, minute);
  return (
    <View testID={`la-rouleta-round-${round.round}`} style={styles.round}>
      <View style={styles.head}>
        <Text variant="headline" accessibilityRole="header" style={styles.heading}>
          {t('laRouleta.games.round', { number: round.round })}
        </Text>
        <StatusPill label={formatKickoff(round.kickoffAt)} size="sm" testID={`la-rouleta-round-${round.round}-time`} />
        {pill ? (
          <StatusPill label={pill.label} tone={pill.tone} size="sm" testID={`la-rouleta-round-${round.round}-${timing}`} />
        ) : null}
      </View>
      {round.games.map((g) => (
        <RouletaGameCard key={g.gameNo} game={g} pitches={pitches} myTeamIds={myTeamIds} />
      ))}
    </View>
  );
}

export function FinalsCard({
  round,
  timing,
  minute,
  waiting,
  pitches,
  myTeamIds,
}: {
  round: RouletaRound;
  timing: RoundTiming;
  minute: number | null;
  /** Not every group game has a score yet: the finals' teams aren't known. */
  waiting: boolean;
  pitches: RouletaPitch[];
  myTeamIds: string[];
}) {
  const { t } = useTranslation();
  const styles = useStyles();
  const pill = timingPill(timing, minute);
  return (
    <View testID="la-rouleta-finals" style={styles.round}>
      {pill ? (
        <View style={styles.head}>
          <StatusPill label={pill.label} tone={pill.tone} size="sm" testID={`la-rouleta-finals-${timing}`} />
        </View>
      ) : null}
      {waiting ? (
        <Text variant="callout" tone="inkMuted" testID="la-rouleta-waiting">
          {t('laRouleta.games.waitingForScores')}
        </Text>
      ) : null}
      {round.games.map((g) => (
        <RouletaGameCard
          key={g.gameNo}
          game={g}
          pitches={pitches}
          myTeamIds={myTeamIds}
          stageLabel={g.stage === 'final' ? t('leagues.tournament.final') : t('laRouleta.games.thirdPlace')}
        />
      ))}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  round: { gap: space.sm },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs },
  heading: { marginRight: space.xs },
  name: { textAlign: 'center' },
}));
