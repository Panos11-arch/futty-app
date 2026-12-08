// N4b-2: what's left in English on screen. Every rendered text and every
// VoiceOver label, minus what the caller says comes from somewhere else (the
// server's notification titles and bodies, which turn Greek in N4c; names;
// other areas' words): any Latin word left over is English that N4b-2 missed.
import { screen } from '@testing-library/react-native';

type Node = { props: Record<string, unknown>; children: (Node | string)[] | null };

/** Every string on screen: text and accessibility labels. */
export function shownStrings(): string[] {
  const found: string[] = [];
  const walk = (n: Node | Node[] | string | null) => {
    if (n === null) return;
    if (typeof n === 'string') return void found.push(n);
    if (Array.isArray(n)) return n.forEach(walk);
    for (const prop of ['accessibilityLabel', 'accessibilityHint']) {
      const value = n.props[prop];
      if (typeof value === 'string') found.push(value);
    }
    (n.children ?? []).forEach(walk);
  };
  walk(screen.toJSON() as unknown as Node | Node[] | null);
  return found;
}

/** The Latin words left once `allowed` (exact pieces of text) are taken out. */
export function englishLeft(allowed: string[] = []): string[] {
  const pieces = [...allowed].sort((a, b) => b.length - a.length);
  return shownStrings()
    .map((text) => pieces.reduce((rest, piece) => rest.split(piece).join(' '), text))
    .flatMap((text) => text.match(/[A-Za-z]{2,}/g) ?? []);
}
