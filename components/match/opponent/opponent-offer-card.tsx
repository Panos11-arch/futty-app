// S20C: "You've been matched" (image 06). Opened from a push, from Home's
// pop-up or from Find me an opponent. Everything on it comes from
// opponent_offer_detail: both teams, levels, ranks, the other team's form,
// when and where, and "Your share" (the server's amount, never computed
// here). Side B's captain also picks how side B pays (half pitch: card only),
// and only from the ways the server priced (lib/match/opponent.ts sideBWays).
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { ChoiceCard } from '@/components/booking/checkout-choice';
import { TeamBadge } from '@/components/match/team-badge';
import { FormChip } from '@/components/match/form-chips';
import { Button, Card, SkeletonBlock, SkeletonText, Text } from '@/components/ui';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { radius, space } from '@/constants/futty-theme';
import { cyprusDayTime } from '@/lib/booking-opposition';
import { useTranslation } from '@/lib/i18n';
import type { LoadState } from '@/lib/booking-search';
import { wayLine } from '@/lib/booking-v2';
import {
  answerWithinText,
  levelText,
  shareText,
  sideBAcceptLabel,
  sideBWays,
  type OfferTeam,
  type OpponentOffer,
  type PayMode,
} from '@/lib/match/opponent';
import { formatLabel } from '@/lib/match/league-directory';
import { makeStyles } from '@/lib/theme';

export type OpponentOfferCardProps = {
  state: LoadState<OpponentOffer>;
  /** Now, for "Answer within N min". */
  now: number;
  /** An answer or payment is under way. */
  busy: boolean;
  /** One line: a refusal or a payment error. */
  error: string | null;
  /** This captain has accepted and the other hasn't yet. */
  waiting: boolean;
  onRetry: () => void;
  onDecline: () => void;
  /** Side A: no mode. Side B: the way side B pays. */
  onAccept: (mode?: PayMode) => void;
  /** Agreed and side B hasn't paid: the existing pay path. */
  onPay: () => void;
  onOpenTeam: (teamId: string) => void;
  onClose: () => void;
};

export function OpponentOfferCard(props: OpponentOfferCardProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { state } = props;
  if (state.status === 'loading') {
    return (
      <Card padded={false} style={styles.card} testID="opponent-offer-loading">
        <View style={styles.body}>
          <SkeletonText lines={2} variant="headline" />
          <SkeletonBlock width="100%" height={160} />
        </View>
      </Card>
    );
  }
  if (state.status === 'error') {
    return (
      <Card padded={false} style={styles.card} testID="opponent-offer-error">
        <View style={styles.body}>
          <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
            {state.message}
          </Text>
          <View style={styles.actions}>
            <View style={styles.action}>
              <Button label={t('ui.close')} variant="secondary" onPress={props.onClose} fullWidth testID="opponent-offer-close" />
            </View>
            <View style={styles.action}>
              <Button label={t('stats.opponent.tryAgain')} onPress={props.onRetry} fullWidth testID="opponent-offer-retry" />
            </View>
          </View>
        </View>
      </Card>
    );
  }
  return <OfferReady {...props} offer={state.data} />;
}

