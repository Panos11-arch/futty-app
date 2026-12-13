// The Words rules (redesign S23): labels only. A heading or a button is 1 to 3
// words; any other line is one line of at most 10 words (a way to pay, the
// cancellation line, or an error or block). Help and How it works are where
// explanations live, so they are not checked with this.
import { screen } from '@testing-library/react-native';

/** The part of a rendered node (screen.toJSON()) the walk below reads. */
type RenderedNode = {
  type: string;
  props: Record<string, unknown>;
  children: (RenderedNode | string)[] | null;
};

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

function textOf(node: RenderedNode | string): string {
  return typeof node === 'string' ? node : (node.children ?? []).map(textOf).join('');
}

function walk(node: RenderedNode | RenderedNode[] | string | null, visit: (node: RenderedNode) => void) {
  if (node === null || typeof node === 'string') return;
  if (Array.isArray(node)) {
    node.forEach((child) => walk(child, visit));
    return;
  }
  visit(node);
  (node.children ?? []).forEach((child) => walk(child, visit));
}

/** Each piece of text the screen renders, in order (nested Text joined). */
export function renderedLines(): string[] {
  const lines: string[] = [];
  walk(screen.toJSON() as RenderedNode | RenderedNode[] | null, (node) => {
    if (node.type !== 'Text') return;
    const text = textOf(node).replace(/\s+/g, ' ').trim();
    // A Text nested in a Text is part of its parent's line.
    if (text && !lines.some((line) => line.includes(text))) lines.push(text);
  });
  return lines;
}

/** Every button's accessible name on screen. */
export function buttonLabels(): string[] {
  const labels: string[] = [];
  walk(screen.toJSON() as RenderedNode | RenderedNode[] | null, (node) => {
    if (node.props.accessibilityRole === 'button' && typeof node.props.accessibilityLabel === 'string') {
      labels.push(node.props.accessibilityLabel);
    }
  });
  return labels;
}

/** No line over 10 words, and no button over 3 words. Exceptions, by their
 *  exact words: `buttons`, a shared control's screen-reader name that says
 *  more than its label shows (the phone field's "Country code, Cyprus
 *  +357"); `lines`, a line whose wording a spec fixes (spec 13's phone
 *  numbers line in Settings > Privacy). */
export function expectWordsRules(except: { buttons?: string[]; lines?: string[] } = {}) {
  const long = renderedLines().filter((line) => words(line) > 10 && !(except.lines ?? []).includes(line));
  const wordyButtons = buttonLabels().filter((label) => words(label) > 3 && !(except.buttons ?? []).includes(label));
  expect({ long, wordyButtons }).toEqual({ long: [], wordyButtons: [] });
}
