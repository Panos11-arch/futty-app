// R8 (Futty Redesign 2, R8.jpeg used as image 22): the top of another
// player's sheet as one inset night hero. Their circle in a green ring, the
// name (wrapping between words, never shrunk or cut), then one translucent
// pill per fact the card has: @username, position, strong foot, favourite
// player, member since and the level (only when the server sends one, the
// same rule as the S19 card). The friendship buttons sit at the bottom.
//
// The same server data as before (player_profile_card). R8 core: the city
// is one more fact pill, after @username, when the server sends it. Follow
// sits with the friendship buttons (profile-sheet.tsx passes it in actions).
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { Avatar, Text } from '@/components/ui';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { radius, space } from '@/constants/futty-theme';
import { avatarLook } from '@/lib/avatar';
import type { ProfileCard } from '@/lib/friends';
import { t, useTranslation } from '@/lib/i18n';
import { cardLevelLabel, cityLabel, footLabel, memberSinceLabel, positionLabel } from '@/lib/player-card';
import { makeStyles } from '@/lib/theme';

/** The circle inside the ring. */
export const HERO_AVATAR = space.xxl * 3;
const RING = space.xs / 2;

type Fact = { key: string; value: string; label?: string; level?: boolean };

/** One fact per pill, in the card's order; each left out when empty. */
export function heroFacts(card: ProfileCard): Fact[] {
  const facts: Fact[] = [];
  if (card.username) facts.push({ key: 'username', value: `@${card.username}` });
  // R8 core: the city, when the server sends one (never an under-18's to others).
  // N4b-3b: city, position and foot are saved in English; shown in the player's language.
  if (card.city) facts.push({ key: 'city', value: cityLabel(card.city) });
  if (card.position) facts.push({ key: 'position', value: positionLabel(card.position) });
  if (card.preferred_foot) facts.push({ key: 'foot', label: t('nav.card.strongFoot'), value: footLabel(card.preferred_foot) });
  if (card.favourite_player) facts.push({ key: 'favourite', label: t('profile.favourite'), value: card.favourite_player });
  const since = memberSinceLabel(card.member_since);
  if (since) facts.push({ key: 'since', label: t('nav.card.memberSince'), value: since });
  const level = cardLevelLabel(card.level);
  if (level) facts.push({ key: 'level', value: level, level: true });
  return facts;
}

export function ProfileHero({
  card,
  onOpenProfile,
  actions,
}: {
  card: ProfileCard;
  /** The circle and the name open the full profile. */
  onOpenProfile: () => void;
  /** The friendship buttons (FriendActions look 'hero'). */
  actions?: ReactNode;
}) {
  const styles = useStyles();
  const { t: word } = useTranslation();
  const name = card.full_name?.trim() || card.username || word('profile.player');
  const facts = heroFacts(card);

  return (
    <View testID="profile-card" style={styles.hero}>
      <Pressable
        testID="profile-card-open-profile"
        accessibilityRole="button"
        accessibilityLabel={word('nav.card.openProfile', { name })}
        onPress={onOpenProfile}
        style={({ pressed }) => [styles.who, pressed && styles.pressed]}>
        <View testID="profile-card-ring" style={styles.ring}>
          <View testID="profile-card-avatar">
            <Avatar name={name} kit={avatarLook(card)} size={HERO_AVATAR} />
          </View>
        </View>
        <Text testID="profile-card-name" variant="title" tone="onNight" style={styles.name}>
          {name}
        </Text>
      </Pressable>

      {facts.length > 0 ? (
        <View testID="profile-card-details" style={styles.facts}>
          {facts.map((fact) => (
            <View
              key={fact.key}
              testID={fact.level ? 'profile-card-level' : `profile-card-fact-${fact.key}`}
              accessible
              accessibilityLabel={fact.label ? word('nav.card.detail', { label: fact.label, value: fact.value }) : fact.value}
              style={styles.pill}>
              {fact.label ? (
                <Text variant="caption" tone="onNightMuted">
                  {fact.label}
                </Text>
              ) : null}
              <Text
                variant="caption"
                tone={fact.level ? undefined : 'onNight'}
                style={fact.level ? styles.levelText : undefined}
                testID={fact.key === 'username' ? 'profile-card-username' : undefined}>
                {fact.value}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {actions}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  // The one night hero on the sheet: inset by the sheet's padding, radius 28.
  hero: {
    backgroundColor: colors.night,
    borderRadius: radius.hero,
    padding: space.lg,
    gap: space.md,
    alignItems: 'stretch',
  },
  who: { alignItems: 'center', gap: space.sm, minHeight: MIN_TOUCH },
  pressed: { opacity: 0.8 },
  ring: {
    padding: RING,
    borderRadius: radius.pill,
    borderWidth: RING,
    borderColor: colors.green,
  },
  name: { textAlign: 'center' },
  facts: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.xs },
  pill: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: space.xs,
    maxWidth: '100%',
    backgroundColor: colors.onNightPill,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
  },
  // Green text only on night.
  levelText: { color: colors.green },
}));
