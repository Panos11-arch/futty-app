// S21: building your dream team in one format, after SofaScore's "Create
// your team" in Futty's style (no budget, bank, deadline, logos or sponsor
// strip). "Your 5-a-side", "Players 0/5" (red until full, then green), the
// formation, the pitch with the goalkeeper at the top, the bench, a
// full-width Auto-fill, and Save. Tap an empty spot to search players of its
// position; tap a filled one to Replace or Remove it; drag one spot onto
// another to swap. Saving works at any time (decided 28 November); the
// server checks everything again.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { DreamBoard } from '@/components/dream-team/dream-board';
import { FootballerSearchSheet } from '@/components/dream-team/footballer-search-sheet';
import { FootballerSheet } from '@/components/dream-team/footballer-sheet';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { EmptyState } from '@/components/ui/empty-state';
import { SkeletonBlock } from '@/components/ui/skeleton';
import { StickyActionBar } from '@/components/ui/sticky-action-bar';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { useAuth } from '@/lib/auth';
import {
  autofillLineup,
  dreamErrorMessage,
  fetchAutofill,
  type Footballer,
  FORMATIONS,
  formatTitle,
  type Lineup,
  lineupFromPlayers,
  parseFormat,
  place,
  type Position,
  removeSlot,
  saveDreamTeam,
  starterCount,
  swapSlots,
} from '@/lib/dream-teams';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';
import { useDreamTeam } from '@/lib/use-dream-team';

type Target = { slot: string; position: Position | null };

export default function DreamTeamEditScreen() {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors, type } = useTheme();
  const params = useLocalSearchParams<{ format?: string; from?: string }>();
  const format = parseFormat(params.format);
  const { user } = useAuth();
  const team = useDreamTeam({ profileId: user?.id ?? null }, format);

  const [formation, setFormation] = useState<string>(format ? FORMATIONS[format][0] : '');
  const [lineup, setLineup] = useState<Lineup>({});
  const [searchFor, setSearchFor] = useState<Target | null>(null);
  const [selected, setSelected] = useState<Target | null>(null);
  const replaceNext = useRef<Target | null>(null);
  const [saving, setSaving] = useState(false);
  const [filling, setFilling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  // Start from the saved team, once.
  useEffect(() => {
    if (started.current || team.status !== 'ready' || !format) return;
    started.current = true;
    if (team.team.formation) setFormation(team.team.formation);
    setLineup(lineupFromPlayers(team.team.players));
  }, [team, format]);

  const title = format ? formatTitle(format, null) : t('games.dream.title');
  const count = starterCount(lineup);
  const full = format !== null && count >= format;
  const inTeam = useMemo(
    () =>
      Object.values(lineup)
        .filter((f): f is Footballer => Boolean(f))
        .map((f) => f.id),
    [lineup],
  );
  const shown = selected ? (lineup[selected.slot] ?? null) : null;

  const onPressSlot = useCallback(
    (slot: string, position: Position | null) => {
      if (lineup[slot]) setSelected({ slot, position });
      else setSearchFor({ slot, position });
    },
    [lineup],
  );
  const onSwap = useCallback((from: string, to: string) => setLineup((l) => swapSlots(l, from, to)), []);

  const onPick = (footballer: Footballer) => {
    if (!searchFor) return;
    setLineup((l) => place(l, searchFor.slot, footballer));
    setSearchFor(null);
  };

  const autofill = async () => {
    if (!format) return;
    setFilling(true);
    setError(null);
    try {
      setLineup(await autofillLineup(format, formation, lineup, fetchAutofill));
    } catch (e) {
      setError(e instanceof Error ? e.message : dreamErrorMessage(''));
    }
    setFilling(false);
  };

  const save = async () => {
    if (!format) return;
    setSaving(true);
    setError(null);
    const result = await saveDreamTeam(format, formation, lineup);
    setSaving(false);
    if (result.error !== null) {
      setError(result.error);
      return;
    }
    haptic.success();
    if (params.from === 'view' && router.canGoBack()) router.back();
    else router.replace({ pathname: '/dream-team/[format]', params: { format: String(format) } });
  };

  let body;
  if (!format || team.status === 'missing') {
    body = <EmptyState icon="tshirt.fill" message={t('games.dream.notFound')} action={{ label: t('games.dream.goBack'), onPress: () => router.back() }} />;
  } else if (team.status === 'loading') {
    body = (
      <View testID="dream-team-edit-skeleton">
        <SkeletonBlock width="100%" height={space.xxl * 12} />
      </View>
    );
  } else if (team.status === 'error') {
    body = <Banner tone="danger" message={team.message} action={{ label: t('ui.tryAgain'), onPress: team.reload }} />;
  } else {
    body = (
      <>
        <View style={styles.header}>
          <Text variant="headline">{t('games.dream.players')}</Text>
          {/* R4c: the count in a small pill, on the light background of its tone. */}
          <View style={[styles.countPill, full ? styles.countFull : styles.countShort]} testID="dream-team-count-pill">
            <Text variant="headline" tabular tone={full ? 'positive' : 'danger'} testID="dream-team-count">
              {`${count}/${format}`}
            </Text>
          </View>
        </View>
        {/* R4c: the formation switch as pill chips; the picked one is filled and reports selected. */}
        <View style={styles.chips} accessibilityLabel={t('games.dream.formation')}>
          {FORMATIONS[format].map((f) => (
            <Chip
              key={f}
              label={f}
              tabular
              selected={f === formation}
              onPress={() => setFormation(f)}
              testID={`dream-team-formation-${f}`}
            />
          ))}
        </View>
        <DreamBoard
          format={format}
          formation={formation}
          lineup={lineup}
          onPressSlot={onPressSlot}
          onSwap={onSwap}
        />
        {error ? <Banner tone="danger" message={error} /> : null}
        <Button
          label={t('games.dream.autofill')}
          variant="secondary"
          loading={filling}
          disabled={full}
          onPress={autofill}
          testID="dream-team-autofill"
        />
      </>
    );
  }

  return (
    <View style={styles.screen} testID="dream-team-edit">
      <Stack.Screen
        options={{
          title,
          headerShown: true,
          headerStyle: { backgroundColor: colors.canvas },
          headerTintColor: colors.ink,
          headerTitleStyle: { fontFamily: type.headline.fontFamily, color: colors.ink },
          headerBackButtonDisplayMode: 'minimal',
        }}
      />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {body}
      </ScrollView>
      {team.status === 'ready' && format ? (
        <StickyActionBar actionLabel={t('games.dream.save')} onPress={save} loading={saving} actionTestID="dream-team-save" />
      ) : null}
      <FootballerSearchSheet
        visible={searchFor !== null}
        position={searchFor?.position ?? null}
        inTeam={inTeam}
        onPick={onPick}
        onClose={() => setSearchFor(null)}
      />
      <FootballerSheet
        footballer={shown}
        onClose={() => {
          replaceNext.current = null;
          setSelected(null);
        }}
        // iOS can't present a sheet while this one's Modal is still up, so
        // Replace closes it and the search opens once it has gone.
        onReplace={() => {
          replaceNext.current = selected;
          setSelected(null);
        }}
        onDismissed={() => {
          const target = replaceNext.current;
          replaceNext.current = null;
          if (target) setSearchFor(target);
        }}
        onRemove={() => {
          if (selected) setLineup((l) => removeSlot(l, selected.slot));
        }}
      />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl },
  header: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  countPill: { paddingHorizontal: space.md, paddingVertical: space.xs / 2, borderRadius: radius.pill },
  countFull: { backgroundColor: colors.greenSoft },
  countShort: { backgroundColor: colors.dangerLight },
}));
