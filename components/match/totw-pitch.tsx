// A Team of the Week on a pitch, laid out like SofaScore's Team of the Round
// (images 13 and 15; match-record.md decision 1k): a night pitch with thin
// lines, strikers at the top and the keeper at the bottom, rows spaced for
// the format (5- to 11-a-side). Each player is a PlayerDisc: their Futty
// avatar, their Futty team's badge bottom right where the server names the
// team, the short name underneath ("P. Alepis"), then a large rating badge
// (image 15), clear of the team badge and solid on the night pitch.
// The full name, slot and stats go to a screen reader. A slot with no
// eligible player is an outlined circle saying so. Names are exactly as the
// server gives them (a minor's first name only). Shared: Rankings and the
// S10 competition page (Team of the Week, Team of the tournament).
import { Pressable, View } from 'react-native';

import { useOpenPlayer } from '@/components/friends/profile-sheet';
import { PitchLines } from '@/components/match/pitch-lines';
import { RatingBadge } from '@/components/match/rating-badge';
import { TeamBadge } from '@/components/match/team-badge';
import { PlayerDisc, playerDiscSize } from '@/components/ui/player-disc';
import { pitchDisc, radius, space, type PitchPlayers } from '@/constants/futty-theme';
import {
  formatRating,
  lineup,
  SLOT_LABELS,
  statLine,
  type LineupSlot,
  type TeamOfTheWeekPlayer,
  type TeamShape,
  type TeamSlot,
} from '@/lib/match/stats-api';
import { t, useTranslation } from '@/lib/i18n';
import { pitchPlayers, pitchRowGap, shortName } from '@/lib/pitch';
import { makeStyles } from '@/lib/theme';

/** N4b-5d: read when shown, in the language shown then. */
export function noEligiblePlayer(): string {
  return t('games.totw.noEligible');
}

/** Top of the pitch to the bottom: strikers, midfield, defence, keeper. */
const ROWS: TeamSlot[] = ['fwd', 'mid', 'def', 'gk'];

export type TotwPitchProps = {
  players: TeamOfTheWeekPlayer[];
  shape: TeamShape;
  /** Defaults to opening the player's profile. */
  onPressPlayer?: (player: TeamOfTheWeekPlayer) => void;
  testID?: string;
};

/** "Panos Alepis, Striker, rating 8.9, 4 G · 1 A, Player of the week, Kato United". */
export function pitchPlayerLabel(p: TeamOfTheWeekPlayer): string {
  return [
    p.name,
    SLOT_LABELS[p.slot],
    t('ui.rating', { rating: formatRating(p.average_rating) }),
    statLine(p),
    p.player_of_the_week ? t('games.totw.playerOfTheWeek') : '',
    p.team?.name ?? '',
  ]
    .filter(Boolean)
    .join(', ');
}

function Spot({
  slot,
  players,
  onPress,
}: {
  slot: LineupSlot & { index: number };
  players: PitchPlayers;
  onPress: (p: TeamOfTheWeekPlayer) => void;
}) {
  const styles = useStyles();
  // Subscribe, so a language change says the words again.
  useTranslation();
  const p = slot.player;
  if (!p) {
    return (
      <View style={styles.spot}>
        <PlayerDisc
          testID={`totw-pitch-empty-${slot.slot}-${slot.index}`}
          name={noEligiblePlayer()}
          players={players}
          empty
          onNight
          accessibilityLabel={`${SLOT_LABELS[slot.slot]}: ${noEligiblePlayer()}`}
        />
      </View>
    );
  }
  const badgeSize = Math.round(playerDiscSize(players) * pitchDisc.badgeShare);
  return (
    // One button to a screen reader: the disc, whose label says the rating.
    // The badge is hidden from it and only widens what a tap can hit.
    <View style={styles.spot}>
      <PlayerDisc
        testID={`totw-pitch-player-${p.profile_id}`}
        name={shortName(p.name)}
        players={players}
        avatar={p.kit}
        teamBadge={p.team ? <TeamBadge name={p.team.name} size={badgeSize} /> : null}
        onNight
        accessibilityLabel={pitchPlayerLabel(p)}
        onPress={() => onPress(p)}
      />
      <Pressable
        testID={`totw-pitch-player-${p.profile_id}-rating`}
        accessibilityLabel={pitchPlayerLabel(p)}
        onPress={() => onPress(p)}
        hitSlop={{ bottom: space.sm, left: space.sm, right: space.sm }}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.rating}>
        <RatingBadge rating={p.average_rating} size="regular" testID={`totw-pitch-player-${p.profile_id}-rating-badge`} />
      </Pressable>
    </View>
  );
}

export function TotwPitch({ players, shape, onPressPlayer, testID = 'totw-pitch' }: TotwPitchProps) {
  const styles = useStyles();
  // S22: a player opens the screen's profile sheet unless the caller says otherwise.
  const openPlayer = useOpenPlayer();
  const press = onPressPlayer ?? ((p: TeamOfTheWeekPlayer) => openPlayer(p.profile_id));
  const perSide = pitchPlayers(shape.format);
  const slots = lineup(players, shape);
  const rows = ROWS.map((row) =>
    slots
      .map((s, i) => ({ ...s, index: i }))
      .filter((spot) => spot.slot === row)
      .map((s, i) => ({ ...s, index: i })),
  ).filter((r) => r.length > 0);
  return (
    <View testID={testID} style={styles.pitch}>
      <PitchLines />
      <View testID={`${testID}-rows`} style={{ gap: pitchRowGap(perSide) }}>
        {rows.map((row) => (
          <View key={row[0].slot} testID={`${testID}-row-${row[0].slot}`} style={styles.row}>
            {row.map((spot) => (
              <Spot key={`${spot.slot}-${spot.index}`} slot={spot} players={perSide} onPress={press} />
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  pitch: {
    backgroundColor: colors.night,
    borderRadius: radius.card,
    overflow: 'hidden',
    paddingVertical: space.xl,
    paddingHorizontal: space.xs,
  },
  row: { flexDirection: 'row', justifyContent: 'space-evenly', alignItems: 'flex-start' },
  spot: { flex: 1, alignItems: 'center', gap: space.xs },
  // Solid behind every band, so a translucent one never shows the pitch.
  rating: { backgroundColor: colors.surface, borderRadius: radius.chip },
}));
