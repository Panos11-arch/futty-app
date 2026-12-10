import { t } from '@/lib/i18n';

/** The standings reads' Rules codes and their words (N4c-3, Decision 6). */
const RULES_KEYS: Record<string, string> = {
  league_tiebreaks: 'leagues.standings.rulesText.league_tiebreaks',
  tournament_tiebreaks: 'leagues.standings.rulesText.tournament_tiebreaks',
};

/**
 * The Rules line under the standings, in the app's language: the words for
 * the server's `rulesCode`. Without a code (a database not yet migrated) or
 * with one the app doesn't know, the server's own `rules` text, as before
 * (my call: a general error line would hide the tiebreak order).
 */
export function standingsRulesText(standings: { rules: string; rulesCode?: string | null }): string {
  const key = standings.rulesCode ? RULES_KEYS[standings.rulesCode] : undefined;
  return key ? t(key) : standings.rules;
}
