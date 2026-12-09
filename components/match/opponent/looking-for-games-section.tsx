// S20C: "Looking for games" on the team page, captain only: a switch, the
// saved settings in one line, Edit (the sheet) and the team's level for its
// first format ("provisional" when the server says so). Switching on with
// nothing saved opens the sheet; the server checks the captain and every field.
import { useCallback, useEffect, useState } from 'react';
import { Switch, View } from 'react-native';

import { Button, Card, SkeletonText, Text } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import {
  fetchCityCentres,
  fetchLookingForGames,
  fetchTeamLevel,
  levelText,
  lookingComplete,
  lookingSummary,
  setLookingForGames,
  type LookingForGames,
  type LookingForGamesInput,
} from '@/lib/match/opponent';
import { makeStyles, useTheme } from '@/lib/theme';
import { useVenues } from '@/lib/use-venues';

import { LookingForGamesSheet } from './looking-for-games-sheet';

type Loaded = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; row: LookingForGames | null };

export function LookingForGamesSection({ teamId }: { teamId: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const [saved, setSaved] = useState<Loaded>({ status: 'loading' });
  const [cities, setCities] = useState<string[]>([]);
  const venues = useVenues({ liveOnly: true });
  const [level, setLevel] = useState<{ level: number | null; provisional: boolean } | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setSaved({ status: 'loading' });
    fetchLookingForGames(teamId).then(
      (row) => setSaved({ status: 'ready', row }),
      (e: Error) => setSaved({ status: 'error', message: e.message }),
    );
  }, [teamId]);

  useEffect(() => {
    load();
    fetchCityCentres().then(setCities, () => setCities([]));
  }, [load]);

  const row = saved.status === 'ready' ? saved.row : null;
  const firstFormat = row?.formats[0] ?? null;
  useEffect(() => {
    if (!firstFormat) {
      setLevel(null);
      return;
    }
    let live = true;
    fetchTeamLevel(teamId, firstFormat).then(
      (l) => live && setLevel(l),
      () => live && setLevel(null),
    );
    return () => {
      live = false;
    };
  }, [teamId, firstFormat]);

  async function save(input: LookingForGamesInput, fromSheet: boolean) {
    setBusy(true);
    setError(null);
    const result = await setLookingForGames(teamId, input);
    setBusy(false);
    if ('error' in result) {
      haptic.error();
      setError(result.error);
      return;
    }
    haptic.success();
    if (fromSheet) setOpen(false);
    load();
  }

  function openSheet() {
    setError(null);
    setOpen(true);
  }

  function toggle(on: boolean) {
    if (on && !lookingComplete(row)) {
      openSheet();
      return;
    }
    if (!row) return;
    save(
      {
        enabled: on,
        formats: row.formats,
        cities: row.cities,
        venueIds: row.venue_ids,
        days: row.days,
        timeFrom: row.time_from.slice(0, 5),
        timeTo: row.time_to.slice(0, 5),
      },
      false,
    );
  }

  if (saved.status === 'loading') {
    return (
      <Card testID="team-looking-for-games-loading">
        <SkeletonText lines={2} />
      </Card>
    );
  }
  if (saved.status === 'error') {
    return (
      <Card>
        <View style={styles.group}>
          <Text variant="callout" tone="danger">
            {saved.message}
          </Text>
          <Button label={t('stats.opponent.tryAgain')} variant="secondary" onPress={load} fullWidth testID="team-looking-for-games-retry" />
        </View>
      </Card>
    );
  }

  const enabled = row?.enabled === true;
  return (
    <Card>
      <View style={styles.group}>
        <View style={styles.row}>
          <View style={styles.flex}>
            <Text variant="headline">{t('stats.opponent.looking.title')}</Text>
            {row && lookingComplete(row) ? (
              <Text variant="callout" tone="inkMuted" testID="team-looking-for-games-summary">
                {lookingSummary(row)}
              </Text>
            ) : null}
          </View>
          <Switch
            testID="team-looking-for-games"
            accessibilityLabel={t('stats.opponent.looking.title')}
            value={enabled}
            disabled={busy}
            onValueChange={toggle}
            trackColor={{ true: colors.green, false: colors.border }}
            thumbColor={colors.surface}
          />
        </View>
        {level ? (
          <Text variant="callout" testID="team-level">
            {t('profile.level', { level: levelText(level.level, level.provisional) })}
          </Text>
        ) : null}
        {row ? (
          <Button label={t('stats.opponent.looking.edit')} variant="secondary" size="compact" onPress={openSheet} testID="team-looking-for-games-edit" />
        ) : null}
        {error && !open ? (
          <Text variant="callout" tone="danger" accessibilityLiveRegion="polite" testID="team-looking-for-games-line">
            {error}
          </Text>
        ) : null}
      </View>
      <LookingForGamesSheet
        visible={open}
        onClose={() => setOpen(false)}
        saved={row}
        cities={cities}
        venues={venues.status === 'ready' ? venues.venues.map((v) => ({ id: v.id, name: v.name })) : []}
        saving={busy}
        error={open ? error : null}
        onSave={(input) => save(input, true)}
      />
    </Card>
  );
}

const useStyles = makeStyles(() => ({
  group: { gap: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  flex: { flex: 1, gap: space.xs },
}));
