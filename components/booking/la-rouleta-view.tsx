// Booking a La Rouleta quick tournament (P4a; spec 13 "La Rouleta quick
// tournaments"; design canvas row 2, screen 5): date, time, format, the two
// pitches, the 4 team slots (Invite teams, Make it public), the price per
// player and Continue. Every amount is the server's (la_rouleta_quote); the
// screen sends only the captain's choices: his team, the pitch pair, public
// or not, and the teams he invites. A Basic player gets the server's
// premium_required and Go Premium.
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import {
  Banner,
  Button,
  Card,
  Chip,
  EmptyState,
  ListRow,
  SectionHeader,
  Sheet,
  SkeletonBlock,
  StickyActionBar,
  Text,
  TextField,
} from '@/components/ui';
import { space } from '@/constants/futty-theme';
import type { TeamResult } from '@/lib/booking-opposition';
import type { LoadState } from '@/lib/booking-search';
import { useTranslation } from '@/lib/i18n';
import { formatDate } from '@/lib/i18n/format';
import {
  captainLine,
  formatLabel,
  laRouletaErrorLine,
  perPlayerHint,
  perPlayerLine,
  pitchPairLabel,
  PREMIUM_REQUIRED,
  timeRangeLabel,
  type LaRouletaQuote,
} from '@/lib/la-rouleta';

export type LaRouletaChoice = { teamId: string; pitchIds: string[]; isPublic: boolean; inviteTeamIds: string[] };

/** What Continue led to: null when booked and the card is being saved, or the refusal. */
export type LaRouletaRefusal = { message: string; code?: string } | null;

export type LaRouletaViewProps = {
  state: LoadState<LaRouletaQuote>;
  onRetry: () => void;
  searchTeams: (query: string) => Promise<TeamResult[]>;
  onContinue: (choice: LaRouletaChoice) => Promise<LaRouletaRefusal>;
  onGoPremium: () => void;
};

/** Other teams the booker can invite: 3 places besides his own. */
const OTHER_PLACES = 3;

/** "Sat 19 Dec" in the app's language. */
function dayLabel(day: string): string {
  return formatDate(new Date(`${day}T12:00:00Z`), { weekday: 'short', day: 'numeric', month: 'short' });
}

