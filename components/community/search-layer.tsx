// R2: the Community search suggestions, floating over the tabs and the feed
// right under the search field, so nothing moves when answers arrive. A tap
// outside closes them. Players open their profile, teams their page.
import { router } from 'expo-router';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { playerSuggestion, SearchSuggestions, teamSuggestion } from '@/components/booking/search-suggestions';
import { useOpenPlayer } from '@/components/friends/profile-sheet';
import { TAB_BAR_HEIGHT } from '@/components/ui/foundation';
import { floatShadow, radius, space } from '@/constants/futty-theme';
import { fitSuggestions, suggestionRows } from '@/lib/community-suggestions';
import { useKeyboardHeight } from '@/lib/keyboard';
import { teamHref } from '@/lib/messages';
import { useSearchSuggestions } from '@/lib/search-suggestions';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

export function SearchLayer({
  query,
  open,
  top,
  height,
  onClose,
}: {
  query: string;
  open: boolean;
  /** Where the list starts: the bottom of the search field. */
  top: number;
  /** The screen's height above the tab bar (0 until measured). */
  height: number;
  onClose: () => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const openPlayer = useOpenPlayer();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const result = useSearchSuggestions(open ? query : '', { players: true, teams: true });
  if (!result.active) return null;

  const close = () => {
    Keyboard.dismiss();
    onClose();
  };
  // The keyboard also covers the tab bar, which this screen ends above.
  const tabBar = space.sm + TAB_BAR_HEIGHT + (insets.bottom > 0 ? insets.bottom : space.md);
  const free = height > 0 ? height - top - Math.max(0, keyboard - tabBar) : 0;
  const [players, teams] = fitSuggestions(result.players, result.teams, suggestionRows(free));
  const words = result.error !== null || (!result.loading && players.length === 0 && teams.length === 0);

  return (
    <>
      <Pressable
        testID="community-search-suggestions-close"
        accessibilityRole="button"
        accessibilityLabel={t('community.search.close')}
        onPress={close}
        style={[styles.backdrop, { top }]}
      />
      <View style={[styles.layer, words && styles.words, { top }]}>
        <SearchSuggestions
          testID="community-search-suggestions"
          result={result}
          open
          players={players.map((p) =>
            playerSuggestion(p, {
              testID: `community-suggestion-player-${p.id}`,
              onPress: () => {
                close();
                openPlayer(p.id);
              },
            }),
          )}
          teams={teams.map((team) =>
            teamSuggestion(team, {
              testID: `community-suggestion-team-${team.id}`,
              onPress: () => {
                close();
                router.push(teamHref(team.id));
              },
            }),
          )}
        />
      </View>
    </>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  backdrop: { ...StyleSheet.absoluteFillObject },
  layer: {
    position: 'absolute',
    left: space.lg,
    right: space.lg,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    ...floatShadow,
  },
  // One line (nothing found, an error) has no card of its own.
  words: { padding: space.lg },
}));
