// One competition on the Matches tab (sofascore-05; Futty Redesign 2, R4b):
// a card with the badge circle, name, area as a grey pill and the pin star in
// a circle, then each fixture as Community's score block: both team circles
// and names, the score or kick-off time in a small night pill in the middle.
import { Pressable, View } from 'react-native';

import { ScorePill } from '@/components/competition/score-pill';
import { CompetitionBadge } from '@/components/match/night-header';
import { Avatar } from '@/components/ui/avatar';
import { Card } from '@/components/ui/card';
import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { keepLastWords } from '@/lib/community-feed';
import { competitionBadge } from '@/lib/match/league-directory';
import { fixtureStatusLabel, type DayFixture, type FixtureGroup } from '@/lib/match/day-fixtures';
import { formatScore, scoreSpeech } from '@/lib/match/score-format';
import { makeStyles, useTheme } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';

const TEAM_CIRCLE = controlSize.circle.md;

function TeamSide({ team, onOpenTeam, mine }: { team: DayFixture['home_team']; onOpenTeam: (id: string) => void; mine: boolean }) {
  const { t } = useTranslation();
  const styles = useStyles();
  const { fonts } = useTheme();
  if (!team) {
    return (
      <View style={styles.side}>
        <Avatar name={t('match.fixtures.tbc')} size={TEAM_CIRCLE} />
        <Text variant="callout" tone="inkMuted" style={styles.name}>
          {t('match.fixtures.tbc')}
        </Text>
      </View>
    );
  }
  return (
    <Pressable
      testID={`matches-team-${team.id}`}
      accessibilityRole="link"
      accessibilityLabel={t('match.fixtures.openTeam', { name: team.name })}
      onPress={() => onOpenTeam(team.id)}
      style={({ pressed }) => [styles.side, pressed && styles.pressed]}>
      <Avatar name={team.name} size={TEAM_CIRCLE} />
      <Text variant="callout" style={[styles.name, mine && { fontFamily: fonts.body.bold }]}>
        {keepLastWords(team.name)}
      </Text>
    </Pressable>
  );
}

function FixtureRow({
  fixture,
  myTeamIds,
  onOpenFixture,
  onOpenTeam,
}: {
  fixture: DayFixture;
  myTeamIds: Set<string>;
  onOpenFixture: (id: string) => void;
  onOpenTeam: (id: string) => void;
}) {
  const { t } = useTranslation();
  const styles = useStyles();
  const status = fixtureStatusLabel(fixture);
  const done = fixture.status === 'completed';
  const home = fixture.home_team?.name ?? t('match.fixtures.tbc');
  const away = fixture.away_team?.name ?? t('match.fixtures.tbc');
  const teams =
    done && fixture.home_score !== null && fixture.away_score !== null
      ? scoreSpeech(home, fixture.home_score, fixture.away_score, away)
      : t('match.versus', { a: home, b: away });
  const pill = done ? formatScore(fixture.home_score, fixture.away_score) : status;
  return (
    <View style={styles.fixture}>
      <TeamSide team={fixture.home_team} onOpenTeam={onOpenTeam} mine={!!fixture.home_team && myTeamIds.has(fixture.home_team.id)} />
      <Pressable
        testID={`matches-fixture-${fixture.id}`}
        accessibilityRole="button"
        accessibilityLabel={t('match.fixtures.rowLabel', { status: status === 'FT' ? t('match.fixtures.fullTime') : status, teams })}
        onPress={() => onOpenFixture(fixture.id)}
        style={({ pressed }) => [styles.middle, pressed && styles.pressed]}>
        <ScorePill text={pill} testID={`matches-score-${fixture.id}`} />
        {done ? <StatusPill label={status} size="sm" testID={`matches-status-${fixture.id}`} /> : null}
      </Pressable>
      <TeamSide team={fixture.away_team} onOpenTeam={onOpenTeam} mine={!!fixture.away_team && myTeamIds.has(fixture.away_team.id)} />
    </View>
  );
}

export type FixtureGroupCardProps = {
  group: FixtureGroup;
  myTeamIds: Set<string>;
  onTogglePin: () => void;
  onOpenFixture: (id: string) => void;
  onOpenTeam: (id: string) => void;
};

export function FixtureGroupCard({ group, myTeamIds, onTogglePin, onOpenFixture, onOpenTeam }: FixtureGroupCardProps) {
  const { t } = useTranslation();
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Card testID={`matches-group-${group.key}`}>
      <View style={styles.header}>
        <CompetitionBadge label={competitionBadge(group.scope, group.format)} />
        <View style={styles.headerText} accessible accessibilityRole="header">
          <Text variant="headline">{keepLastWords(group.name)}</Text>
          <View style={styles.facts}>
            <StatusPill label={group.area} size="sm" testID={`matches-area-${group.key}`} />
          </View>
        </View>
        <Pressable
          testID={`matches-star-${group.key}`}
          accessibilityRole="button"
          accessibilityLabel={group.pinned ? t('match.fixtures.unpin', { name: group.name }) : t('match.fixtures.pin', { name: group.name })}
          accessibilityState={{ selected: group.pinned }}
          onPress={onTogglePin}
          style={({ pressed }) => [styles.star, group.pinned && styles.starOn, pressed && styles.pressed]}>
          {/* Pinned is filled night, its star green (green only ever on night). */}
          <IconSymbol name="star.fill" size={ICON.small} color={group.pinned ? colors.green : colors.inkMuted} />
        </Pressable>
      </View>
      <View style={styles.fixtures}>
        {group.fixtures.map((fixture) => (
          <FixtureRow key={fixture.id} fixture={fixture} myTeamIds={myTeamIds} onOpenFixture={onOpenFixture} onOpenTeam={onOpenTeam} />
        ))}
      </View>
    </Card>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  headerText: { flex: 1, gap: space.xs },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  star: {
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  starOn: { backgroundColor: colors.night },
  fixtures: { marginTop: space.md, gap: space.sm },
  fixture: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.card,
    backgroundColor: colors.fill,
  },
  side: { flex: 1, minHeight: MIN_TOUCH, alignItems: 'center', justifyContent: 'center', gap: space.sm },
  name: { textAlign: 'center' },
  middle: { flexShrink: 0, alignItems: 'center', gap: space.xs, minHeight: MIN_TOUCH, justifyContent: 'center' },
  pressed: { opacity: 0.7 },
}));
