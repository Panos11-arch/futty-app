// S8 Profile tab, "Recent games" (Futty Redesign 2, 06 Profile): the newest games from
// my_profile_recent. Each row: the result, "Side 4 : 1 Side", venue and
// day, the player's goals and assists, and the rating when it may be shown.
// A row opens the match page; a named team opens its team page; "All
// games" opens the whole history (/previous-games?view=all, bug hunt 15
// Dec, bug 10; it used to open the log-your-score list). Hidden with no games.
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { ResultCircle } from '@/components/match/result-circle';
import { StackedSectionHeader } from '@/components/match/stacked-section-header';
import { Banner } from '@/components/ui/banner';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { goalsAssistsLabel, recentGameWhere, type ProfileRecentGame } from '@/lib/match/profile-summary-api';
import { formatScore } from '@/lib/match/score-format';
import type { Loadable } from '@/lib/match/use-match-result';
import { formatMatchRating, RATING_BAND_COLOURS, ratingBand } from '@/lib/match/rating';
import { makeStyles, useTheme } from '@/lib/theme';

export type ProfileRecentGamesProps = {
  state: Loadable<{ games: ProfileRecentGame[] }>;
  onRetry: () => void;
};

const openAllGames = () => router.push({ pathname: '/previous-games', params: { view: 'all' } });
const openTeam = (teamId: string) => router.push({ pathname: '/team-profile', params: { teamId } });

function TeamName({ name, teamId }: { name: string; teamId: string | null }) {
  const styles = useStyles();
  const { t } = useTranslation();
  if (!teamId) return <Text variant="body">{name}</Text>;
  return (
    <Pressable
      testID="profile-recent-team"
      accessibilityRole="link"
      accessibilityLabel={t('match.fixtures.openTeam', { name })}
      onPress={() => openTeam(teamId)}
      hitSlop={space.sm}
      style={({ pressed }) => pressed && styles.pressed}>
      <Text variant="body">{name}</Text>
    </Pressable>
  );
}

/** The rating as a star pill in its band's colours. */
function RatingPill({ rating }: { rating: number }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const look = RATING_BAND_COLOURS[ratingBand(rating)];
  const shown = formatMatchRating(rating);
  return (
    <View
      testID="profile-recent-rating"
      accessible
      accessibilityLabel={t('stats.profile.recent.ratingLabel', { rating: shown })}
      style={[styles.rating, { backgroundColor: colors[look.fill] }]}>
      <IconSymbol name="star" size={STAR} color={colors[look.ink]} />
      <Text variant="callout" tabular style={{ color: colors[look.ink] }}>
        {shown}
      </Text>
    </View>
  );
}

const STAR = 16;

/** One past game; also the rows of the whole history (profile-history-list). */
export function GameRow({ game }: { game: ProfileRecentGame }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const ga = goalsAssistsLabel(game.goals, game.assists);
  const score = formatScore(game.goals_for, game.goals_against);
  const where = recentGameWhere(game);
  return (
    <Pressable
      testID="profile-recent-row"
      accessibilityRole="button"
      accessibilityLabel={t(ga ? 'stats.profile.recent.rowWithGoalsLabel' : 'stats.profile.recent.rowLabel', {
        team: game.label,
        score,
        opponent: game.opponent_label,
        where,
        goals: ga,
      })}
      onPress={() => router.push({ pathname: '/match/[id]', params: { id: game.match_id } })}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <ResultCircle result={game.result} />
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
  const { t } = useTranslation();
  if (state.status === 'ready' && state.games.length === 0) return null;
  return (
    <View style={styles.section} testID="profile-recent">
      {/* Bug hunt 15 Dec, bug 21: at 200% All games goes under the title. */}
      <StackedSectionHeader
        title={t('stats.profile.recent.title')}
        action={
          state.status === 'ready'
            ? { label: t('stats.profile.recent.allGames'), onPress: openAllGames, testID: 'profile-all-games' }
            : undefined
        }
      />
      {state.status === 'loading' ? (
        <View testID="profile-recent-skeleton">
          <SkeletonText lines={3} />
        </View>
      ) : state.status === 'error' ? (
        <Banner tone="danger" message={t('stats.profile.recent.loadFailed')} action={{ label: t('ui.tryAgain'), onPress: onRetry }} />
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
