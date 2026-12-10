// "Need players" / "Need opposition" (spec 13 "Booking modes": the booker
// fills empty spots with a public request any Futty player can join). A
// squad post linked to this booking, at its kickoff. It only finds players
// or an opponent: how they pay follows the booking's own mode, priced by the
// server, so the post offers no payment choice (create_squad_post stores its
// default). Posts made before keep whatever they were made with.
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Banner, Button, Chip, Text, TextField } from '@/components/ui';
import { space } from '@/constants/futty-theme';
import { useAuth } from '@/lib/auth';
import { t as translate, useTranslation } from '@/lib/i18n';
import { describeSquadError } from '@/lib/squad-errors';
import {
  cancelSquadPost,
  createSquadPost,
  listMyOpenPostsForBooking,
  POSITIONS_NEEDED,
  SKILL_LEVELS,
  skillLevelLabel,
  type PositionNeeded,
  type SkillLevel,
} from '@/lib/squads';
import { useMyTeams } from '@/lib/use-my-teams';
import { tierLabel, XP_TIERS, type XpTier } from '@/lib/xp-tier';

export type PostType = 'players' | 'opposition';

export type SquadChoice =
  | { type: 'players'; playersNeeded: number; level?: SkillLevel; positionNeeded?: PositionNeeded; levelNeeded?: XpTier }
  | { type: 'opposition'; teamId: string; level?: SkillLevel; levelNeeded?: XpTier };

export type SquadNeedBooking = {
  id: string;
  venueId: string;
  /** booking_detail's kickoff_at: the exact Cyprus kickoff, as an instant. */
  kickoffAt: string;
  format: string;
  openSpots: number;
  /** Booking v2: a half pitch. Opposition is a half-pitch idea; on a whole
   *  pitch the server refuses it (not_half_pitch), so it isn't offered. */
  halfPitch: boolean;
};

/** What create_squad_post gets: the booking's venue, kickoff and format,
 *  linked to it, and the booker's choices. Never a payment mode. */
export function squadPostParams(booking: SquadNeedBooking, choice: SquadChoice): Parameters<typeof createSquadPost>[0] {
  const base = {
    venueId: booking.venueId,
    scheduledAt: booking.kickoffAt,
    format: booking.format,
    postType: choice.type,
    venueBookingId: booking.id,
    level: choice.level,
  };
  return choice.type === 'players'
    ? { ...base, playersNeeded: choice.playersNeeded, positionNeeded: choice.positionNeeded, levelNeeded: choice.levelNeeded }
    : { ...base, teamId: choice.teamId, levelNeeded: choice.levelNeeded };
}

export type SquadNeedPanelProps = {
  openSpots: number;
  captainTeams: { id: string; name: string }[];
  /** The booker's open posts for this booking, by type (post ids). */
  posted: Partial<Record<PostType, string>>;
  busy: PostType | null;
  error: string | null;
  onPost: (choice: SquadChoice) => void;
  onCancelPost: (type: PostType) => void;
  /** Only a half pitch offers Need opposition (QA 24 November, S2). */
  halfPitch: boolean;
};

/** N4b-4b: a position wanted as a chip, «Τέρμα» (the stored value 'Goalkeeper'
 *  is push.codes.position's key; English shows it as stored). */
