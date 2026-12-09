// N4b-5b: what a Greek phone shows and reads on the leagues, tournaments and
// events screens, for the tests in this folder. expectGreek checks the Greek
// words are there and none of this step's English is left. Team, player and
// competition names are sample data and stay as they are; "Cyprus Open" is the
// league's name in both languages.
import { words } from '../n4b5a/words';

export { words };

export const GREEK = /[Ͱ-Ͽ]/;

/** The words this step moved into the words files. */
export const ENGLISH =
  /\b(Leagues|League|Back to leagues|Try again|Could not|Couldn’t|Overview|Standings|Matches|Player stats|Power rankings|Knockout|Stats|Season progress|See more|Shown after|Highest average|Go to power|Whole season|Whole tournament|Team of the|Player of the|Featured|Titles|Title holder|Not scheduled|Matchday|By date|By round|By team|By group|Select round|Select team|View my fixtures|No matches|Promotion|Relegation|Division|Short|Full|Form|Team|Rules|Pts|Diff|Average rating|Goals|Assists|Clean sheets|Man of the match|Players|Teams|Performances|See all|See matches|See standings|Summary|Attack|Defence|All teams|Sort by|Filter by|(?<!Cyprus )Open|Pin|Pinned|Unpin|Sign-up|In season|Coming soon|Island-wide|Tournaments?|Group stage|Group [A-D]|Quarter-finals|Semi-finals|Final|Champion|Register|Edit squad|Save squad|Squad|Starter|Sub|Withdraw|Waiting|Free|per player|Events|Join|Format|Day|Type|Any (format|day|type)|Clear filters|No events|Search|Nothing found|Hide this line|Upcoming|In progress|Finished|Cancelled|Matchmaking|All|FT|AP|To be decided|Unknown team|matches played|Change (season|period)|Get Premium|Premium player stats|Kit|Make a team|No team|Period|Round|Pay)\b/;

/** Each of `present` is on screen or read, something is Greek, and none of this step's English is left. */
export function expectGreek(present: string[], allowed: (string | RegExp)[] = []) {
  const all = words();
  for (const word of present) expect({ word, found: all.some((w) => w.includes(word)) }).toEqual({ word, found: true });
  expect(all.some((w) => GREEK.test(w))).toBe(true);
  const ok = (w: string) => allowed.some((a) => (typeof a === 'string' ? a === w : a.test(w)));
  expect(all.filter((w) => !ok(w) && ENGLISH.test(w))).toEqual([]);
}
