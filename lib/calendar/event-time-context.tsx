// Android bug hunt 12 Dec (bug 11): which zone a tournament page shows its
// times in. The page says once whether it is an EFEK tournament; fixture
// rows, the knockout, sign-up deadlines and entry payments read it here
// instead of every row taking a prop. Outside a page: Cyprus (false).
import { createContext, useContext, type ReactNode } from 'react';

const EventTimeContext = createContext(false);

export function EventTimeProvider({ efek, children }: { efek: boolean; children: ReactNode }) {
  return <EventTimeContext.Provider value={efek}>{children}</EventTimeContext.Provider>;
}

/** True inside an EFEK tournament's page: show its times in UK time. */
export function useEfekTimes(): boolean {
  return useContext(EventTimeContext);
}