function OfferReady({ offer, now, busy, error, waiting, onDecline, onAccept, onPay, onOpenTeam, onClose }: OpponentOfferCardProps & { offer: OpponentOffer }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const ways = offer.my_side === 'b' ? sideBWays(offer) : [];
  const oneWay = ways.length === 1;
  const [mode, setMode] = useState<PayMode | null>(oneWay ? ways[0].mode : null);
  const other = offer.my_side === 'a' ? offer.team_b : offer.team_a;
  const within = offer.status === 'open' ? answerWithinText(offer.expires_at, now) : null;
  const share = offer.my_side === 'b' && mode === 'pay_all' && offer.your_share_all ? offer.your_share_all : offer.your_share;
  const accepted = offer.my_side === 'a' ? offer.a_accepted : offer.b_accepted;
  const closed = offer.status !== 'open' && offer.status !== 'agreed';
  const payNow = offer.status === 'agreed' && offer.my_side === 'b';
  const canAnswer = offer.can_answer && !waiting && !closed;
  const rank = (t: OfferTeam) => (t.rank == null ? '–' : `#${t.rank}`);

  const rows: { label: string; value: React.ReactNode; testID: string }[] = [
    {
      label: t('stats.opponent.offer.level'),
      value: t('stats.opponent.offer.versus', {
        a: levelText(offer.team_a.level, offer.team_a.provisional),
        b: levelText(offer.team_b.level, offer.team_b.provisional),
      }),
      testID: 'opponent-offer-level',
    },
  ];
  if (offer.team_a.rank != null || offer.team_b.rank != null) {
    rows.push({
      label: t('stats.opponent.offer.powerRanking', { format: formatLabel(offer.format) }),
      value: t('stats.opponent.offer.versus', { a: rank(offer.team_a), b: rank(offer.team_b) }),
      testID: 'opponent-offer-rank',
    });
  }
  if (offer.other_form.length > 0) {
    rows.push({
      label: t('stats.opponent.offer.form', { team: other.name }),
      value: (
        <View style={styles.form}>
          {offer.other_form.map((r, i) => (
            <FormChip key={i} result={r} />
          ))}
        </View>
      ),
      testID: 'opponent-offer-form',
    });
  }
  rows.push({ label: t('stats.opponent.offer.when'), value: cyprusDayTime(offer.kickoff_at), testID: 'opponent-offer-when' });
  rows.push({
    label: t('stats.opponent.offer.where'),
    value: [offer.venue_name, ...offer.pitch_names, formatLabel(offer.format)].filter(Boolean).join(' · '),
    testID: 'opponent-offer-where',
  });
  rows.push({ label: t('stats.opponent.offer.yourShare'), value: shareText(share), testID: 'opponent-offer-share' });

  return (
    <Card padded={false} style={styles.card} testID="opponent-offer-card">
      <View style={styles.header}>
        <Text variant="callout" style={styles.kicker} accessibilityRole="header">
          {t('stats.opponent.offer.kicker')}
        </Text>
        {within ? (
          <Text variant="callout" tone="onNightMuted" testID="opponent-offer-within">
            {within}
          </Text>
        ) : null}
        <View style={styles.teams}>
          <TeamButton team={offer.team_a} onPress={onOpenTeam} testID="opponent-offer-team-a" />
          <Text variant="title" tone="onNight">
            {t('stats.opponent.offer.v')}
          </Text>
          <TeamButton team={offer.team_b} onPress={onOpenTeam} testID="opponent-offer-team-b" />
        </View>
      </View>
      <View style={styles.body}>
        {rows.map((row) => (
          <View key={row.testID} style={styles.row} testID={row.testID}>
            <Text variant="body" tone="inkMuted" style={styles.rowLabel}>
              {row.label}
            </Text>
            {typeof row.value === 'string' ? (
              <Text variant="headline" tabular style={styles.rowValue}>
                {row.value}
              </Text>
            ) : (
              row.value
            )}
          </View>
        ))}

        {canAnswer && ways.length > 0 ? (
          <View style={styles.ways} testID="opponent-offer-ways">
            {ways.map((w) => (
              <ChoiceCard
                key={w.mode}
                title={w.title}
                line={wayLine('half', w.mode === 'pay_all' ? 'pay_all' : 'pay_for_myself', offer.losers_pay)}
                selected={mode === w.mode}
                locked={oneWay}
                onPress={() => setMode(w.mode)}
                testID={w.testID}
              />
            ))}
          </View>
        ) : null}

        {error ? (
          <Text variant="callout" tone="danger" accessibilityLiveRegion="polite" testID="opponent-offer-error-line">
            {error}
          </Text>
        ) : null}

        {canAnswer ? (
          <View style={styles.actions}>
            <View style={styles.action}>
              <Button label={t('stats.opponent.offer.decline')} variant="secondary" onPress={onDecline} disabled={busy} fullWidth testID="opponent-offer-decline" />
            </View>
            <View style={styles.action}>
              <Button
                label={offer.my_side === 'b' ? sideBAcceptLabel(offer) : t('stats.opponent.offer.accept')}
                onPress={() => onAccept(offer.my_side === 'b' ? (mode ?? undefined) : undefined)}
                disabled={busy || (offer.my_side === 'b' && mode === null)}
                loading={busy}
                fullWidth
                testID="opponent-offer-accept"
              />
            </View>
          </View>
        ) : payNow ? (
          <Button label={t('stats.opponent.offer.payNow')} onPress={onPay} loading={busy} disabled={busy} fullWidth testID="opponent-offer-pay" />
        ) : closed ? (
          <>
            <Text variant="callout" tone="danger" testID="opponent-offer-closed">
              {t('stats.opponent.offer.closed')}
            </Text>
            <Button label={t('ui.close')} variant="secondary" onPress={onClose} fullWidth testID="opponent-offer-close" />
          </>
        ) : (
          <>
            {waiting || accepted ? (
              <Text variant="headline" testID="opponent-offer-waiting">
                {t('stats.opponent.offer.youAccepted')}
              </Text>
            ) : null}
            <Button label={t('ui.close')} variant="secondary" onPress={onClose} fullWidth testID="opponent-offer-close" />
          </>
        )}

        {!closed && !payNow ? (
          <Text variant="callout" tone="inkMuted" style={styles.centred}>
            {t('stats.opponent.offer.bothCaptains')}
          </Text>
        ) : null}
      </View>
    </Card>
  );
}

function TeamButton({ team, onPress, testID }: { team: OfferTeam; onPress: (id: string) => void; testID: string }) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={t('stats.opponent.offer.openTeamLabel', { name: team.name })}
      onPress={() => onPress(team.id)}
      style={styles.team}>
      <TeamBadge name={team.name} kitColour={team.kit_colour} size={64} />
      <Text variant="headline" tone="onNight" numberOfLines={2} style={styles.centred}>
        {team.name}
      </Text>
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  card: { overflow: 'hidden', borderRadius: radius.sheet },
  header: {
    backgroundColor: colors.night,
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.xl,
    paddingHorizontal: space.lg,
  },
  // Green text only ever sits on night.
  kicker: { color: colors.green },
  teams: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', alignSelf: 'stretch', marginTop: space.sm },
  team: { flex: 1, alignItems: 'center', gap: space.sm, minHeight: MIN_TOUCH },
  body: { padding: space.lg, gap: space.md },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  rowLabel: { flexShrink: 1 },
  rowValue: { flexShrink: 1, textAlign: 'right' },
  form: { flexDirection: 'row', gap: space.xs },
  ways: { gap: space.sm },
  actions: { flexDirection: 'row', gap: space.md },
  action: { flex: 1 },
  centred: { textAlign: 'center' },
}));
