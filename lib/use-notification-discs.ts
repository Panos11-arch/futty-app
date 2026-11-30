import { useEffect, useMemo, useState } from 'react';

import { discLookupIds, fetchDiscLookups, type DiscPlayer, type DiscTeam } from '@/lib/notification-inbox';
import type { AppNotification } from '@/lib/notifications';

type Discs = { players: Record<string, DiscPlayer>; teams: Record<string, DiscTeam>; loading: boolean };

/** The players and teams the list's discs show, looked up once per change of
 *  who is in the list (not on every reload of the same rows). */
export function useNotificationDiscs(list: Pick<AppNotification, 'type' | 'data'>[] | null): Discs {
  const { profileIds, teamIds } = useMemo(() => discLookupIds(list ?? []), [list]);
  const key = `${profileIds.join(',')}|${teamIds.join(',')}`;
  const [state, setState] = useState<Discs>({ players: {}, teams: {}, loading: true });

  useEffect(() => {
    if (profileIds.length === 0 && teamIds.length === 0) {
      setState((s) => (s.loading ? { ...s, loading: false } : s));
      return;
    }
    let active = true;
    setState((s) => ({ ...s, loading: true }));
    fetchDiscLookups(profileIds, teamIds).then(({ players, teams }) => {
      if (active) setState({ players, teams, loading: false });
    });
    return () => {
      active = false;
    };
    // The ids are captured by `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return state;
}
