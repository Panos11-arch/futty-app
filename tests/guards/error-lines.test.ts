// S24: an error line says what happened in Futty's words, one line, with
// Try again where it can be retried (UX rules: "errors and blocks: what
// happened plus what to do"). It never pastes the server's or the network's
// own message ("Could not load: JWT expired", "...: Failed to fetch"), which
// is technical, can be long, and isn't ours to show.
import { ALL_SOURCES } from './sources';

/** A message prop built from a template that interpolates an error or its message. */
function rawErrorLines(text: string): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(/message=\{`([^`]*)`\}/g)) {
    if (/\$\{\s*[\w.]*(?:\.message|\berror|\berr)\s*\}/.test(m[1])) found.push(m[0]);
  }
  return found;
}

describe('the raw error check', () => {
  it('catches a server message pasted into a line', () => {
    expect(rawErrorLines('<EmptyState message={`Could not load: ${state.message}`} />')).toHaveLength(1);
    expect(rawErrorLines('<Banner message={`Could not load roster: ${error}`} />')).toHaveLength(1);
    expect(rawErrorLines('<Banner message={`You owe ${euros}. Pay it first.`} />')).toEqual([]);
    expect(rawErrorLines('<Banner message="Could not load your teams." />')).toEqual([]);
  });
});

describe.each(ALL_SOURCES)('%s', (file, text) => {
  it("never shows the server's own error message", () => {
    expect(rawErrorLines(text)).toEqual([]);
  });
});
