import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { EmptyState } from '@/components/ui/empty-state';
import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { ListRow } from '@/components/ui/list-row';
import { SkeletonText } from '@/components/ui/skeleton';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { WizardModal } from '@/components/wizard-modal';
import { controlSize, hairline, radius, space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';
import { cityLabel } from '@/lib/city-label';
import { t, useTranslation } from '@/lib/i18n';
import { greekDayLabel, tCount } from '@/lib/i18n/format';
import { dayLabel, toDateKey, useDays } from '@/lib/days';
import {
  FIXTURE_SCHEDULING_WINDOW_DAYS,
  listFixtureProposals,
  proposeFixtureSchedule,
  type Fixture,
  type FixtureProposal,
} from '@/lib/fixtures';
import { describeLeagueError } from '@/lib/league-errors';
import { useMyCaptainTeamIds, useMyFixtures } from '@/lib/use-fixtures';
import { useVenues } from '@/lib/use-venues';

// A fixed set of common evening/weekend kickoff hours — simpler than tying
// into each venue's own open/close hours, which aren't known until a pitch
// is picked in this same form.
const KICKOFF_TIMES = Array.from({ length: 14 }, (_, i) => `${String(9 + i).padStart(2, '0')}:00`);

type WizardStep = 'date' | 'time' | 'venue';
const WIZARD_STEPS: WizardStep[] = ['date', 'time', 'venue'];
/** N4b-5c: each step's words, read when shown, in the language shown then. */
function stepMeta(step: WizardStep): { title: string; name: string; subtitle?: string } {
  if (step === 'date') {
    return {
      title: t('stats.opponent.schedule.pickDate'),
      name: t('stats.opponent.schedule.date'),
      subtitle: tCount('stats.opponent.schedule.within', FIXTURE_SCHEDULING_WINDOW_DAYS),
    };
  }
  if (step === 'time') return { title: t('stats.opponent.schedule.kickoffTime'), name: t('stats.opponent.schedule.time') };
  return { title: t('stats.opponent.schedule.whichPitch'), name: t('stats.opponent.schedule.venue') };
}

/** A proposal's day ("2026-12-05") as the server wrote it in English, and
 *  as a Greek short date ("Σάβ 5 Δεκ") on a Greek phone. */
function proposedDay(day: string): string {
  return greekDayLabel(day, { weekday: 'short', day: 'numeric', month: 'short' }) ?? day;
}

function needsScheduling(fixture: Fixture) {
  return fixture.status === 'unscheduled' || fixture.status === 'proposed';
}

/** Item 8 — the same WizardModal shell Book uses (title, thin progress bar,
 *  "Step X of Y", full-width Continue, back chevron only), so scheduling a
 *  league fixture feels like the same product as booking a pitch instead of
 *  a separate, differently-styled flow. */
function ScheduleWizard({
  fixture,
  opponentName,
  theirLatest,
  onClose,
  onScheduled,
}: {
  fixture: Fixture;
  opponentName: string;
  theirLatest: FixtureProposal | null;
  onClose: () => void;
  onScheduled: () => void;
}) {
  // A venue that isn't live never appears in the booking flow (spec 13).
  const styles = useStyles();
  // Read the words again when the language changes.
  const { t } = useTranslation();
  const venuesState = useVenues({ liveOnly: true });
  const schedulingDays = useDays(FIXTURE_SCHEDULING_WINDOW_DAYS + 1);

  const [step, setStep] = useState<WizardStep>('date');
  const [dateKey, setDateKey] = useState(toDateKey(schedulingDays[0]));
  const [time, setTime] = useState(KICKOFF_TIMES[9]);
  const [venueId, setVenueId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stepIndex = WIZARD_STEPS.indexOf(step);

  async function propose(day: string, kickoff: string, venue: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const { error: proposeError } = await proposeFixtureSchedule(fixture.id, day, `${kickoff}:00`, venue);
    setBusy(false);
    if (proposeError) {
      setError(describeLeagueError(proposeError));
    } else {
      onScheduled();
      onClose();
    }
  }

  function canAdvance() {
    if (step === 'date') return !!dateKey;
    if (step === 'time') return !!time;
    return !!venueId;
  }

  function goNext() {
    if (step === 'venue') {
      if (venueId) propose(dateKey, time, venueId);
      return;
    }
    setStep(WIZARD_STEPS[stepIndex + 1]);
  }

  function goBack() {
    if (stepIndex === 0) {
      onClose();
      return;
    }
    setStep(WIZARD_STEPS[stepIndex - 1]);
  }

  const meta = stepMeta(step);

  return (
    <WizardModal
      visible
      title={t('stats.opponent.schedule.title', { name: opponentName })}
      stepIndex={stepIndex}
      stepCount={WIZARD_STEPS.length}
      stepName={meta.name}
      onBack={goBack}
      continueLabel={step === 'venue' ? t('stats.opponent.schedule.propose') : t('modal.continue')}
      onContinue={goNext}
      continueDisabled={!canAdvance()}
      continueBusy={busy}>
      <View style={styles.stepHeader}>
        <Text variant="title" accessibilityRole="header">
          {meta.title}
        </Text>
        {meta.subtitle ? (
          <Text variant="callout" tone="inkMuted">
            {meta.subtitle}
          </Text>
        ) : null}
      </View>

      {theirLatest && step === 'date' ? (
        <View style={styles.theirProposal}>
          <Text variant="callout" tabular>
            {t('stats.opponent.schedule.theyProposed', {
              day: proposedDay(theirLatest.proposed_day),
              time: theirLatest.proposed_time.slice(0, 5),
              venue: theirLatest.venue?.name ?? t('stats.opponent.schedule.aPitch'),
            })}
          </Text>
          <Button
            label={t('stats.opponent.schedule.agree')}
            onPress={() =>
              propose(theirLatest.proposed_day, theirLatest.proposed_time.slice(0, 5), theirLatest.venue_id)
            }
          />
        </View>
      ) : null}

      {step === 'date' ? (
        <View style={styles.wrapRow}>
          {schedulingDays.map((day) => {
            const key = toDateKey(day);
            return (
              <Chip key={key} label={dayLabel(day)} selected={dateKey === key} onPress={() => setDateKey(key)} />
            );
          })}
        </View>
      ) : null}

      {step === 'time' ? (
        <View style={styles.wrapRow}>
          {KICKOFF_TIMES.map((kickoff) => (
            <Chip key={kickoff} label={kickoff} selected={time === kickoff} onPress={() => setTime(kickoff)} />
          ))}
        </View>
      ) : null}

      {step === 'venue' ? (
        <View style={styles.wrapRow}>
          {venuesState.status === 'loading' ? <SkeletonText lines={2} /> : null}
          {venuesState.status === 'error' ? (
            <Banner
              tone="danger"
              message={t('stats.opponent.schedule.loadPitches')}
              action={{ label: t('ui.tryAgain'), onPress: venuesState.reload }}
            />
          ) : null}
          {venuesState.status === 'ready'
            ? venuesState.venues.map((venue) => (
                <VenueOption
                  key={venue.id}
                  name={venue.name}
                  city={venue.city ? cityLabel(venue.city) : venue.city}
                  selected={venueId === venue.id}
                  onPress={() => setVenueId(venue.id)}
                />
              ))
            : null}
        </View>
      ) : null}

      {error ? (
        <Text variant="callout" tone="danger" accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      ) : null}
    </WizardModal>
  );
}

/** R4c: a pitch to pick, as a pill row: a circle in front, the name and city;
 *  the picked one is filled (night) with a small green check circle. */
function VenueOption({ name, city, selected, onPress }: { name: string; city: string | null; selected: boolean; onPress: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={city ? `${name}, ${city}` : name}
      accessibilityState={{ selected }}
      onPress={onPress}
      testID="matchmaking-venue"
      style={({ pressed }) => [styles.venue, selected && styles.venueSelected, pressed && styles.pressed]}>
      <View style={[styles.venueCircle, selected && styles.venueCircleSelected]}>
        <IconSymbol
          name={selected ? 'checkmark' : 'mappin.and.ellipse'}
          size={ICON.small}
          color={selected ? colors.greenInk : colors.ink}
        />
      </View>
      <View style={styles.venueText}>
        <Text variant="body" style={selected && styles.onSelected}>
          {name}
        </Text>
        {city ? (
          <Text variant="caption" tone="inkMuted" style={selected && styles.onSelected}>
            {city}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

function FixtureRow({
  fixture,
  myCaptainTeamIds,
  onChanged,
}: {
  fixture: Fixture;
  myCaptainTeamIds: Set<string>;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [proposals, setProposals] = useState<FixtureProposal[] | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);

  const loadProposals = useCallback(async () => {
    const { data } = await listFixtureProposals(fixture.id);
    setProposals((data ?? []) as unknown as FixtureProposal[]);
  }, [fixture.id]);

  useEffect(() => {
    loadProposals();
  }, [loadProposals]);

  const opponent = myCaptainTeamIds.has(fixture.home_team_id) ? fixture.away_team : fixture.home_team;
  const theirTeamId = myCaptainTeamIds.has(fixture.home_team_id) ? fixture.away_team_id : fixture.home_team_id;
  const theirLatest = proposals?.find((p) => p.proposed_by_team_id === theirTeamId) ?? null;
  const title = t('stats.opponent.schedule.title', { name: opponent?.name ?? t('leagues.unknownTeam') });

  return (
    <>
      {/* R4c: a pill row with a circle in front and Schedule as a small pill. */}
      <ListRow
          variant="pill"
          leading={{ icon: 'calendar' }}
          title={title}
          subtitle={
            theirLatest
              ? t('stats.opponent.schedule.theyProposedShort', {
                  day: proposedDay(theirLatest.proposed_day),
                  time: theirLatest.proposed_time.slice(0, 5),
                })
              : t('stats.opponent.schedule.notScheduled')
          }
          accessibilityLabel={t('stats.opponent.schedule.rowLabel', { title })}
          trailing={<StatusPill label={t('stats.opponent.schedule.schedule')} tone="positive" size="sm" />}
          chevron
          onPress={() => setWizardOpen(true)}
          testID={`matchmaking-fixture-${fixture.id}`}
        />

      {wizardOpen ? (
        <ScheduleWizard
          fixture={fixture}
          opponentName={opponent?.name ?? t('leagues.unknownTeam')}
          theirLatest={theirLatest}
          onClose={() => setWizardOpen(false)}
          onScheduled={onChanged}
        />
      ) : null}
    </>
  );
}

export default function MatchmakingScreen() {
  const styles = useStyles();
  const { t } = useTranslation();
  const fixtures = useMyFixtures();
  const myCaptainTeamIds = useMyCaptainTeamIds();

  const actionable =
    fixtures.status === 'ready'
      ? fixtures.fixtures.filter(
          (f) =>
            needsScheduling(f) &&
            (myCaptainTeamIds.has(f.home_team_id) || myCaptainTeamIds.has(f.away_team_id))
        )
      : [];

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        {fixtures.status === 'loading' ? (
          <Card testID="matchmaking-skeleton">
            <SkeletonText lines={3} />
          </Card>
        ) : null}
        {fixtures.status === 'error' ? (
          <Banner
            tone="danger"
            message={t('stats.opponent.schedule.loadFixtures')}
            action={{ label: t('ui.tryAgain'), onPress: fixtures.reload }}
          />
        ) : null}

        {fixtures.status === 'ready' && myCaptainTeamIds.size === 0 ? (
          <EmptyState icon="info.circle.fill" message={t('stats.opponent.schedule.captainFirst')} />
        ) : null}

        {fixtures.status === 'ready' && myCaptainTeamIds.size > 0 && actionable.length === 0 ? (
          <EmptyState icon="calendar" message={t('stats.opponent.schedule.nothing')} />
        ) : null}

        {actionable.map((fixture) => (
          <FixtureRow
            key={fixture.id}
            fixture={fixture}
            myCaptainTeamIds={myCaptainTeamIds}
            onChanged={fixtures.reload}
          />
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  // The last row clears the home indicator and any floating bar.
  content: { gap: space.md, padding: space.lg, paddingBottom: space.xxl * 2 },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  stepHeader: { gap: space.xs, marginBottom: space.lg },
  // A white card (radius 24), as every card in Futty Redesign 2.
  theirProposal: {
    backgroundColor: colors.surface,
    borderWidth: hairline,
    borderColor: colors.border,
    borderRadius: radius.card,
    padding: space.md,
    gap: space.sm,
    marginBottom: space.lg,
  },
  error: { marginTop: space.md },
  venue: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: MIN_TOUCH,
    paddingLeft: space.xs,
    paddingRight: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.pill,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  venueSelected: { backgroundColor: colors.selectedFill, borderColor: colors.selectedFill },
  venueCircle: {
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.fill,
  },
  venueCircleSelected: { backgroundColor: colors.green },
  venueText: { flex: 1, gap: 2 },
  onSelected: { color: colors.onSelected },
  pressed: { opacity: 0.8 },
}));
