// P4b: the La Rouleta page's one read (la_rouleta_games_view): loading,
// error (with reload) or ready, as the tournament hooks do.
import { fetchLaRouletaGames, type LaRouletaGames } from '@/lib/match/la-rouleta-games';
import { useLoad } from '@/lib/match/use-match-result';

export function useLaRouletaGames(bookingId: string | null | undefined) {
  const { state, reload } = useLoad<{ rouleta: LaRouletaGames | null }>(
    bookingId
      ? async () => {
          const { games, error } = await fetchLaRouletaGames(bookingId);
          return error ? { error } : { value: { rouleta: games } };
        }
      : null,
    `${bookingId}`,
  );
  return { ...state, reload };
}

