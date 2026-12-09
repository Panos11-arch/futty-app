// S21: the Profile's "Dream teams" row (image 19, last card), one label per
// format: 5 · 6 · 7 · 9 · 11 (decided 28 November). A saved team's label is
// selected. Your own: a saved team opens its view, an empty one the edit
// screen. Someone else's: their saved teams open, empty ones are disabled,
// and the row hides when they have none. The labels look like Chip but say
// "5-a-side dream team" to VoiceOver (Chip speaks its visible label only).
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { Banner } from '@/components/ui/banner';
import { Card } from '@/components/ui/card';
import { DISABLED_OPACITY, MIN_TOUCH } from '@/components/ui/foundation';
import { SectionHeader } from '@/components/ui/section-header';
import { SkeletonBlock } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { DREAM_FORMATS, type DreamFormat } from '@/lib/dream-teams';
import { useTranslation } from '@/lib/i18n';
import { gameFormatLabel } from '@/lib/i18n/game-format';
import { makeStyles } from '@/lib/theme';
import type { DreamSummaryState } from '@/lib/use-dream-team';

export type DreamTeamsRowProps = {
  state: DreamSummaryState;
  /** The signed-in player's own profile. */
  own: boolean;
  /** Someone else's profile id; omitted on your own. */
  profileId?: string;
  onRetry: () => void;
};

export function openDreamTeam(format: DreamFormat, saved: boolean, own: boolean, profileId?: string) {
  if (own && !saved) {
    router.push({ pathname: '/dream-team/edit/[format]', params: { format: String(format) } });
    return;
  }
  router.push({
    pathname: '/dream-team/[format]',
    params: own || !profileId ? { format: String(format) } : { format: String(format), profileId },
  });
}

export function DreamTeamsRow({ state, own, profileId, onRetry }: DreamTeamsRowProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const saved = new Set(state.status === 'ready' ? state.summary.filter((item) => item.saved).map((item) => item.format) : []);
  if (!own && (state.status !== 'ready' || saved.size === 0)) return null;

  return (
    <View style={styles.section} testID="profile-dream-teams">
      <SectionHeader title={t('games.dream.teams')} />
      {state.status === 'loading' ? (
        <View testID="profile-dream-teams-skeleton">
          <SkeletonBlock width="100%" height={MIN_TOUCH} />
        </View>
      ) : state.status === 'error' ? (
        <Banner tone="danger" message={t('games.dream.teamsFailed')} action={{ label: t('games.tryAgain'), onPress: onRetry }} />
      ) : (
        <Card style={styles.labels}>
          {DREAM_FORMATS.map((format) => {
            const isSaved = saved.has(format);
            const disabled = !own && !isSaved;
            return (
              <Pressable
                key={format}
                testID={`profile-dream-team-${format}`}
                accessibilityRole="button"
                accessibilityLabel={t('games.dream.formatTeam', { format: gameFormatLabel(format) })}
                accessibilityState={{ selected: isSaved, disabled }}
                disabled={disabled}
                onPress={() => openDreamTeam(format, isSaved, own, profileId)}
                style={({ pressed }) => [
                  styles.slot,
                  disabled && styles.disabled,
                  pressed && styles.pressed,
                ]}>
                <View
                  testID={`profile-dream-team-${format}-circle`}
                  style={[styles.circle, isSaved && styles.saved]}>
                  <Text variant="headline" tone={isSaved ? 'greenInk' : 'ink'} tabular>
                    {String(format)}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </Card>
      )}
    </View>
  );
}

const CIRCLE = controlSize.circle.md + space.xs;

const useStyles = makeStyles(({ colors }) => ({
  section: { gap: space.md },
  labels: { flexDirection: 'row' },
  // Five equal slots, a circle in each (06 Profile).
  slot: { flex: 1, minHeight: MIN_TOUCH, alignItems: 'center', justifyContent: 'center' },
  circle: {
    width: CIRCLE,
    height: CIRCLE,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saved: { backgroundColor: colors.green },
  disabled: { opacity: DISABLED_OPACITY },
  pressed: { opacity: 0.8 },
}));