export function LaRouletaView({ state, onRetry, searchTeams, onContinue, onGoPremium }: LaRouletaViewProps) {
  const { t } = useTranslation();
  const [pairIndex, setPairIndex] = useState(0);
  const [teamId, setTeamId] = useState<string | null>(null);
  const [isPublic, setIsPublic] = useState(false);
  const [invited, setInvited] = useState<TeamResult[]>([]);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<TeamResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<LaRouletaRefusal>(null);
  // Guards a double tap on Continue before the first one has re-rendered.
  const sending = useRef(false);
  const searchRequest = useRef(0);

  if (state.status === 'loading') {
    return (
      <View style={styles.content} testID="la-rouleta-loading">
        <SkeletonBlock width="100%" height={120} />
        <SkeletonBlock width="100%" height={200} />
      </View>
    );
  }
  if (state.status === 'error') {
    return (
      <EmptyState
        icon="exclamationmark.circle.fill"
        message={state.message}
        action={{ label: t('laRouleta.retry'), onPress: onRetry }}
      />
    );
  }

  const quote = state.data;
  const pair = quote.pairs[pairIndex] ?? quote.pairs[0] ?? null;
  const myTeam = quote.my_teams.find((team) => team.team_id === teamId) ?? quote.my_teams[0] ?? null;
  const premiumNeeded = quote.error === PREMIUM_REQUIRED || refusal?.code === PREMIUM_REQUIRED;
  const slotProblem = !quote.available && quote.error !== PREMIUM_REQUIRED ? laRouletaErrorLine(quote.error) : null;
  const canContinue = quote.available && !!pair && !!myTeam && !premiumNeeded;

  async function search(text: string) {
    setQuery(text);
    const request = ++searchRequest.current;
    const found = text.trim() ? await searchTeams(text).catch(() => []) : [];
    if (request !== searchRequest.current) return;
    const mine = new Set(quote.my_teams.map((team) => team.team_id));
    setResults(found.filter((team) => !mine.has(team.id)));
  }

  function toggleInvite(team: TeamResult) {
    setInvited((now) =>
      now.some((t2) => t2.id === team.id)
        ? now.filter((t2) => t2.id !== team.id)
        : now.length < OTHER_PLACES
          ? [...now, team]
          : now,
    );
  }

  async function submit() {
    if (sending.current || !pair || !myTeam) return;
    sending.current = true;
    setBusy(true);
    setRefusal(null);
    const result = await onContinue({
      teamId: myTeam.team_id,
      pitchIds: pair.pitch_ids,
      isPublic,
      inviteTeamIds: invited.map((team) => team.id),
    });
    sending.current = false;
    setBusy(false);
    setRefusal(result);
  }

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Card tone="night">
          <Text variant="title" tone="onNight" accessibilityRole="header">
            {t('laRouleta.title')}
          </Text>
          <Text variant="caption" tone="onNightMuted">
            {t('laRouleta.subtitle')}
          </Text>
        </Card>

        <Card>
          <ListRow title={dayLabel(quote.day)} subtitle={t('laRouleta.date')} leading={{ icon: 'calendar' }} />
          <ListRow title={timeRangeLabel(quote)} subtitle={t('laRouleta.time')} leading={{ icon: 'clock.fill' }} />
          <ListRow title={formatLabel(quote.format)} subtitle={t('laRouleta.format')} leading={{ icon: 'soccerball' }} />
        </Card>

        {premiumNeeded ? (
          <Banner
            tone="warning"
            message={laRouletaErrorLine(PREMIUM_REQUIRED)}
            action={{ label: t('laRouleta.goPremium'), onPress: onGoPremium }}
          />
        ) : null}
        {slotProblem ? <Banner tone="danger" message={slotProblem} /> : null}

        <SectionHeader title={t('laRouleta.pitches')} />
        {quote.pairs.length === 0 ? (
          <Text variant="callout" tone="inkMuted">
            {t('laRouleta.noPitches')}
          </Text>
        ) : (
          <View style={styles.chips}>
            {quote.pairs.map((option, index) => (
              <Chip
                key={option.pitch_ids.join('+')}
                label={pitchPairLabel(option)}
                selected={option === pair}
                onPress={() => setPairIndex(index)}
              />
            ))}
          </View>
        )}

        <SectionHeader title={t('laRouleta.yourTeam')} />
        {quote.my_teams.length === 0 ? (
          <Banner tone="info" message={t('laRouleta.noTeams')} />
        ) : (
          <View style={styles.chips}>
            {quote.my_teams.map((team) => (
              <Chip
                key={team.team_id}
                label={team.name}
                selected={team.team_id === myTeam?.team_id}
                onPress={() => setTeamId(team.team_id)}
              />
            ))}
          </View>
        )}

        <SectionHeader
          title={t('laRouleta.teams')}
          action={{ label: t('laRouleta.inviteTeams'), onPress: () => setInviteOpen(true), testID: 'la-rouleta-invite' }}
        />
        <Card>
          {[1, 2, 3, 4].map((slot) => {
            const name = slot === 1 ? myTeam?.name : invited[slot - 2]?.name;
            return (
              <ListRow
                key={slot}
                title={t('laRouleta.slot', { number: slot })}
                subtitle={name ?? t('laRouleta.openSlot')}
                leading={{ icon: name ? 'person.2.fill' : 'plus' }}
              />
            );
          })}
        </Card>
        <ListRow
          title={t('laRouleta.makePublic')}
          subtitle={t('laRouleta.publicHint')}
          leading={{ icon: 'globe' }}
          trailing={
            <Chip
              label={t('laRouleta.makePublic')}
              selected={isPublic}
              onPress={() => setIsPublic((now) => !now)}
              size="sm"
              testID="la-rouleta-public"
            />
          }
        />

        <SectionHeader title={t('laRouleta.price')} />
        <Card>
          <Text variant="title">{perPlayerLine(quote)}</Text>
          <Text variant="caption" tone="inkMuted">
            {perPlayerHint(quote)}
          </Text>
          <Text variant="body">{captainLine(quote)}</Text>
          <Text variant="caption" tone="inkMuted">
            {t('laRouleta.deadline', { hours: quote.signup_close_hours })}
          </Text>
          <Text variant="caption" tone="inkMuted">
            {t('laRouleta.holdLine')}
          </Text>
        </Card>

        {refusal && refusal.code !== PREMIUM_REQUIRED ? <Banner tone="danger" message={refusal.message} /> : null}
      </ScrollView>

      <StickyActionBar
        actionLabel={t('laRouleta.continue')}
        onPress={submit}
        loading={busy}
        disabled={!canContinue}
        actionTestID="la-rouleta-continue"
      />

      <Sheet
        visible={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title={t('laRouleta.inviteTeams')}
        primaryAction={{ label: t('laRouleta.done'), onPress: () => setInviteOpen(false) }}>
        <TextField
          label={t('laRouleta.searchTeams')}
          hideLabel
          variant="search"
          value={query}
          onChangeText={search}
          placeholder={t('laRouleta.searchTeams')}
        />
        {invited.length > 0 ? (
          <Text variant="caption" tone="inkMuted">
            {t('laRouleta.invited', { names: invited.map((team) => team.name).join(', ') })}
          </Text>
        ) : null}
        {results.map((team) => (
          <ListRow
            key={team.id}
            title={team.name}
            subtitle={team.city ?? undefined}
            leading={{ icon: 'person.2.fill' }}
            trailing={
              <Button
                label={invited.some((t2) => t2.id === team.id) ? t('laRouleta.uninvite') : t('laRouleta.invite')}
                size="sm"
                variant="secondary"
                onPress={() => toggleInvite(team)}
              />
            }
          />
        ))}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: space.lg, gap: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
