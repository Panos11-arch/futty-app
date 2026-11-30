// Community polish (30 November): the booking page's "Invite a player" box,
// made obvious: a bordered input with a search icon and "Type a username",
// players suggested as you type (search_players), and Invite turns green
// once a suggestion is chosen. The invite itself is unchanged (onInvite).
import { useEffect, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';

import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { avatarLook } from '@/lib/avatar';
import { SEARCH_MIN_LENGTH, searchPlayers, type CommunityPlayer } from '@/lib/community';
import { searchInputProps } from '@/lib/keyboard';
import { makeStyles, useTheme } from '@/lib/theme';

/** The most suggestions under the box. */
export const MAX_SUGGESTIONS = 5;
/** A short pause while typing, so each key doesn't query. */
const PAUSE_MS = 300;

/** Players to suggest: those with a username, not the one already typed. */
export function inviteSuggestions(players: CommunityPlayer[], typed = ''): CommunityPlayer[] {
  const exact = typed.trim().toLowerCase();
  return players
    .filter((p): p is CommunityPlayer & { username: string } => !!p.username && p.username.toLowerCase() !== exact)
    .slice(0, MAX_SUGGESTIONS);
}

export type InviteUsernameProps = {
  value: string;
  onChangeText: (text: string) => void;
  onInvite: () => void;
  inviting: boolean;
  error?: string;
  helper?: string;
  /** For tests; the server's player search by default. */
  search?: typeof searchPlayers;
};

export function InviteUsername({
  value,
  onChangeText,
  onInvite,
  inviting,
  error,
  helper,
  search = searchPlayers,
}: InviteUsernameProps) {
  const styles = useStyles();
  const { colors, maxFontSizeMultiplier } = useTheme();
  const [chosen, setChosen] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<CommunityPlayer[]>([]);
  const query = value.trim();
  const isChosen = chosen !== null && chosen === query;

  useEffect(() => {
    if (isChosen || query.length < SEARCH_MIN_LENGTH) {
      setSuggestions([]);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      search(query)
        .then(({ data, error: searchError }) => {
          if (active) setSuggestions(searchError || !data ? [] : inviteSuggestions(data, query));
        })
        .catch(() => active && setSuggestions([]));
    }, PAUSE_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, isChosen, search]);

  function choose(username: string) {
    setChosen(username);
    setSuggestions([]);
    onChangeText(username);
  }

  const note = error ?? helper;
  return (
    <View style={styles.wrap}>
      <View
        testID="booking-detail-invite-box"
        style={[styles.box, { borderColor: error ? colors.danger : colors.border }]}>
        <View
          testID="booking-detail-invite-search-icon"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants">
          <IconSymbol name="magnifyingglass" size={ICON.small} color={colors.inkMuted} />
        </View>
        <TextInput
          testID="booking-detail-invite-username"
          accessibilityLabel="Username"
          accessibilityHint={error}
          accessibilityState={{ disabled: inviting }}
          placeholder="Type a username"
          placeholderTextColor={colors.inkMuted}
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          value={value}
          onChangeText={onChangeText}
          editable={!inviting}
          autoCapitalize="none"
          autoCorrect={false}
          {...searchInputProps}
          style={styles.input}
        />
      </View>
      {suggestions.length > 0 ? (
        <View style={styles.suggestions} testID="booking-detail-invite-suggestions">
          {suggestions.map((p) => (
            <Pressable
              key={p.id}
              testID={`booking-detail-invite-suggestion-${p.id}`}
              accessibilityRole="button"
              accessibilityLabel={`${p.full_name}, @${p.username}`}
              onPress={() => choose(p.username as string)}
              style={({ pressed }) => [styles.suggestion, pressed && styles.pressed]}>
              <Avatar name={p.full_name} kit={avatarLook(p)} size={MIN_TOUCH - space.sm} />
              <View style={styles.flex}>
                <Text variant="body" numberOfLines={1}>
                  {p.full_name}
                </Text>
                <Text variant="caption" tone="inkMuted" numberOfLines={1}>
                  {`@${p.username}`}
                </Text>
              </View>
            </Pressable>
          ))}
        </View>
      ) : null}
      {note ? (
        <Text variant="caption" tone={error ? 'danger' : 'inkMuted'} accessibilityLiveRegion="polite">
          {note}
        </Text>
      ) : null}
      <Button
        testID="booking-detail-invite-send"
        label="Invite"
        variant={isChosen ? 'primary' : 'secondary'}
        onPress={onInvite}
        loading={inviting}
        disabled={!query}
      />
    </View>
  );
}

const useStyles = makeStyles(({ colors, type }) => ({
  wrap: { gap: space.sm },
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: MIN_TOUCH,
    paddingHorizontal: space.md,
    borderWidth: 1,
    borderRadius: radius.control,
    backgroundColor: colors.surface,
  },
  // No lineHeight on a single-line field (see components/ui/text-field.tsx).
  input: {
    flex: 1,
    minHeight: MIN_TOUCH,
    fontSize: type.body.fontSize,
    fontFamily: type.body.fontFamily,
    color: colors.ink,
  },
  suggestions: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.control,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  suggestion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: MIN_TOUCH,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
  },
  pressed: { backgroundColor: colors.fill },
  flex: { flex: 1 },
}));
