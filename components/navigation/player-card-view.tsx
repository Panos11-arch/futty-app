// S19: the player card itself, like a university digital ID in Futty's style
// (the S19 card mockup; image 20 for the sheet around it). Three parts:
//   1. night top: the bundled Futty logo centred, the avatar as a rounded
//      square on the left, @username, the name in Cairo bold and the A5
//      level in a green pill;
//   2. a dark band: Position · Strong foot, Favourite player, Teams, Member
//      since (each hidden when empty);
//   3. a white bottom: the QR for futty.app/p/<username> and "Tap to view
//      full screen", only when the server says show_qr (never for a minor,
//      and never on another player's card, S20).
// Nothing private is on it. It's a View the Share button captures as a PNG.
import { forwardRef } from 'react';
import { Pressable, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { Avatar, FuttyLogo, initials, Text } from '@/components/ui';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { hairline, radius, space } from '@/constants/futty-theme';
import { avatarLook } from '@/lib/avatar';
import { useTranslation } from '@/lib/i18n';
import { cardLevelLabel, cardLink, footLabel, memberSinceLabel, positionLabel, teamsLabel, type PlayerCard } from '@/lib/player-card';
import { makeStyles, useTheme } from '@/lib/theme';

/** The avatar's rounded square. */
export const CARD_AVATAR = space.xxl * 2 + space.md;
/** The QR on the card; full screen draws it bigger. */
export const CARD_QR = space.xxl * 5;

export type PlayerCardViewProps = {
  card: PlayerCard;
  /** The avatar and name open the player's profile. Left out on the player
   *  page itself (S22), where they aren't a button. */
  onOpenProfile?: () => void;
  /** S22: each team in the Teams line opens its team page (another player's
   *  card). Without it the line is one plain line. */
  onOpenTeam?: (teamId: string) => void;
  /** The QR opens it full screen (your own card only). */
  onOpenQr?: () => void;
  /** S20: another player's card uses its own testIDs; "my-card" by default. */
  testIDPrefix?: string;
};

function Detail({ label, value, wide = false }: { label: string; value: string; wide?: boolean }) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <View style={[styles.detail, wide && styles.detailWide]} accessible accessibilityLabel={t('nav.card.detail', { label, value })}>
      <Text variant="caption" tone="onNightMuted">
        {label}
      </Text>
      <Text variant="callout" tone="onNight" numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

/** S22: the Teams line with each team its own link to the team page. */
function TeamsDetail({
  teams,
  count,
  onOpenTeam,
  id,
}: {
  teams: PlayerCard['teams'];
  count: number;
  onOpenTeam: (teamId: string) => void;
  id: string;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const more = count - teams.length;
  return (
    <View style={[styles.detail, styles.detailWide]}>
      <Text variant="caption" tone="onNightMuted">
        {t('nav.card.teams')}
      </Text>
      <View style={styles.teamLinks}>
        {teams.map((team) => (
          <Pressable
            key={team.id}
            testID={`${id}-team-${team.id}`}
            accessibilityRole="button"
            accessibilityLabel={t('nav.card.openTeam', { name: team.name })}
            onPress={() => onOpenTeam(team.id)}
            style={({ pressed }) => [styles.teamLink, pressed && styles.pressed]}>
            <Text variant="callout" tone="onNight" style={styles.underline} numberOfLines={1}>
              {team.name}
            </Text>
          </Pressable>
        ))}
        {more > 0 ? (
          <Text variant="callout" tone="onNightMuted">
            {`+${more}`}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export const PlayerCardView = forwardRef<View, PlayerCardViewProps>(function PlayerCardView(
  { card, onOpenProfile, onOpenQr, onOpenTeam, testIDPrefix: id = 'my-card' },
  ref,
) {
  // The player's own card keeps its ids written out (.maestro checks them).
  const mine = id === 'my-card';
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const name = card.full_name?.trim() || card.username || t('nav.card.player');
  const look = avatarLook(card);
  const level = cardLevelLabel(card.level);
  const teams = teamsLabel(card.teams, card.team_count);
  const since = memberSinceLabel(card.member_since);
  const hasDetails = !!(card.position || card.preferred_foot || card.favourite_player || teams || since);

  return (
    <View ref={ref} collapsable={false} {...(mine ? { testID: 'my-card' } : { testID: id })} style={styles.card}>
      <View style={styles.top}>
        <View style={styles.logo}>
          <FuttyLogo size={space.xxl} />
        </View>
        <Pressable
          {...(onOpenProfile
            ? {
                ...(mine ? { testID: 'my-card-open-profile' } : { testID: `${id}-open-profile` }),
                accessibilityRole: 'button' as const,
                accessibilityLabel: t('nav.card.openProfile', { name }),
                onPress: onOpenProfile,
              }
            : { disabled: true, accessible: false })}
          style={styles.who}>
          {look ? (
            <View {...(mine ? { testID: 'my-card-avatar' } : { testID: `${id}-avatar` })} style={[styles.avatar, styles.avatarLook]}>
              <Avatar name={name} kit={look} size={CARD_AVATAR} />
            </View>
          ) : (
            <View {...(mine ? { testID: 'my-card-avatar' } : { testID: `${id}-avatar` })} style={[styles.avatar, styles.avatarInitials]}>
              <Text variant="title" tone="greenInk" numberOfLines={1} adjustsFontSizeToFit>
                {initials(name)}
              </Text>
            </View>
          )}
          <View style={styles.names}>
            {card.username ? (
              <Text {...(mine ? { testID: 'my-card-username' } : { testID: `${id}-username` })} variant="callout" tone="onNightMuted" numberOfLines={1}>
                {`@${card.username}`}
              </Text>
            ) : null}
            <Text {...(mine ? { testID: 'my-card-name' } : { testID: `${id}-name` })} variant="title" tone="onNight" numberOfLines={2}>
              {name}
            </Text>
            {level ? (
              <View {...(mine ? { testID: 'my-card-level' } : { testID: `${id}-level` })} style={styles.levelPill}>
                <Text variant="caption" style={{ color: colors.green }}>
                  {level}
                </Text>
              </View>
            ) : null}
          </View>
        </Pressable>
      </View>

      {hasDetails ? (
        <View {...(mine ? { testID: 'my-card-details' } : { testID: `${id}-details` })} style={styles.band}>
          {card.position ? <Detail label={t('nav.card.position')} value={positionLabel(card.position)} /> : null}
          {card.preferred_foot ? <Detail label={t('nav.card.strongFoot')} value={footLabel(card.preferred_foot)} /> : null}
          {card.favourite_player ? <Detail label={t('nav.card.favouritePlayer')} value={card.favourite_player} /> : null}
          {teams && onOpenTeam ? (
            <TeamsDetail teams={card.teams} count={card.team_count} onOpenTeam={onOpenTeam} id={id} />
          ) : teams ? (
            <Detail label={t('nav.card.teams')} value={teams} />
          ) : null}
          {since ? <Detail label={t('nav.card.memberSince')} value={since} wide /> : null}
        </View>
      ) : null}

      {card.show_qr && card.username && onOpenQr ? (
        <Pressable
          {...(mine ? { testID: 'my-card-qr' } : { testID: `${id}-qr` })}
          accessibilityRole="button"
          accessibilityLabel={t('nav.card.qr')}
          onPress={onOpenQr}
          style={styles.bottom}>
          <QRCode value={cardLink(card.username)} size={CARD_QR} color={colors.night} backgroundColor={colors.onNight} />
        </Pressable>
      ) : null}
    </View>
  );
});

const useStyles = makeStyles(({ colors }) => ({
  card: {
    borderRadius: radius.card,
    overflow: 'hidden',
    borderWidth: hairline,
    borderColor: colors.border,
    backgroundColor: colors.night,
  },
  top: { backgroundColor: colors.night, padding: space.lg, gap: space.md },
  logo: { alignItems: 'center' },
  who: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: MIN_TOUCH },
  avatar: {
    width: CARD_AVATAR,
    height: CARD_AVATAR,
    borderRadius: radius.card,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // The avatar's own circle is canvas too, so the square reads as one shape.
  avatarLook: { backgroundColor: colors.canvas },
  avatarInitials: { backgroundColor: colors.green },
  names: { flex: 1, gap: space.xs / 2, alignItems: 'flex-start' },
  levelPill: {
    marginTop: space.xs,
    backgroundColor: colors.greenSoft,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: space.xs / 2,
  },
  band: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    backgroundColor: colors.night,
    borderTopWidth: hairline,
    borderTopColor: colors.onNightMuted,
  },
  detail: { width: '50%', paddingRight: space.sm, gap: space.xs / 2 },
  detailWide: { width: '100%' },
  teamLinks: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.md },
  teamLink: { minHeight: MIN_TOUCH, justifyContent: 'center' },
  underline: { textDecorationLine: 'underline' },
  pressed: { opacity: 0.7 },
  bottom: {
    alignItems: 'center',
    gap: space.sm,
    padding: space.lg,
    backgroundColor: colors.onNight,
  },
}));
