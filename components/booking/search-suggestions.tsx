// R1: the suggestions under a booking search field (Futty Redesign 2, 01
// Booking): R0's SuggestionList fed by useSearchSuggestions, plus the one
// line for nothing found and a one-line error with Try again. The list
// closes when the keyboard closes (an outside tap or a drag of the screen's
// list closes it: keyboardListProps), and when the screen says so.
import { useEffect, useState } from 'react';
import { Keyboard, Platform, View } from 'react-native';

import { Button, SuggestionList, Text, type Suggestion } from '@/components/ui';
import { TeamBadge } from '@/components/match/team-badge';
import { controlSize, space } from '@/constants/futty-theme';
import { avatarLook } from '@/lib/avatar';
import type { TeamResult } from '@/lib/booking-opposition';
import type { CommunityPlayer } from '@/lib/community';
import type { SearchSuggestions as Result } from '@/lib/search-suggestions';
import { makeStyles } from '@/lib/theme';
import { cityLabel } from '@/lib/city-label';
import { t as word, useTranslation } from '@/lib/i18n';

/** Nothing found: one line. */
export function nothingFoundLine(text: string): string {
  return word('bookSearch.suggestions.nothingFound', { text });
}

/** Open while typing; closed once the keyboard closes or a row is picked. */
export function useSuggestionsOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const sub = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setOpen(false));
    return () => sub.remove();
  }, []);
  return { open, show: () => setOpen(true), hide: () => setOpen(false) };
}

/** A player's row: their avatar, name and @username. */
export function playerSuggestion(
  p: CommunityPlayer,
  opts: Pick<Suggestion, 'onPress' | 'action' | 'testID'>,
): Suggestion {
  return {
    key: `p-${p.id}`,
    name: p.full_name,
    subtitle: p.username ? `@${p.username}` : undefined,
    avatar: { name: p.full_name, kit: avatarLook(p) },
    ...opts,
  };
}

/** A team's row: its badge, name and city. */
export function teamSuggestion(team: TeamResult, opts: Pick<Suggestion, 'onPress' | 'action' | 'testID'>): Suggestion {
  return {
    key: `t-${team.id}`,
    name: team.name,
    subtitle: team.city ? cityLabel(team.city) : undefined,
    badge: <TeamBadge name={team.name} kitColour={team.kit_colour} size={controlSize.circle.md} />,
    ...opts,
  };
}

export type SearchSuggestionsProps = {
  result: Result;
  open: boolean;
  /** The rows to show; a team left out (null) is not listed. */
  players?: Suggestion[];
  teams?: Suggestion[];
  testID: string;
};

export function SearchSuggestions({ result, open, players = [], teams = [], testID }: SearchSuggestionsProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  if (!open || !result.active) return null;
  if (result.error) {
    return (
      <View testID={`${testID}-error`} style={styles.line}>
        <Text variant="callout" tone="danger" style={styles.grow} accessibilityLiveRegion="polite">
          {result.error}
        </Text>
        <Button label={t('ui.tryAgain')} variant="secondary" size="sm" onPress={result.retry} testID={`${testID}-retry`} />
      </View>
    );
  }
  if (!result.loading && players.length === 0 && teams.length === 0) {
    return (
      <Text testID={`${testID}-none`} variant="callout" tone="inkMuted" accessibilityLiveRegion="polite">
        {nothingFoundLine(result.query)}
      </Text>
    );
  }
  return (
    <SuggestionList
      testID={testID}
      query={result.query}
      loading={result.loading}
      sections={[
        { title: t('community.findPlayers.players'), items: players },
        { title: t('community.findPlayers.teams'), items: teams },
      ]}
    />
  );
}

const useStyles = makeStyles(() => ({
  line: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  grow: { flex: 1 },
}));