function positionChipLabel(position: string): string {
  const words = translate(`push.codes.position.${position}`, { defaultValue: position });
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Toggle chips: tap again to clear. The values are stored words; label
 *  shows each in the app's language. */
function Choices<T extends string>({
  title,
  values,
  value,
  onChange,
  any,
  label,
}: {
  title: string;
  values: readonly T[];
  value: T | undefined;
  onChange: (v: T | undefined) => void;
  any?: boolean;
  label: (v: T) => string;
}) {
  const { t } = useTranslation();
  return (
    <View style={styles.group}>
      <Text variant="callout">{title}</Text>
      <View style={styles.wrap}>
        {any ? <Chip label={t('bookSearch.savedSearch.any')} selected={value === undefined} onPress={() => onChange(undefined)} /> : null}
        {values.map((v) => (
          <Chip key={v} label={label(v)} selected={value === v} onPress={() => onChange(value === v ? undefined : v)} />
        ))}
      </View>
    </View>
  );
}

export function SquadNeedPanel({
  openSpots,
  captainTeams,
  posted,
  busy,
  error,
  onPost,
  onCancelPost,
  halfPitch,
}: SquadNeedPanelProps) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<PostType | null>(null);
  const [count, setCount] = useState(String(Math.max(openSpots, 1)));
  const [level, setLevel] = useState<SkillLevel | undefined>();
  const [position, setPosition] = useState<PositionNeeded | undefined>();
  const [levelNeeded, setLevelNeeded] = useState<XpTier | undefined>();
  const [teamId, setTeamId] = useState<string | undefined>();

  // A post that went out closes its form.
  useEffect(() => {
    if (mode && posted[mode]) setMode(null);
  }, [mode, posted]);

  const errorBanner = error ? <Banner tone="danger" message={error} /> : null;

  if (mode === 'players') {
    const n = Number(count);
    return (
      <View style={styles.group}>
        <TextField
          label={t('booking.squadNeed.howManyMore')}
          value={count}
          onChangeText={(text) => setCount(text.replace(/\D/g, ''))}
          keyboardType="number-pad"
          editable={busy === null}
        />
        <Choices
          title={t('booking.squadNeed.skillOptional')}
          values={SKILL_LEVELS}
          value={level}
          onChange={setLevel}
          label={skillLevelLabel}
        />
        <Choices
          title={t('booking.squadNeed.positionOptional')}
          values={POSITIONS_NEEDED}
          value={position}
          onChange={setPosition}
          any
          label={positionChipLabel}
        />
        <Choices
          title={t('booking.squadNeed.levelOptional')}
          values={XP_TIERS}
          value={levelNeeded}
          onChange={setLevelNeeded}
          any
          label={tierLabel}
        />
        {errorBanner}
        <Button
          label={t('booking.squadNeed.post')}
          onPress={() => onPost({ type: 'players', playersNeeded: n, level, positionNeeded: position, levelNeeded })}
          loading={busy === 'players'}
          disabled={!n}
        />
        <Button label={t('ui.close')} variant="plain" onPress={() => setMode(null)} disabled={busy !== null} />
      </View>
    );
  }

  if (mode === 'opposition') {
    return (
      <View style={styles.group}>
        {captainTeams.length === 0 ? (
          <Text variant="body" tone="inkMuted">
            {t('booking.squadNeed.onlyCaptain')}
          </Text>
        ) : (
          <>
            <View style={styles.group}>
              <Text variant="callout">{t('booking.squadNeed.whichTeam')}</Text>
              <View style={styles.wrap}>
                {captainTeams.map((team) => (
                  <Chip key={team.id} label={team.name} selected={teamId === team.id} onPress={() => setTeamId(team.id)} />
                ))}
              </View>
            </View>
            <Choices
              title={t('booking.squadNeed.skillOptional')}
              values={SKILL_LEVELS}
              value={level}
              onChange={setLevel}
              label={skillLevelLabel}
            />
            <Choices
              title={t('booking.squadNeed.opponentLevelOptional')}
              values={XP_TIERS}
              value={levelNeeded}
              onChange={setLevelNeeded}
              any
              label={tierLabel}
            />
            {errorBanner}
            <Button
              label={t('booking.squadNeed.post')}
              onPress={() => teamId && onPost({ type: 'opposition', teamId, level, levelNeeded })}
              loading={busy === 'opposition'}
              disabled={!teamId}
            />
          </>
        )}
        <Button label={t('ui.close')} variant="plain" onPress={() => setMode(null)} disabled={busy !== null} />
      </View>
    );
  }

  return (
    <View style={styles.group}>
      <View style={styles.wrap}>
        {posted.players ? (
          <Button label={t('booking.squadNeed.cancelPlayers')} variant="secondary" onPress={() => onCancelPost('players')} loading={busy === 'players'} />
        ) : (
          <Button label={t('booking.squadNeed.findPlayers')} variant="secondary" onPress={() => setMode('players')} disabled={busy !== null} />
        )}
        {posted.opposition ? (
          <Button
            label={t('booking.squadNeed.cancelOpposition')}
            variant="secondary"
            onPress={() => onCancelPost('opposition')}
            loading={busy === 'opposition'}
          />
        ) : halfPitch ? (
          <Button label={t('booking.squadNeed.findOpposition')} variant="secondary" onPress={() => setMode('opposition')} disabled={busy !== null} />
        ) : null}
      </View>
      {errorBanner}
    </View>
  );
}

/** The panel wired to the server: the booker's open posts, their captain
 *  teams, and creating or cancelling a post. */
export function SquadNeed({ booking }: { booking: SquadNeedBooking }) {
  const { user } = useAuth();
  const myTeams = useMyTeams();
  const [posted, setPosted] = useState<Partial<Record<PostType, string>>>({});
  const [busy, setBusy] = useState<PostType | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadPosts = useCallback(async () => {
    if (!user) return;
    const { data } = await listMyOpenPostsForBooking(booking.id, user.id);
    const next: Partial<Record<PostType, string>> = {};
    for (const row of data ?? []) next[row.type as PostType] = row.id;
    setPosted(next);
  }, [booking.id, user]);

  useEffect(() => {
    void loadPosts();
  }, [loadPosts]);

  const captainTeams =
    myTeams.status === 'ready'
      ? myTeams.teams.filter((t) => t.role === 'captain').map((t) => ({ id: t.team.id, name: t.team.name }))
      : [];

  async function post(choice: SquadChoice) {
    setBusy(choice.type);
    setError(null);
    const { data, error: postError } = await createSquadPost(squadPostParams(booking, choice));
    setBusy(null);
    if (postError) setError(describeSquadError(postError));
    else if (data) setPosted((p) => ({ ...p, [choice.type]: data.id }));
  }

  async function cancel(type: PostType) {
    const id = posted[type];
    if (!id) return;
    setBusy(type);
    setError(null);
    const { error: cancelError } = await cancelSquadPost(id);
    setBusy(null);
    if (cancelError) setError(describeSquadError(cancelError));
    else setPosted((p) => ({ ...p, [type]: undefined }));
  }

  return (
    <SquadNeedPanel
      openSpots={booking.openSpots}
      captainTeams={captainTeams}
      posted={posted}
      busy={busy}
      error={error}
      onPost={post}
      onCancelPost={cancel}
      halfPitch={booking.halfPitch}
    />
  );
}

const styles = StyleSheet.create({
  group: { gap: space.sm },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
