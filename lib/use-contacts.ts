import { useCallback, useState } from 'react';

import { contactsPermissionGranted, matchContacts, readDeviceContacts, type MatchedContact, type UnmatchedContact } from '@/lib/contacts';

type ContactsState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'denied'; canAskAgain: boolean }
  | { status: 'error'; message: string }
  | { status: 'ready'; matched: MatchedContact[]; unmatched: UnmatchedContact[] };

/** Contacts access is opt-in (there's no reason to prompt for it before the
 *  Contacts tab is even opened) — starts 'idle' until load() is called. */
export function useContacts() {
  const [state, setState] = useState<ContactsState>({ status: 'idle' });

  const load = useCallback(async () => {
    setState({ status: 'loading' });

    const result = await readDeviceContacts();
    if (result.status === 'denied') {
      setState({ status: 'denied', canAskAgain: result.canAskAgain });
      return;
    }

    const { matched, unmatched, error } = await matchContacts(result.contacts);
    if (error) {
      setState({ status: 'error', message: error.message });
      return;
    }

    setState({ status: 'ready', matched, unmatched });
  }, []);

  /** Back from Settings: loads only if contacts are now allowed, so a person
   *  who still hasn't allowed them sees no flash of loading. */
  const recheck = useCallback(async () => {
    if (await contactsPermissionGranted()) await load();
  }, [load]);

  return { ...state, load, recheck };
}
