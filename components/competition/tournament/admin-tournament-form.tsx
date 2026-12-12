// S10A admin: a tournament's details (create and edit): name, area, venue (or
// none), format, dates (empty for "Coming soon"), the sign-up deadline,
// subs, the entry fee (shown only, never collected) and match length. The
// structure is fixed at 16 teams (4 groups of 4). The server checks it all.
// E1 decision 1: at creation only, the EFEK tournament switch, which alone
// unlocks up to 7 subs and No team limit (also on its edit screen).
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { SectionHeader } from '@/components/ui/section-header';
import { Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import { space } from '@/constants/futty-theme';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import type { TournamentInput } from '@/lib/match/tournament-api';
import { describeTournamentError } from '@/lib/match/tournament-errors';
import {
  EFEK_AREA,
  EFEK_SQUAD_SUBS,
  SQUAD_SUBS,
  TOURNAMENT_FORMATS,
  toTournamentChanges,
  toTournamentInput,
  type TournamentForm,
  withEfek,
} from '@/lib/match/tournament-form';
import { TEAM_CITIES } from '@/lib/teams';
import { makeStyles } from '@/lib/theme';
import { useVenues } from '@/lib/use-venues';

export function AdminTournamentForm({
  initial,
  submitLabel,
  onSubmit,
  editing = false,
}: {
  initial: TournamentForm;
  submitLabel: string;
  /** Returns the server's error code, or null when saved. Editing sends only what changed. */
  onSubmit: (input: TournamentInput | Partial<TournamentInput>) => Promise<string | null>;
  editing?: boolean;
}) {
  const styles = useStyles();
  const [form, setForm] = useState<TournamentForm>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const venues = useVenues();
  const { t } = useTranslation();
  const subs = form.efek ? EFEK_SQUAD_SUBS : SQUAD_SUBS;
  // E1 (Panos, 7 December): EFEK is in the UK, so its only area is the UK.
  const areas: readonly string[] = form.efek ? [EFEK_AREA] : TEAM_CITIES;
  // Any change clears the last error line, so an old one never stays on screen.
  const change = (next: (f: TournamentForm) => TournamentForm) => {
    setError(null);
    setForm(next);
  };
  const set = <K extends keyof TournamentForm>(key: K, value: TournamentForm[K]) => change((f) => ({ ...f, [key]: value }));

  async function save() {
    const result = editing ? toTournamentChanges(initial, form) : toTournamentInput(form);
    if ('error' in result) {
      haptic.error();
      setError(describeTournamentError({ message: result.error }));
      return;
    }
    setBusy(true);
    setError(null);
    const code = await onSubmit(result.input);
    setBusy(false);
    if (code) {
      haptic.error();
      setError(describeTournamentError({ message: code }));
      return;
    }
    haptic.success();
  }

  return (
    <ScrollView contentContainerStyle={styles.content} testID="admin-tournament-form" keyboardShouldPersistTaps="handled">
      <TextField testID="admin-tournament-name" label="Name" value={form.name} onChangeText={(v) => set('name', v)} maxLength={60} />
      <SectionHeader title="Area" />
      <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Area">
        {areas.map((c) => (
          <Chip key={c} label={c} selected={form.area === c} onPress={() => set('area', c)} testID={`admin-tournament-area-${c.toLowerCase()}`} />
        ))}
      </View>
      <SectionHeader title="Venue" />
      <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Venue">
        <Chip label="None" selected={form.venueId === null} onPress={() => set('venueId', null)} testID="admin-tournament-venue-none" />
        {venues.status === 'ready'
          ? venues.venues.map((v) => (
              <Chip
                key={v.id}
                label={v.name}
                selected={form.venueId === v.id}
                onPress={() => set('venueId', v.id)}
                testID={`admin-tournament-venue-${v.id}`}
              />
            ))
          : null}
      </View>
      <SectionHeader title="Format" />
      <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Format">
        {TOURNAMENT_FORMATS.map((f) => (
          <Chip key={f} label={f} selected={form.format === f} onPress={() => set('format', f)} testID={`admin-tournament-format-${f}`} />
        ))}
      </View>
      {editing ? null : (
        <Chip
          label={t('efek.admin.efek')}
          selected={form.efek}
          onPress={() => change((f) => withEfek(f, !f.efek))}
          testID="admin-tournament-efek"
        />
      )}
      {form.efek ? (
        <Chip
          label={t('efek.admin.noTeamLimit')}
          selected={form.noTeamLimit}
          onPress={() => set('noTeamLimit', !form.noTeamLimit)}
          testID="admin-tournament-no-team-limit"
        />
      ) : null}
      <SectionHeader title="Subs" />
      <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Subs">
        {subs.map((n) => (
          <Chip key={n} label={String(n)} selected={form.squadSubs === n} onPress={() => set('squadSubs', n)} testID={`admin-tournament-subs-${n}`} />
        ))}
      </View>
      {/* Bug hunt 12 Dec (bug 11): players see an EFEK tournament's times in UK
          time, but these fields still take Cyprus time (stored as before). */}
      <TextField
        testID="admin-tournament-start"
        label="Start date (Cyprus time)"
        placeholder="YYYY-MM-DD"
        value={form.startDate}
        onChangeText={(v) => set('startDate', v)}
      />
      <TextField
        testID="admin-tournament-end"
        label="End date (Cyprus time)"
        placeholder="YYYY-MM-DD"
        value={form.endDate}
        onChangeText={(v) => set('endDate', v)}
      />
      <TextField
        testID="admin-tournament-deadline-day"
        label="Sign-up deadline (Cyprus time)"
        placeholder="YYYY-MM-DD"
        value={form.deadlineDay}
        onChangeText={(v) => set('deadlineDay', v)}
      />
      <TextField
        testID="admin-tournament-deadline-time"
        label="Deadline time (Cyprus time)"
        placeholder="HH:MM"
        value={form.deadlineTime}
        onChangeText={(v) => set('deadlineTime', v)}
      />
      <TextField
        testID="admin-tournament-fee"
        label="Entry fee per player (€)"
        keyboardType="decimal-pad"
        value={form.entryFee}
        onChangeText={(v) => set('entryFee', v)}
      />
      <TextField
        testID="admin-tournament-minutes"
        label="Match length (minutes)"
        keyboardType="number-pad"
        value={form.matchMinutes}
        onChangeText={(v) => set('matchMinutes', v)}
      />
      {error ? (
        <Text variant="callout" tone="danger" accessibilityLiveRegion="polite" testID="admin-tournament-error">
          {error}
        </Text>
      ) : null}
      <Button label={submitLabel} onPress={() => void save()} loading={busy} fullWidth testID="admin-tournament-save" />
    </ScrollView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  content: { gap: space.md, padding: space.lg, paddingBottom: space.xxl, backgroundColor: colors.canvas },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
}));
