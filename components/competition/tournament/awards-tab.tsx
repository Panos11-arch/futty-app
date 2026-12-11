// Tournament awards (Panos, 11 December; brief from the "Futty dark mode
// palettes" canvas, «Βραβεία & Γλώσσα» page; match-record.md 1n item 5 and
// 1o item 10): a finished tournament's Awards tab. The Golden Boot card (it
// opens the scorers list) and the Star of the tournament card, each with its
// winner and a small Premium pill; under them, the rule in two lines. A
// signed-in player skipped only for Premium first sees "You'd have won…" with
// Go Premium. Every number, name and winner comes from get_competition_awards.
import { router } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import { useOpenPlayer } from '@/components/friends/profile-sheet';
import { FeaturePill, TintCircle } from '@/components/home/tint-circle';
import { Avatar } from '@/components/ui/avatar';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FEATURE_LOOK, type Feature } from '@/components/ui/feature-colours';
import { ICON } from '@/components/ui/foundation';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { useAuth } from '@/lib/auth';
import { useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { myWouldHaveWon, type WouldHaveWon } from '@/lib/match/awards';
import { competitionPlayerLook, type CompetitionPlayer } from '@/lib/match/competition-api';
import { formatMatchRating } from '@/lib/match/rating';
import { useCompetitionAwards } from '@/lib/match/use-competition';
import { makeStyles, useTheme } from '@/lib/theme';
import { useTextScale } from '@/lib/use-text-scale';

/** The Golden Boot's icon: soccerball until the boot icon PR merges (Anghelo, 11 December). One line to swap. */
export const GOLDEN_BOOT_ICON: IconSymbolName = 'soccerball';

/** Where Go Premium leads, as the Player stats tab's card does. */
export function openPremium() {
  router.push('/account/premium');
}

/** The small Premium pill beside a winner (Premium's purple, as in the design),
 *  and for a skipped player a lock with «Χωρίς Premium» in muted words. */
export function PremiumMark({ eligible, testID }: { eligible: boolean; testID?: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  return eligible ? (
    <FeaturePill label={t('leagues.awards.premium')} feature="teamOfWeek" testID={testID} />
  ) : (
    <View testID={testID} accessible accessibilityLabel={t('leagues.awards.noPremium')} style={styles.noPremium}>
      <IconSymbol name="lock.fill" size={ICON.small} color={colors.muted} />
      <Text variant="caption" tone="muted">
        {t('leagues.awards.noPremium')}
      </Text>
    </View>
  );
}

type Winner = CompetitionPlayer & { teamName: string | null };

/** A winner's row: avatar, name with the Premium pill, team; the number on the right (under the text from 120%). */
function WinnerRow({
  player,
  value,
  unit,
  feature,
  link = true,
}: {
  player: Winner;
  value: string;
  unit: string;
  feature: Feature;
  /** false inside a card that is itself a button (the Golden Boot opens the scorers). */
  link?: boolean;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { large } = useTextScale();
  const openPlayer = useOpenPlayer();
  const { t } = useTranslation();
  return (
    <View style={[styles.winner, large && styles.winnerLarge]} testID={`awards-winner-${player.profileId}`}>
      <View style={styles.who}>
        <Avatar name={player.name} kit={competitionPlayerLook(player)} size={44} />
        <View style={styles.flex}>
          <View style={styles.nameLine}>
            {link ? (
              <Text
                variant="headline"
                accessibilityRole="link"
                accessibilityLabel={t('leagues.open', { name: player.name })}
                onPress={() => openPlayer(player.profileId)}>
                {player.name}
              </Text>
            ) : (
              <Text variant="headline">{player.name}</Text>
            )}
            <PremiumMark eligible testID={`awards-premium-${player.profileId}`} />
          </View>
          {player.teamName ? (
            <Text variant="callout" tone="muted">
              {player.teamName}
            </Text>
          ) : null}
        </View>
      </View>
      <View style={[styles.value, large && styles.valueLarge]}>
        <Text variant="number" tabular style={{ color: colors[FEATURE_LOOK[feature].ink] }}>
          {value}
        </Text>
        <Text variant="caption" tone="muted">
          {unit}
        </Text>
      </View>
    </View>
  );
}

/** One award card: the feature's Soft with its Line, the icon circle and the capital label (its own key). */
function AwardCard({
  feature,
  icon,
  label,
  testID,
  onPress,
  accessibilityLabel,
  children,
}: {
  feature: Feature;
  icon: IconSymbolName;
  label: string;
  testID: string;
  onPress?: () => void;
  accessibilityLabel?: string;
  children: React.ReactNode;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const look = FEATURE_LOOK[feature];
  return (
    <Card
      testID={testID}
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      style={[styles.award, { backgroundColor: colors[look.soft], borderColor: colors[look.line] }]}>
      <View style={styles.labelRow}>
        <TintCircle icon={icon} tone={feature} />
        <Text variant="caption" style={[styles.flex, { color: colors[look.ink] }]}>
          {label}
        </Text>
      </View>
      {children}
    </Card>
  );
}

/** "You'd have won…": only the signed-in player skipped for Premium sees it. */
function WouldHaveWonCard({ item }: { item: WouldHaveWon }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const look = FEATURE_LOOK.teamOfWeek;
  const { colors } = useTheme();
  const boot = item.award === 'goldenBoot';
  return (
    <Card
      testID={`awards-would-win-${item.award}`}
      style={[styles.award, { backgroundColor: colors[look.soft], borderColor: colors[look.line] }]}>
      <View style={styles.labelRow}>
        <TintCircle icon="crown.fill" tone="teamOfWeek" />
        <Text variant="headline" accessibilityRole="header" style={styles.flex}>
          {t(boot ? 'leagues.awards.wouldWinBoot' : 'leagues.awards.wouldWinStar')}
        </Text>
      </View>
      <Text variant="body">
        {item.award === 'goldenBoot'
          ? tCount('leagues.awards.wouldGoals', item.goals)
          : t('leagues.awards.wouldRating', { rating: formatMatchRating(item.rating) })}
      </Text>
      <Text variant="body">{t('leagues.awards.wouldOnly')}</Text>
      {/* Full width inside the card, as the design shows (my call to follow it; listed for Panos). */}
      <Button
        label={t('premiumToPlay.goPremium')}
        fullWidth
        onPress={openPremium}
        testID={`awards-would-win-${item.award}-premium`}
      />
    </Card>
  );
}

export function AwardsTab({ tournamentId, onOpenScorers }: { tournamentId: string; onOpenScorers: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const { user } = useAuth();
  const awards = useCompetitionAwards(tournamentId, null);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    await awards.reload();
    setRefreshing(false);
  };
  const data = awards.status === 'ready' ? awards.awards : null;
  const boot = data?.goldenBoot ?? null;
  const star = data?.player ?? null;
  const would = myWouldHaveWon(data, user?.id ?? null);

  return (
    <ScrollView
      testID="tournament-awards"
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      {awards.status === 'loading' ? (
        <Card testID="tournament-awards-loading">
          <SkeletonText lines={4} />
        </Card>
      ) : awards.status === 'error' ? (
        <Banner
          tone="danger"
          message={t('leagues.overview.awardsFailed')}
          action={{ label: t('ui.tryAgain'), onPress: () => void awards.reload() }}
        />
      ) : (
        <>
          {would.map((item) => (
            <WouldHaveWonCard key={item.award} item={item} />
          ))}
          <Text variant="title" accessibilityRole="header">
            {t('leagues.awards.title')}
          </Text>
          <AwardCard
            feature="leagues"
            icon={GOLDEN_BOOT_ICON}
            label={t('leagues.awards.goldenBootLabel')}
            testID="awards-golden-boot"
            onPress={onOpenScorers}
            accessibilityLabel={
              boot && boot.winners.length > 0
                ? tCount('leagues.awards.bootA11y', boot.winners[0].goals, {
                    names: boot.winners.map((w) => w.name).join(', '),
                  })
                : t('leagues.awards.bootA11yNone')
            }>
            {boot && boot.winners.length > 0 ? (
              boot.winners.map((w) => (
                <WinnerRow
                  key={w.profileId}
                  player={w}
                  value={String(w.goals)}
                  unit={tCount('leagues.awards.goals', w.goals)}
                  feature="leagues"
                  link={false}
                />
              ))
            ) : (
              <Text variant="callout" tone="muted">
                {boot && boot.list.length === 0 ? t('leagues.awards.noScorers') : t('leagues.awards.noWinner')}
              </Text>
            )}
          </AwardCard>
          <AwardCard feature="teamOfWeek" icon="star.fill" label={t('leagues.awards.starLabel')} testID="awards-star">
            {star ? (
              <WinnerRow
                player={star}
                value={formatMatchRating(star.rating)}
                unit={t('leagues.awards.rating')}
                feature="teamOfWeek"
              />
            ) : (
              <Text variant="callout" tone="muted">
                {t('leagues.awards.noWinner')}
              </Text>
            )}
          </AwardCard>
          <View style={styles.rules} testID="awards-rules">
            <IconSymbol name="lock.fill" size={ICON.small} color={colors.muted} />
            <View style={styles.flex}>
              <Text variant="caption" tone="muted">
                {t('leagues.awards.rulesPremium')}
              </Text>
              <Text variant="caption" tone="muted">
                {t('leagues.awards.rulesEveryone')}
              </Text>
            </View>
          </View>
        </>
      )}
    </ScrollView>
  );
}

const useStyles = makeStyles(() => ({
  content: { gap: space.lg, padding: space.lg, paddingBottom: space.xxl * 3 },
  award: { borderWidth: 1, gap: space.md },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  winner: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  winnerLarge: { flexDirection: 'column', alignItems: 'stretch' },
  who: { flexDirection: 'row', alignItems: 'center', gap: space.md, flex: 1 },
  flex: { flex: 1, gap: space.xs },
  value: { alignItems: 'flex-end' },
  valueLarge: { alignItems: 'flex-start' },
  nameLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  noPremium: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  rules: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
}));
