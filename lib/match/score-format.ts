// One score format across the app: "4 : 0" (decided by Panos, 4 December).
// A side with no score yet shows "–", as fixture cards do today. "–" that
// means "no score yet" or a range of years is not a score and stays as it is.

type Score = number | null | undefined;

const NO_SCORE = '–';

function side(score: Score): string {
  return score === null || score === undefined ? NO_SCORE : String(score);
}

/** "4 : 0"; "– : 2" when one side has no score yet. */
export function formatScore(a: Score, b: Score): string {
  return `${side(a)} : ${side(b)}`;
}

/** "Bibs 5 : 3 Non-bibs". */
export function scoreLine(homeName: string, a: Score, b: Score, awayName: string): string {
  return `${homeName} ${formatScore(a, b)} ${awayName}`;
}

/** What VoiceOver reads for a score, in Community's wording: "Bibs 5, Non-bibs 3". */
export function scoreSpeech(homeName: string, a: number, b: number, awayName: string): string {
  return `${homeName} ${a}, ${awayName} ${b}`;
}
