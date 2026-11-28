// S21: loading a dream team, or the five-format summary for the Profile row.
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  type DreamFormat,
  type DreamSummary,
  type DreamTeam,
  fetchDreamTeam,
  fetchDreamTeamByUsername,
  fetchDreamTeamSummary,
} from '@/lib/dream-teams';

export type DreamTeamState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  /** No such player (deleted, unknown, or a minor's link opened by an adult). */
  | { status: 'missing' }
  | { status: 'ready'; team: DreamTeam };

export type DreamOwner = { profileId: string | null } | { username: string };

/** One team. Keeps only the latest answer when the owner or format changes. */
export function useDreamTeam(owner: DreamOwner, format: DreamFormat | null) {
  const [state, setState] = useState<DreamTeamState>({ status: 'loading' });
  const request = useRef(0);
  const profileId = 'profileId' in owner ? owner.profileId : null;
  const username = 'username' in owner ? owner.username : null;

  const reload = useCallback(async () => {
    const id = ++request.current;
    if (format === null || (!profileId && !username)) {
      setState({ status: 'missing' });
      return;
    }
    setState({ status: 'loading' });
    const result = username ? await fetchDreamTeamByUsername(username, format) : await fetchDreamTeam(profileId!, format);
    if (id !== request.current) return;
    if (result.error !== null) setState({ status: 'error', message: result.error });
    else if (!result.data) setState({ status: 'missing' });
    else setState({ status: 'ready', team: result.data });
  }, [format, profileId, username]);

  useEffect(() => {
    reload();
    return () => {
      request.current += 1;
    };
  }, [reload]);

  return { ...state, reload };
}

export type DreamSummaryState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; summary: DreamSummary };

/** Which formats a player has saved, for the Profile row. */
export function useDreamTeamSummary(profileId: string | null) {
  const [state, setState] = useState<DreamSummaryState>({ status: 'loading' });
  const request = useRef(0);

  const reload = useCallback(async () => {
    if (!profileId) return;
    const id = ++request.current;
    const result = await fetchDreamTeamSummary(profileId);
    if (id !== request.current) return;
    if (result.error !== null) setState({ status: 'error', message: result.error });
    else setState({ status: 'ready', summary: result.data ?? [] });
  }, [profileId]);

  useEffect(() => {
    reload();
    return () => {
      request.current += 1;
    };
  }, [reload]);

  return { ...state, reload };
}
