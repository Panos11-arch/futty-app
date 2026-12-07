// E1 decisions 2-4 (image 20, phone 2): Sign up your team. The team name is
// checked as he types ("[name] is free." / "This team name already exists.",
// the R4e rule: once in all of Futty, case and spacing ignored), the squad
// rules card says the server's 11 and 18, and "Sign up and invite players"
// makes a NEW team he captains, signed up at once with a free kit colour
// (efek_sign_up), then opens Invite players. The server checks it all again.
import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EfekHeader } from '@/components/match/efek-header';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import { space } from '@/constants/futty-theme';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import { describeEfekError, efekInviteHref, efekTeamHref, signUpEfekTeam } from '@/lib/match/efek-api';
import { useEfekTournament } from '@/lib/match/use-efek';
import { useTeamNameCheck } from '@/lib/teams';
import { makeStyles } from '@/lib/theme';

export default function EfekSignUpScreen() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const efek = useEfekTournament();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const check = useTeamNameCheck(name);
  const trimmed = name.trim();

  const tournament = efek.state.status === 'ready' ? efek.state.data : null;
  const taken = check?.taken === true;
  const fieldError = taken ? t('efek.nameTaken') : (error ?? undefined);
  const helper = check && !taken ? t('efek.nameFree', { name: trimmed }) : undefined;

  async function signUp() {
    if (!tournament || busy) return;
    if (!trimmed) {
      setError(describeEfekError('name_required'));
      return;
    }
    setBusy(true);
    setError(null);
    const r = await signUpEfekTeam(tournament.id, trimmed);
    setBusy(false);
    if ('error' in r) {
      haptic.error();
      setError(describeEfekError(r.error));
      return;
    }
    haptic.success();
    router.replace(efekInviteHref(r.teamId));
  }

  return (
    <View style={styles.screen} testID="efek-sign-up-screen">
      <EfekHeader title={t('efek.signUpTitle')} testID="efek-sign-up-header" />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {efek.state.status === 'loading' ? (
            <Card testID="efek-sign-up-loading">
              <SkeletonText lines={4} />
            </Card>
          ) : efek.state.status === 'error' || !tournament ? (
            <Banner
              tone="danger"
              message={t('efek.loadFailed')}
              action={{ label: t('efek.tryAgain'), onPress: efek.reload }}
            />
          ) : tournament.myTeamId ? (
            <Card style={styles.card} testID="efek-sign-up-in-team">
              <Text variant="body">{t('efek.errors.already_in_efek_team')}</Text>
              <Button
                testID="efek-sign-up-open-team"
                label={t('efek.openTeam')}
                variant="secondary"
                onPress={() => router.replace(efekTeamHref(tournament.myTeamId!))}
              />
            </Card>
          ) : !tournament.signUpOpen ? (
            <Banner tone="info" message={t('efek.errors.registration_closed')} />
          ) : (
            <>
              <Card style={styles.card}>
                <TextField
                  testID="efek-sign-up-name"
                  label={t('efek.teamName')}
                  value={name}
                  onChangeText={(v) => {
                    setName(v);
                    setError(null);
                  }}
                  maxLength={40}
                  autoCapitalize="words"
                  autoCorrect={false}
                  helper={helper}
                  error={fieldError}
                />
              </Card>
              <Card style={styles.card} testID="efek-sign-up-rules">
                <Text variant="headline" accessibilityRole="header">
                  {t('efek.squadTitle')}
                </Text>
                {[
                  t('efek.rulesSize', {
                    fewest: tournament.minPlayers - 1,
                    most: tournament.maxPlayers - 1,
                    min: tournament.minPlayers,
                    max: tournament.maxPlayers,
                  }),
                  t('efek.rulesOneTeam'),
                  t('efek.rulesCaptain'),
                ].map((line) => (
                  <Text key={line} variant="callout" tone="inkMuted">
                    {line}
                  </Text>
                ))}
              </Card>
            </>
          )}
        </ScrollView>
        {tournament && tournament.signUpOpen && !tournament.myTeamId ? (
          <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, space.lg) }]}>
            <Button
              testID="efek-sign-up-submit"
              label={t('efek.signUpAndInvite')}
              size="lg"
              fullWidth
              loading={busy}
              disabled={busy || taken}
              onPress={() => void signUp()}
            />
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  content: { padding: space.lg, gap: space.md, paddingBottom: space.xxl },
  card: { gap: space.sm },
  bar: { paddingHorizontal: space.lg, paddingTop: space.sm, backgroundColor: colors.canvas },
}));
