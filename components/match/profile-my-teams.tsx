// S8 Profile tab, "My teams" (image 19; spec 15 section 0.9: Play's Teams
// moves here). Each row opens the team page. "New team" (the pill, or the
// button when there's no team yet) opens the same New team sheet as
// Community (R4e, Panos, 4 December); once a team is made, My teams reloads
// and shows it, and Profile stays where it is. Team Power waits for S14b, so
// the row shows the player's role and the team's area.
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { FactPill, FactRow } from '@/components/booking/booking-pills';
import { InitialsBadge } from '@/components/community/initials-badge';
import { NewTeamSheet } from '@/components/community/new-team-sheet';
import { TeamBadge } from '@/components/match/team-badge';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { SkeletonText } from '@/components/ui/skeleton';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { cityName, teamSubtitle } from '@/lib/match/profile-summary-api';
import { makeStyles, useTheme } from '@/lib/theme';
import type { MyTeam } from '@/lib/use-my-teams';

export type MyTeamsState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; teams: MyTeam[] };

export function ProfileMyTeams({ state, onRetry }: { state: MyTeamsState; onRetry: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const empty = state.status === 'ready' && state.teams.length === 0;
  const [newTeamOpen, setNewTeamOpen] = useState(false);
  const newTeam = () => setNewTeamOpen(true);

  return (
    <View style={styles.section} testID="profile-teams">
      <View style={styles.header}>
        <Text variant="headline" accessibilityRole="header">
          {t('stats.profile.teams.title')}
        </Text>
        {!empty ? (
          <Pressable
            testID="profile-new-team"
            accessibilityRole="button"
            accessibilityLabel={t('community.newTeam.title')}
            onPress={newTeam}
            style={({ pressed }) => [styles.headerAction, pressed && styles.pressed]}>
            <StatusPill testID="profile-new-team-pill" label={t('community.newTeam.title')} tone="positive" icon="plus" />
          </Pressable>
        ) : null}
      </View>

      {state.status === 'loading' ? (
        <View testID="profile-teams-skeleton">
          <SkeletonText lines={2} />
        </View>
      ) : state.status === 'error' ? (
        <Banner tone="danger" message={t('stats.profile.teams.loadFailed')} action={{ label: t('stats.profile.tryAgain'), onPress: onRetry }} />
      ) : empty ? (
        <View style={styles.empty}>
          <Text variant="callout" tone="inkMuted">
            {t('leagues.overview.noTeam')}
          </Text>
          <Button label={t('community.newTeam.title')} variant="secondary" onPress={newTeam} testID="profile-new-team" />
        </View>
      ) : (
        state.teams.map(({ team, role }) => {
          const subtitle = teamSubtitle(role, team.city);
          return (
            <Pressable
              key={team.id}
              testID="profile-team-row"
              accessibilityRole="button"
              accessibilityLabel={subtitle ? t('stats.profile.teams.rowLabel', { name: team.name, details: subtitle }) : team.name}
              onPress={() => router.push({ pathname: '/team-profile', params: { teamId: team.id } })}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
              {team.kit_colour ? (
                <TeamBadge name={team.name} kitColour={team.kit_colour} size={controlSize.circle.md} />
              ) : (
                <InitialsBadge name={team.name} tone="night" />
              )}
              <View style={styles.text}>
                <Text variant="headline" numberOfLines={1}>
                  {team.name}
                </Text>
                <FactRow>
                  {role === 'captain' ? (
                    <View style={styles.captain}>
                      <Text variant="callout" style={styles.captainText}>
                        {teamSubtitle(role, null)}
                      </Text>
                    </View>
                  ) : role ? (
                    <FactPill label={teamSubtitle(role, null)} />
                  ) : null}
                  {team.city ? <FactPill label={cityName(team.city)} /> : null}
                </FactRow>
              </View>
              <View style={styles.chevron}>
                <IconSymbol name="chevron.right" size={ICON.small} color={colors.ink} />
              </View>
            </Pressable>
          );
        })
      )}

      <NewTeamSheet visible={newTeamOpen} onClose={() => setNewTeamOpen(false)} onCreated={onRetry} />
    </View>
  );
}

const useStyles = makeStyles(({ colors, hairline }) => ({
  section: { gap: space.md },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.card,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  text: { flex: 1, gap: space.xs },
  captain: {
    alignSelf: 'flex-start',
    paddingHorizontal: space.md,
    paddingVertical: space.xs + 2,
    borderRadius: radius.pill,
    backgroundColor: colors.night,
  },
  // Green text only on night (spec 15 section 0.2).
  captainText: { color: colors.green },
  chevron: {
    width: space.xxl,
    height: space.xxl,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headerAction: { minHeight: MIN_TOUCH, justifyContent: 'center' },
  empty: { gap: space.md, alignItems: 'flex-start' },
  pressed: { opacity: 0.8 },
}));
