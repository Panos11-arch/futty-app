// Home's "Recent results" (decided by Panos, 30 November), under Upcoming
// matches: the player's last 3 results (score, sides, day), each opening its
// match page. Hidden when there are none; a skeleton while loading; one line
// with Try again when it fails (spec 15 section 0.7). Home polish (Panos,
// 11 December): only the latest result; it asks for 2 so «See all» (Your
// activity → Matches) shows when there is more than one. The section in
// leagues (spec 15 section 0.2.1): a circle on the header, a leagues hairline.
// No chart symbol in icon-mapping.ts: doc.text.fill, a score sheet.
import { router } from 'expo-router';
import { Fragment } from 'react';
import { Pressable, View } from 'react-native';

import { FactPill, FactRow } from '@/components/booking/booking-pills';
import { InlineError } from '@/components/home/inline-error';
import { useReloadOn, useReloadOnRefocus } from '@/components/home/refresh';
import { spokenForm } from '@/components/match/form-chips';
import { ResultCircle } from '@/components/match/result-circle';
import { ResultScoreLine } from '@/components/match/result-score-line';
import { Card } from '@/components/ui/card';
import type { Feature } from '@/components/ui/feature-colours';
import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { SectionHeader } from '@/components/ui/section-header';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { hairline, radius, space } from '@/constants/futty-theme';
import { formatMatchDate } from '@/lib/match/format';
import { useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';
import { resultKindLabel, resultLine, useRecentResults, type RecentResult } from '@/lib/use-recent-results';

/** How many results Home shows; the rest are in Your activity → Matches. */
export const RECENT_RESULTS_SHOWN = 1;
/** One more than shown, so Home knows whether there are more. */
export const RECENT_RESULTS_ASKED = RECENT_RESULTS_SHOWN + 1;

const openMatches = () => router.push('/account/activity/matches');

export function RecentResults({ refreshSignal }: { refreshSignal: number }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const results = useRecentResults(RECENT_RESULTS_ASKED);

  // A score logged on the after-game screens shows on the way back.
  useReloadOnRefocus(results.reload);
  useReloadOn(refreshSignal, results.reload);

  if (results.status === 'loading') {
    return (
      <View testID="home-recent-results-skeleton" style={styles.section}>
        <SkeletonText lines={1} variant="headline" />
        <SkeletonText lines={3} />
      </View>
    );
  }
  if (results.status === 'error') {
    return (
      <View style={styles.section}>
        <SectionHeader title={t('home.recent.title')} />
        <InlineError message={t('home.recent.loadError')} onRetry={results.reload} />
      </View>
    );
  }
  if (results.results.length === 0) return null;

  return (
    <View testID="home-recent-results" style={styles.section}>
      <SectionHeader
        title={t('home.recent.title')}
        feature="leagues"
        icon="doc.text.fill"
        action={
          results.results.length > RECENT_RESULTS_SHOWN ? { label: t('home.seeAll'), onPress: openMatches } : undefined
        }
      />
      <RecentResultRows
        results={results.results.slice(0, RECENT_RESULTS_SHOWN)}
        testIDPrefix="home-recent-result"
        pills
        feature="leagues"
        testID="home-recent-results-card"
      />
    </View>
  );
}

/** The rows of a results list: "Bibs 3–1 Non-bibs", "Pickup game · Sun 29
 *  Nov"; a match opens its page, and each team name its team page (S22 b).
 *  Home and Your activity (Recent results and Matches) share them. Games
 *  recorded before the match system have no page. */
export function RecentResultRows({
  results,
  testIDPrefix,
  formatDay = formatMatchDate,
  pills = false,
  feature,
  testID,
}: {
  results: RecentResult[];
  testIDPrefix: string;
  formatDay?: (iso: string) => string;
  /** Home (R2): the player's W/D/L circle, and the kind and day as grey pills. */
  pills?: boolean;
  /** Home: the card's hairline in its section's feature colour. */
  feature?: Feature;
  testID?: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Card padded={false} feature={feature} testID={testID}>
      {results.map((result, i) => {
        const line = resultLine(result);
        const kind = resultKindLabel(result);
        const day = formatDay(result.playedAt);
        const sub = `${kind} · ${day}`;
        // Only a game the player was in has a result of their own.
        const own = pills ? result.result : undefined;
        const matchId = result.matchId;
        const circle = own ? <ResultCircle result={own} /> : null;
        const text = (
          <View style={styles.text}>
            <ResultScoreLine result={result} idPrefix={testIDPrefix} />
            {pills ? (
              <FactRow>
                <FactPill label={kind} />
                <FactPill label={day} />
              </FactRow>
            ) : (
              <Text variant="callout" tone="inkMuted">
                {sub}
              </Text>
            )}
          </View>
        );
        return (
          <Fragment key={result.key}>
            {i > 0 ? <View style={styles.divider} /> : null}
            {matchId ? (
              <Pressable
                testID={`${testIDPrefix}-${result.key}`}
                accessibilityRole="button"
                accessibilityLabel={[line, own ? spokenForm(own) : null, sub].filter(Boolean).join(', ')}
                onPress={() => router.push({ pathname: '/match/[id]', params: { id: matchId } })}
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              >
                {circle}
                {text}
                <View style={styles.chevron}>
                  <IconSymbol name="chevron.right" size={ICON.small} color={colors.ink} />
                </View>
              </Pressable>
            ) : (
              <View testID={`${testIDPrefix}-${result.key}`} style={styles.row}>
                {circle}
                {text}
              </View>
            )}
          </Fragment>
        );
      })}
    </Card>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  section: { gap: space.md },
  divider: { height: hairline, backgroundColor: colors.border, marginLeft: space.lg },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: MIN_TOUCH,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  chevron: {
    width: space.xxl,
    height: space.xxl,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.8 },
  text: { flex: 1, gap: space.xs },
}));
