// Booking a La Rouleta quick tournament (P4a; spec 13 "La Rouleta quick
// tournaments"; design canvas row 2, screen 5): date, time, format, the two
// pitches, the 4 team slots (Invite teams, Make it public), the price per
// player and Continue. Panos, 11 December: the facts as grey pills, the 4
// teams as cards, and the price as one line with its details behind "How it
// works". Every amount is the server's (la_rouleta_quote); the
// screen sends only the captain's choices: his team, the pitch pair, public
// or not, and the teams he invites. A Basic player gets the server's
// premium_required and Go Premium. A bare refusal (bug, 11 December: no
// two pitches of the format at the venue) shows its words and Back, and
// reads none of the slot's fields.
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { LaRouletaPremiumBanner } from '@/components/booking/la-rouleta/premium-banner';
import { LaRouletaPriceLine } from '@/components/booking/la-rouleta/price-line';
import { LaRouletaTeamCards, type TeamCard } from '@/components/booking/la-rouleta/team-cards';
import { LaRouletaTeamInviteSheet } from '@/components/booking/la-rouleta/team-invite-sheet';
import {
  Banner,
  Card,
  Chip,
  EmptyState,
  ListRow,
  SectionHeader,
  SkeletonBlock,
  StatusPill,
  StickyActionBar,
  Text,
} from '@/components/ui';
import { space } from '@/constants/futty-theme';
import type { TeamResult } from '@/lib/booking-opposition';
import type { LoadState } from '@/lib/booking-search';
import { useTranslation } from '@/lib/i18n';
import { formatDate } from '@/lib/i18n/format';
import {
  captainLine,
  formatLabel,
  holdLine,
  laRouletaErrorLine,
  laRouletaOffer,
  perPlayerHint,
  perPlayerLine,
  pitchPairLabel,
  PREMIUM_REQUIRED,
  timeRangeLabel,
  type LaRouletaOffer,
  type LaRouletaQuote,
} from '@/lib/la-rouleta';
import { premiumStoreAvailable } from '@/lib/premium';

export type LaRouletaChoice = { teamId: string; pitchIds: string[]; isPublic: boolean; inviteTeamIds: string[] };

/** What Continue led to: null when booked and the card is being saved, or the refusal. */
export type LaRouletaRefusal = { message: string; code?: string } | null;

export type LaRouletaViewProps = {
  state: LoadState<LaRouletaQuote>;
  onRetry: () => void;
  searchTeams: (query: string) => Promise<TeamResult[]>;
  onContinue: (choice: LaRouletaChoice) => Promise<LaRouletaRefusal>;
  onGoPremium: () => void;
  /** Back to the venue page, from a refusal. */
  onBack: () => void;
  /** Premium can be bought here (iOS); on Android not yet, so no Go Premium
   *  (retest 14 December). Defaults to the phone's platform. */
  premiumOnSale?: boolean;
};

/** Other teams the booker can invite: 3 places besides his own. */
const OTHER_PLACES = 3;

/** "Sat 19 Dec" in the app's language. */
function dayLabel(day: string): string {
  return formatDate(new Date(`${day}T12:00:00Z`), { weekday: 'short', day: 'numeric', month: 'short' });
}

export function LaRouletaView({
  state,
  onRetry,
  searchTeams,
  onContinue,
  onGoPremium,
  onBack,
  premiumOnSale = premiumStoreAvailable(),
}: LaRouletaViewProps) {
  const { t } = useTranslation();
  const [pairIndex, setPairIndex] = useState(0);
  const [teamId, setTeamId] = useState<string | null>(null);
  const [isPublic, setIsPublic] = useState(false);
  const [invited, setInvited] = useState<TeamResult[]>([]);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<LaRouletaRefusal>(null);
  // Guards a double tap on Continue before the first one has re-rendered.
  const sending = useRef(false);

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
        action={{ label: t('ui.tryAgain'), onPress: onRetry }}
      />
    );
  }

  const offer = laRouletaOffer(state.data);
  if (!offer) {
    return (
      <EmptyState
        icon="exclamationmark.circle.fill"
        message={laRouletaErrorLine(state.data.error)}
        action={{ label: t('laRouleta.back'), onPress: onBack }}
      />
    );
  }
  // The slot's fields are all there from here on.
  const quote: LaRouletaOffer = offer;
  const pair = quote.pairs[pairIndex] ?? quote.pairs[0] ?? null;
  const myTeam = quote.my_teams.find((team) => team.team_id === teamId) ?? quote.my_teams[0] ?? null;
  const premiumNeeded = quote.error === PREMIUM_REQUIRED || refusal?.code === PREMIUM_REQUIRED;
  const slotProblem = !quote.available && quote.error !== PREMIUM_REQUIRED ? laRouletaErrorLine(quote.error) : null;
  const canContinue = quote.available && !!pair && !!myTeam && !premiumNeeded;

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

        <View style={styles.facts}>
          {[dayLabel(quote.day), timeRangeLabel(quote), formatLabel(quote.format)].map((fact, i) => (
            <StatusPill key={`${i}-${fact}`} label={fact} size="sm" testID="la-rouleta-fact" />
          ))}
        </View>

        <LaRouletaPriceLine
          testID="la-rouleta-per-player"
          line={perPlayerLine(quote)}
          details={[
            perPlayerHint(quote),
            captainLine(quote),
            t('laRouleta.deadline', { hours: quote.signup_close_hours }),
            holdLine(),
          ]}
        />

        {premiumNeeded ? (
          <LaRouletaPremiumBanner onSale={premiumOnSale} onGoPremium={onGoPremium} soonTestID="la-rouleta-premium-soon" />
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
        <LaRouletaTeamCards cards={slotCards(myTeam, invited)} testIDPrefix="la-rouleta" />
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

        {refusal && refusal.code !== PREMIUM_REQUIRED ? <Banner tone="danger" message={refusal.message} /> : null}
      </ScrollView>

      <StickyActionBar
        actionLabel={t('laRouleta.continue')}
        onPress={submit}
        loading={busy}
        disabled={!canContinue}
        actionTestID="la-rouleta-continue"
      />

      <LaRouletaTeamInviteSheet
        visible={inviteOpen}
        onClose={() => setInviteOpen(false)}
        searchTeams={searchTeams}
        excludeIds={quote.my_teams.map((team) => team.team_id)}
        caption={invited.length > 0 ? t('laRouleta.invited', { names: invited.map((team) => team.name).join(', ') }) : null}
        actionFor={(team) => ({
          label: invited.some((x) => x.id === team.id) ? t('laRouleta.uninvite') : t('laRouleta.invite'),
          onPress: () => toggleInvite(team),
        })}
      />
    </View>
  );
}

/** The booker's team in place 1, the teams he invites next, then free places
 *  (no player counts: nobody has joined yet). */
function slotCards(myTeam: { team_id: string; name: string } | null, invited: TeamResult[]): TeamCard[] {
  const teams = [...(myTeam ? [{ id: myTeam.team_id, name: myTeam.name }] : []), ...invited];
  return [1, 2, 3, 4].map((slot): TeamCard => {
    const team = teams[slot - 1];
    return team
      ? { kind: 'team', slot, teamId: team.id, name: team.name, players: null, size: 0 }
      : { kind: 'free', slot };
  });
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: space.lg, gap: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
});
