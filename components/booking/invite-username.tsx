// The booking page's Invite search (Community polish, 30 November; R1,
// Futty Redesign 2 01 Booking): a 48pt search pill with "Type a username",
// players (and, when the screen passes my teams' invite, my teams) suggested
// from the first letter (useSearchSuggestions). Tapping a player fills the
// box and turns Invite green, as choosing a username always did; a row's
// Invite pill invites that username at once. A team's Invite pill invites
// that team's members (invite_team_to_booking), as the Invite a team chip
// does. The invite itself is unchanged (onInvite).
//
// R5a (Panos, 3 December): the screen is told when the box is focused or
// typed in (it scrolls the box to the top, so the suggestions are above the
// keyboard) and whether the list is open (dragging the names then keeps the
// keyboard): useSuggestionScroll.
import { useEffect, useState } from 'react';
import { TextInput, View } from 'react-native';

import { sentLine, type InviteResult } from '@/components/booking/invite-many';
import { playerSuggestion, SearchSuggestions, teamSuggestion, useSuggestionsOpen } from '@/components/booking/search-suggestions';
import { Button } from '@/components/ui/button';
import { ICON } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import type { CommunityPlayer } from '@/lib/community';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import { searchInputProps } from '@/lib/keyboard';
import { useSearchSuggestions } from '@/lib/search-suggestions';
import { makeStyles, useTheme } from '@/lib/theme';

/** The most player suggestions under the box. */
export const MAX_SUGGESTIONS = 5;

/** Players to suggest: those with a username, not the one already typed. */
export function inviteSuggestions(
  players: CommunityPlayer[],
  typed = '',
): (CommunityPlayer & { username: string })[] {
  const exact = typed.trim().toLowerCase();
  return players
    .filter((p): p is CommunityPlayer & { username: string } => !!p.username && p.username.toLowerCase() !== exact)
    .slice(0, MAX_SUGGESTIONS);
}

export type InviteUsernameProps = {
  value: string;
  onChangeText: (text: string) => void;
  /** Invites what's in the box, or the username given (a suggestion's Invite pill). */
  onInvite: (username?: string) => void;
  inviting: boolean;
  error?: string;
  helper?: string;
  /** My teams' invite (S20A): my teams are suggested too. Left out: players only. */
  onInviteTeam?: (teamId: string) => Promise<InviteResult>;
  /** R5a: the box was focused or typed in; and it lost focus. */
  onShowBox?: () => void;
  onLeaveBox?: () => void;
  /** R5a: whether the suggestion list is on screen. */
  onListOpenChange?: (open: boolean) => void;
};

export function InviteUsername({
  value,
  onChangeText,
  onInvite,
  inviting,
  error,
  helper,
  onInviteTeam,
  onShowBox,
  onLeaveBox,
  onListOpenChange,
}: InviteUsernameProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors, maxFontSizeMultiplier } = useTheme();
  const [chosen, setChosen] = useState<string | null>(null);
  const [teamBusy, setTeamBusy] = useState<string | null>(null);
  const [teamLine, setTeamLine] = useState<{ text: string; error: boolean } | null>(null);
  const list = useSuggestionsOpen();
  const query = value.trim();
  const isChosen = chosen !== null && chosen === query;
  const result = useSearchSuggestions(isChosen ? '' : query, { players: true, teams: Boolean(onInviteTeam) });
  const listOpen = list.open && !isChosen && result.active;
  useEffect(() => {
    onListOpenChange?.(listOpen);
  }, [listOpen, onListOpenChange]);

  function choose(username: string) {
    setChosen(username);
    list.hide();
    onChangeText(username);
  }

  async function inviteTeam(teamId: string, name: string) {
    if (!onInviteTeam || teamBusy) return;
    setTeamBusy(teamId);
    setTeamLine(null);
    const { count, error: teamError } = await onInviteTeam(teamId);
    setTeamBusy(null);
    if (teamError) {
      haptic.error();
      setTeamLine({ text: teamError, error: true });
      return;
    }
    haptic.success();
    list.hide();
    setTeamLine({ text: sentLine(count, name), error: false });
  }

  const players = inviteSuggestions(result.players, query).map((p) =>
    playerSuggestion(p, {
      testID: `booking-detail-invite-suggestion-${p.id}`,
      onPress: () => choose(p.username),
      action: {
        label: t('community.invite.invite'),
        testID: `booking-detail-invite-suggestion-${p.id}-invite`,
        onPress: () => {
          list.hide();
          onInvite(p.username);
        },
      },
    }),
  );
  // Only my teams: inviting a team here invites its members (decided for R1).
  const teams = onInviteTeam
    ? result.teams
        .filter((team) => team.is_member)
        .map((team) =>
          teamSuggestion(team, {
            testID: `booking-detail-invite-team-suggestion-${team.id}`,
            action: {
              label: t('community.invite.invite'),
              variant: 'secondary',
              testID: `booking-detail-invite-team-suggestion-${team.id}-invite`,
              onPress: () => void inviteTeam(team.id, team.name),
            },
          }),
        )
    : [];

  const note = error ?? helper;
  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <View testID="booking-detail-invite-box" style={[styles.box, error ? { borderColor: colors.danger } : null]}>
          <View
            testID="booking-detail-invite-search-icon"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants">
            <IconSymbol name="magnifyingglass" size={ICON.small} color={colors.inkMuted} />
          </View>
          <TextInput
            testID="booking-detail-invite-username"
            accessibilityLabel={t('auth.common.username')}
            accessibilityHint={error}
            accessibilityState={{ disabled: inviting }}
            placeholder={t('booking.invite.typeUsername')}
            placeholderTextColor={colors.inkMuted}
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            value={value}
            onChangeText={(text) => {
              list.show();
              setTeamLine(null);
              onChangeText(text);
              onShowBox?.();
            }}
            onFocus={() => {
              list.show();
              onShowBox?.();
            }}
            onBlur={onLeaveBox}
            editable={!inviting}
            autoCapitalize="none"
            autoCorrect={false}
            {...searchInputProps}
            style={styles.input}
          />
        </View>
        <Button
          testID="booking-detail-invite-send"
          label={t('community.invite.invite')}
          variant={isChosen ? 'primary' : 'secondary'}
          onPress={() => onInvite()}
          loading={inviting}
          disabled={!query}
        />
      </View>
      <SearchSuggestions
        testID="booking-detail-invite-suggestions"
        result={result}
        open={listOpen}
        players={players}
        teams={teams}
      />
      {note ? (
        <Text variant="caption" tone={error ? 'danger' : 'inkMuted'} accessibilityLiveRegion="polite">
          {note}
        </Text>
      ) : null}
      {teamLine ? (
        <Text
          testID="booking-detail-invite-team-line"
          variant="caption"
          tone={teamLine.error ? 'danger' : 'inkMuted'}
          accessibilityLiveRegion="polite">
          {teamLine.text}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors, type, hairline }) => ({
  wrap: { gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  // A 48pt search pill (Futty Redesign 2): fill, with a hairline border.
  box: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: controlSize.input,
    paddingHorizontal: space.lg,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
  },
  // No lineHeight on a single-line field (see components/ui/text-field.tsx).
  input: {
    flex: 1,
    minHeight: controlSize.input,
    fontSize: type.body.fontSize,
    fontFamily: type.body.fontFamily,
    color: colors.ink,
  },
}));
