// N4b-5a: what a Greek phone shows and reads on the match screens, for the
// tests in this folder. words() collects every string on screen and every
// label VoiceOver reads; expectGreek checks the Greek words are there and
// none of this step's English is left.
import { screen } from '@testing-library/react-native';

export const GREEK = /[Ͱ-Ͽ]/;

/** The words this step moved into the words files (names and sample data aside). */
export const ENGLISH =
  /\b(Try again|Could not|Match not found|You played|Voting is open|Log the score|Edit stats|Game type|Balance teams|Scorers|Man of the [Mm]atch|Player ratings|Lineups?|Competitive|Friendly|Counts towards|Doesn't change|Share|Result card|Hat-trick|Picked|Pick a player|Vote|votes?|No votes|Shared between|You voted|One vote|Players who played|Formation|Save lineup|Cancel|Tap a player|Now tap|lock at kickoff|No scorers|Assists|Goals|No ratings|rating|Scores differ|Check the score|Accept|Reject|left\. No answer|Thanks for rating|Review on Google|Comment \(optional\)|Send|Not now|How was the game|Stars?|Cancelled|Waiting for the result|Disputed|No result entered|didn't show|pulled out|kicks off|forfeit|Forfeit|Full time|TBC|Pin|Unpin|Open|Score logged|Your score|Their captain|tries? left|Change score|Penalties|Review|Final score|WIN|Logged by|locked|Didn't play|Own goal|of up to|optional|Back|Confirm|Continue|Message|Book on Futty|goals?|Resolve outcome|Date tbc|pitch tbc|Proposed|waiting for captains|Not yet scheduled|Unknown team|Kick-off|versus|No score agreed|Go to matchmaking|No upcoming|enter or check|Booked venue|Nothing left|Match found|View booking|Pitch booked|Your goals|Their goals|Log result|Log score|Cancel booking|No messages|After the game|Nothing to add|Nothing to rate|Game not found|You won|You drew|You lost)\b/;

type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[] | null };

/** Every string on screen and every label VoiceOver reads. */
export function words(): string[] {
  const out: string[] = [];
  const walk = (n: Node | Node[] | string | null) => {
    if (!n) return;
    if (typeof n === 'string') return void out.push(n);
    if (Array.isArray(n)) return n.forEach(walk);
    for (const prop of ['accessibilityLabel', 'accessibilityHint', 'placeholder', 'label', 'title', 'message']) {
      if (typeof n.props[prop] === 'string') out.push(n.props[prop] as string);
    }
    (n.children ?? []).forEach(walk);
  };
  walk(screen.toJSON() as Node | Node[] | null);
  return out;
}

/** Each of `present` is on screen or read, something is Greek, and none of this step's English is left. */
export function expectGreek(present: string[], allowed: string[] = []) {
  const all = words();
  for (const word of present) expect({ word, found: all.some((w) => w.includes(word)) }).toEqual({ word, found: true });
  expect(all.some((w) => GREEK.test(w))).toBe(true);
  expect(all.filter((w) => !allowed.includes(w) && ENGLISH.test(w))).toEqual([]);
}
