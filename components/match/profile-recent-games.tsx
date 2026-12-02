// S8 Profile tab, "Recent games" (Futty Redesign 2, 06 Profile): the newest games from
// my_profile_recent. Each row: the result, "Side 4 : 1 Side", venue and
// day, the player's goals and assists, and the rating when it may be shown.
// A row opens the match page; a named team opens its team page; "All
// games" opens Previous games (spec 15 section 0.9). Hidden with no games.
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { FormChip, formLabel, spokenForm } from '@/components/match/form-chips';
import { Banner } from '@/components/ui/banner';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { SectionHeader } from '@/components/ui/section-header';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space, type ColorName } from '@/constants/futty-theme';
import { goalsAssistsLabel, recentGameWhere, type ProfileRecentGame } from '@/lib/match/profile-summary-api';
import type { Loadable } from '@/lib/match/use-match-result';
import { formatMatchRating, RATING_BAND_COLOURS, ratingBand } from '@/lib/match/rating';
import type { FormResult } from '@/lib/match/types';
import { makeStyles, useTheme } from '@/lib/theme';

export type ProfileRecentGamesProps = {
  state: Loadable<{ games: ProfileRecentGame[] }>;
  onRetry: () => void;
};

const openTeam = (teamId: string) => router.push({ pathname: '/team-profile', params: { teamId } });

function TeamName({ name, teamId }: { name: string; teamId: string | null }) {
  const styles = useStyles();
  if (!teamId) return <Text variant="body">{name}</Text>;
  return (
    <Pressable
      testID="profile-recent-team"
      accessibilityRole="link"
      accessibilityLabel={`Open ${name}`}
      onPress={() => openTeam(teamId)}
      hitSlop={space.sm}
      style={({ pressed }) => pressed && styles.pressed}>
      <Text variant="body">{name}</Text>
    </Pressable>
  );
}

/** W, D or L as a 44-point circle. Colour-blind friendly keeps its shapes, and a forfeit its words. */
function ResultCircle({ result }: { result: FormResult }) {
  const styles = useStyles();
  const { colors, colourBlind } = useTheme();
  if (colourBlind || result === 'L_forfeit') return <FormChip result={result} />;
  const look = RESULT_LOOKS[result];
  return (
    <View
      testID="form-chip"
      accessible
      accessibilityLabel={spokenForm(result)}
      style={[styles.circle, { backgroundColor: colors[look.fill] }]}>
      <Text variant="headline" style={{ color: colors[look.ink] }}>
        {formLabel(result)}
      </Text>
    </View>
  );
}

const RESULT_LOOKS: Record<'W' | 'D' | 'L', { fill: ColorName; ink: ColorName }> = {
  W: { fill: 'formWin', ink: 'onFormWin' },
  D: { fill: 'formDraw', ink: 'onFormDraw' },
  L: { fill: 'formLoss', ink: 'onFormLoss' },
};

/** The rating as a star pill in its band's colours. */
function RatingPill({ rating }: { rating: number }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const look = RATING_BAND_COLOURS[ratingBand(rating)];
  const shown = formatMatchRating(rating);
  return (
    <View
      testID="profile-recent-rating"
      accessible
      accessibilityLabel={`Rating ${shown}`}
      style={[styles.rating, { backgroundColor: colors[look.fill] }]}>
      <IconSymbol name="star" size={STAR} color={colors[look.ink]} />
      <Text variant="callout" tabular style={{ color: colors[look.ink] }}>
        {shown}
      </Text>
    </View>
  );
}

const STAR = 16;

function GameRow({ game }: { game: ProfileRecentGame }) {
  const styles = useStyles();
  const ga = goalsAssistsLabel(game.goals, game.assists);
  const score = `${game.goals_for ?? '–'} : ${game.goals_against ?? '–'}`;
  const where = recentGameWhere(game);
  return (
    <Pressable
      testID="profile-recent-row"
      accessibilityRole="button"
      accessibilityLabel={`${game.label} ${score} ${game.opponent_label}, ${where}${ga ? `, ${ga}` : ''}`}
      onPress={() => router.push({ pathname: '/match/[id]', params: { id: game.match_id } })}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <View style={styles.result}>
        <ResultCircle result={game.result} />
      </View>
      <View style={styles.middle}>
        <View style={styles.scoreLine}>
          <TeamName name={game.label} teamId={game.team_id} />
          <Text variant="body" tabular>
            {score}
          </Text>
          <TeamName name={game.opponent_label} teamId={game.opponent_team_id} />
        </View>
        {where ? (
          <Text variant="callout" tone="inkMuted" numberOfLines={1}>
            {where}
          </Text>
        ) : null}
      </View>
      <View style={styles.right}>
        {game.rating !== null ? <RatingPill rating={game.rating} /> : null}
        {ga ? (
          <Text variant="caption" tone="inkMuted" tabular>
            {ga}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

export function ProfileRecentGames({ state, onRetry }: ProfileRecentGamesProps) {
  const styles = useStyles();
  if (state.status === 'ready' && state.games.length === 0) return null;
  return (
    <View style={styles.section} testID="profile-recent">
      <SectionHeader
        title="Recent games"
        action={
          state.status === 'ready'
            ? { label: 'All games', onPress: () => router.push('/previous-games'), testID: 'profile-all-games' }
            : undefined
        }
      />
      {state.status === 'loading' ? (
        <View testID="profile-recent-skeleton">
          <SkeletonText lines={3} />
        </View>
      ) : state.status === 'error' ? (
        <Banner tone="danger" message="Recent games couldn’t load." action={{ label: 'Try again', onPress: onRetry }} />
      ) : (
        state.games.map((g) => <GameRow key={g.match_id} game={g} />)
      )}
    </View>
  );
}

const useStyles = makeStyles(({ colors, hairline }) => ({
  section: { gap: space.md },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: MIN_TOUCH,
    padding: space.md,
    borderRadius: radius.card,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  result: { minWidth: controlSize.circle.md, alignItems: 'center' },
  circle: {
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rating: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.pill,
  },
  middle: { flex: 1, gap: space.xs / 2 },
  scoreLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.xs },
  right: { alignItems: 'flex-end', gap: space.xs },
  pressed: { opacity: 0.8 },
}));
