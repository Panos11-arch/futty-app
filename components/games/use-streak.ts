// Futty Redesign 2: the streak in each game's hero, from games_today (the
// hub's own read). Read once when the screen opens and once more each time
// a play finishes, never per guess. Null until known, or when it can't be read.
import { useCallback, useEffect, useRef, useState } from 'react';

import { fetchGamesToday, type GamePlay } from '@/lib/games';

export function useStreak(status: GamePlay['status'] | null): number | null {
  const [streak, setStreak] = useState<number | null>(null);
  const request = useRef(0);
  const seen = useRef<GamePlay['status'] | null>(null);

  const read = useCallback(async () => {
    const id = ++request.current;
    const result = await fetchGamesToday();
    if (id !== request.current) return;
    if (result.error === null && typeof result.data?.streak === 'number') setStreak(result.data.streak);
  }, []);

  useEffect(() => {
    read();
    return () => {
      request.current += 1;
    };
  }, [read]);

  useEffect(() => {
    const finished = seen.current === 'playing' && (status === 'won' || status === 'lost');
    if (status !== null) seen.current = status;
    if (finished) read();
  }, [status, read]);

  return streak;
}
