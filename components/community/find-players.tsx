// S7: the Find players tab: Players | Teams, with the results of the search
// submitted in the header's field (R2: the one search field).
// Players with no query: "Start following some accounts", then "From your
// contacts". Teams with no query: every team. Friends (S20) come here later.
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { ContactsSection } from '@/components/community/contacts-section';
import { FollowSuggestions } from '@/components/community/follow-suggestions';
import { FollowToggle } from '@/components/community/follow-toggle';
import { useOpenPlayer } from '@/components/friends/profile-sheet';
import { PersonRow, RowsSkeleton } from '@/components/community/person-row';
import { TeamsList } from '@/components/community/teams-list';
import { Banner } from '@/components/ui/banner';
import { EmptyState } from '@/components/ui/empty-state';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { space } from '@/constants/futty-theme';
import { avatarLook } from '@/lib/avatar';
import { SEARCH_MIN_LENGTH, searchPlayers, type CommunityPlayer } from '@/lib/community';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';
import type { useFollows } from '@/lib/use-follows';
import { keyboardListProps, keyboardScrollProps, useKeyboardInset } from '@/lib/keyboard';

export type FindView = 'players' | 'teams';

type SearchState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; players: CommunityPlayer[] };

function PlayerResults({ query, follows }: { query: string; follows: ReturnType<typeof useFollows> }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const openPlayer = useOpenPlayer();
  const [state, setState] = useState<SearchState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setState({ status: 'loading' });
    searchPlayers(query).then(({ data, error }) => {
      if (!active) return;
      setState(error || !data ? { status: 'error' } : { status: 'ready', players: data });
    });
    return () => {
      active = false;
    };
  }, [query, attempt]);

  if (state.status === 'loading') return <RowsSkeleton testID="player-search-skeleton" />;
  if (state.status === 'error') {
    return (
      <Banner
        tone="danger"
        message={t('community.findPlayers.searchFailed')}
        action={{ label: t('community.tryAgain'), onPress: () => setAttempt((n) => n + 1) }}
      />
    );
  }
  if (state.players.length === 0) return <EmptyState icon="magnifyingglass" message={t('community.findPlayers.none')} />;

  return (
    <View style={styles.list}>
      {state.players.map((p) => (
        <PersonRow
          key={p.id}
          testID={`player-result-${p.id}`}
          name={p.full_name}
          subtitle={p.username ? `@${p.username}` : null}
          kit={avatarLook(p)}
          onPress={() => openPlayer(p.id)}
          actions={
            <FollowToggle
              testID={`player-follow-${p.id}`}
              targetType="player"
              targetId={p.id}
              name={p.full_name}
              follows={follows}
              compact
            />
          }
        />
      ))}
    </View>
  );
}

export function FindPlayers({
  follows,
  query,
  onCreateTeam,
}: {
  follows: ReturnType<typeof useFollows>;
  /** The submitted search; empty: people to follow, or every team. */
  query: string;
  onCreateTeam: () => void;
}) {
  const keyboardInset = useKeyboardInset();
  const styles = useStyles();
  const { t } = useTranslation();
  const [view, setView] = useState<FindView>('players');
  const searching = query.trim().length >= SEARCH_MIN_LENGTH;

  return (
    <ScrollView
      testID="community-find-players"
      style={[styles.flex, { marginBottom: keyboardInset }]}
      contentContainerStyle={styles.content}
      {...keyboardListProps}
      {...keyboardScrollProps}>
      <SegmentedControl
        accessibilityLabel={t('community.findPlayers.playersOrTeams')}
        options={[
          { value: 'players', label: t('community.findPlayers.players'), testID: 'community-find-players-tab' },
          { value: 'teams', label: t('community.findPlayers.teams'), testID: 'community-find-teams-tab' },
        ]}
        value={view}
        onChange={setView}
      />

      {view === 'players' ? (
        searching ? (
          <PlayerResults query={query.trim()} follows={follows} />
        ) : (
          <View style={styles.sections}>
            <FollowSuggestions follows={follows} />
            <ContactsSection follows={follows} />
          </View>
        )
      ) : (
        <TeamsList query={searching ? query : ''} follows={follows} onCreateTeam={onCreateTeam} />
      )}
    </ScrollView>
  );
}

const useStyles = makeStyles(() => ({
  flex: { flex: 1 },
  content: { gap: space.md, padding: space.lg, paddingBottom: space.xxl * 3 },
  sections: { gap: space.xl },
  list: { gap: space.md },
}));
