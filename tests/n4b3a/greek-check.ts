// N4b-3a: "no English left" for a rendered Community or post screen. Every
// community.* word whose Greek differs from its English becomes a whole-text
// pattern ({name} matches anything); the screen's text, VoiceOver labels and
// hints and placeholders must match none of them.
import { screen } from '@testing-library/react-native';

import el from '@/lib/i18n/el.json';
import en from '@/lib/i18n/en.json';

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ''): Record<string, string> {
  return Object.entries(tree).reduce<Record<string, string>>((all, [key, value]) => {
    const full = prefix ? `${prefix}.${key}` : key;
    return typeof value === 'string' ? { ...all, [full]: value } : { ...all, ...flatten(value, full) };
  }, {});
}

const EN = flatten((en as unknown as { community: Tree }).community);
const EL = flatten((el as unknown as { community: Tree }).community);

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every community English word that a Greek screen must not show. */
export const ENGLISH = Object.keys(EN)
  .filter((key) => EN[key] !== EL[key])
  .map((key) => ({ key, pattern: new RegExp(`^${escape(EN[key]).replace(/\\\{\w+\\\}/g, '.+')}$`) }));

type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[] | null };

/** Every text, VoiceOver label, hint and placeholder on screen now. */
export function shownWords(): string[] {
  const found: string[] = [];
  const walk = (n: Node | Node[] | string | null) => {
    if (!n || typeof n === 'string') return;
    if (Array.isArray(n)) return n.forEach(walk);
    const strings = (n.children ?? []).filter((c): c is string => typeof c === 'string');
    if (strings.length > 0) found.push(strings.join(''));
    for (const prop of ['accessibilityLabel', 'accessibilityHint', 'placeholder']) {
      const value = n.props[prop];
      if (typeof value === 'string') found.push(value);
    }
    (n.children ?? []).forEach(walk);
  };
  walk(screen.toJSON() as Node | Node[] | null);
  return found;
}

/** The community words still showing in English (empty on a Greek screen). */
export function englishLeft(): string[] {
  return shownWords().filter((text) => ENGLISH.some(({ pattern }) => pattern.test(text)));
}
