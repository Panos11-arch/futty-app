import { useEffect, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import { inviteSuggestions } from '@/components/booking/invite-username';
import { playerSuggestion, SearchSuggestions, useSuggestionsOpen } from '@/components/booking/search-suggestions';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { shareTeamInvite } from '@/lib/invite';
import { describeInviteError } from '@/lib/invites';
import { findProfileByUsername, inviteTeamMember } from '@/lib/teams';
import { searchInputProps } from '@/lib/keyboard';
import { useSearchSuggestions } from '@/lib/search-suggestions';

/** One "add a player" or "add a substitute" row — looks a username up and
 *  sends them a team invite if found (they join once they accept), or offers
 *  to invite them by link if not. Players are suggested from the first letter
 *  (by name or username, search_players), as on the booking page: tapping a
 *  player fills the box, a row's Invite pill invites them at once. Shared by the
 *  League tab's register-a-new-team flow and the Team tab's "fill your
 *  roster" flow for an already-registered team. */
export function AddPlayerRow({
  teamId,
  teamName,
  inviterUsername,
  role,
  remaining,
  onAdded,
  onShowBox,
  onLeaveBox,
  onListOpenChange,
  onLayout,
}: {
  teamId: string;
  teamName: string;
  inviterUsername: string | null;
  role: 'player' | 'substitute';
  remaining: number;
  onAdded: (username: string) => void;
  /** As the booking page's boxes (components/booking/suggestion-scroll.ts):
   *  the box was focused or typed in, and it lost focus, so the screen can
   *  scroll it up with its names above the keyboard. */
  onShowBox?: () => void;
  onLeaveBox?: () => void;
  /** Whether the suggestion list is on screen, so a drag scrolls the names
   *  instead of closing the keyboard (and the list with it). */
  onListOpenChange?: (open: boolean) => void;
  onLayout?: (e: LayoutChangeEvent) => void;
}) {
  const { t } = useTranslation();
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState<string | null>(null);
  const [invited, setInvited] = useState<string | null>(null);
  const list = useSuggestionsOpen();
  const query = username.trim();
  const result = useSearchSuggestions(list.open ? query : '', { players: true });
  const listOpen = remaining > 0 && list.open && result.active;
  useEffect(() => {
    onListOpenChange?.(listOpen);
  }, [listOpen, onListOpenChange]);

  if (remaining <= 0) return null;

  async function invite(profileId: string, name: string) {
    setBusy(true);
    setError(null);
    setNotFound(null);
    setInvited(null);
    const { error: inviteError } = await inviteTeamMember(teamId, profileId, role);
    setBusy(false);
    if (inviteError) {
      setError(describeInviteError(inviteError));
    } else {
      setUsername('');
      setInvited(name);
      onAdded(name);
    }
  }

  async function submit() {
    const trimmed = username.trim();
    if (!trimmed || busy) return;

    setBusy(true);
    setError(null);
    setNotFound(null);
    setInvited(null);

    const { data: matches, error: lookupError } = await findProfileByUsername(trimmed);

    if (lookupError) {
      setBusy(false);
      setError(lookupError.message);
      return;
    }
    if (!matches || matches.length === 0) {
      setBusy(false);
      setNotFound(trimmed);
      return;
    }

    await invite(matches[0].id, matches[0].username ?? trimmed);
  }

  const rows = inviteSuggestions(result.players, query).map((p) =>
    playerSuggestion(p, {
      testID: `add-player-suggestion-${p.id}`,
      onPress: () => {
        list.hide();
        setUsername(p.username);
        setNotFound(null);
      },
      action: {
        label: t('addPlayer.invite'),
        testID: `add-player-suggestion-${p.id}-invite`,
        onPress: () => {
          list.hide();
          if (!busy) void invite(p.id, p.username);
        },
      },
    }),
  );

  const label = t(role === 'substitute' ? 'addPlayer.addSubstitute' : 'addPlayer.addPlayer', { count: remaining });

  return (
    <View style={styles.addRow} onLayout={onLayout}>
      <TextField
        label={label}
        value={username}
        onChangeText={(text) => {
          list.show();
          onShowBox?.();
          setUsername(text);
          setNotFound(null);
        }}
        onFocus={() => {
          list.show();
          onShowBox?.();
        }}
        onBlur={onLeaveBox}
        placeholder={t('addPlayer.username')}
        autoCapitalize="none"
        editable={!busy}
        {...searchInputProps}
        onSubmitEditing={() => {
          searchInputProps.onSubmitEditing();
          list.hide();
          void submit();
        }}
      />
      <SearchSuggestions
        testID={`add-${role}-suggestions`}
        result={result}
        open={list.open}
        players={rows}
      />
      {error ? (
        <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      {invited ? (
        <Text variant="callout" tone="inkMuted">
          {t('addPlayer.sent', { name: invited })}
        </Text>
      ) : null}
      {notFound ? (
        <>
          <Text variant="callout" tone="inkMuted">
            {t('addPlayer.notOnFutty', { username: notFound })}
          </Text>
          <Button
            label={t('addPlayer.inviteByMessage')}
            variant="secondary"
            onPress={() => shareTeamInvite({ teamName, inviterUsername })}
          />
        </>
      ) : (
        <Button label={t('addPlayer.invite')} onPress={submit} disabled={!username.trim()} loading={busy} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  addRow: { gap: space.sm },
});
