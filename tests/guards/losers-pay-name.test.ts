// Players never see the name "Gipedo Pano" (Panos, 16 December): it is
// "Losers pay" in English and «Πληρώνουν οι χαμένοι» in Greek. This fails if
// a word, a line of the Terms of Use (app or website) or a push text built
// from the words says the old name in either language. Internal names
// (keys, mode values, file names) are not player-facing and stay.
import fs from 'node:fs';
import path from 'node:path';

import el from '@/lib/i18n/el.json';
import en from '@/lib/i18n/en.json';
import { CHANGED_RULES, SPEC_RULES } from '@/lib/rules.fixtures';
import { termsSections } from '@/lib/terms';
import { termsSectionsEl } from '@/lib/terms-el';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const OLD_NAME = /Gipedo Pano|Γήπεδο πάνω/i;
const root = path.join(__dirname, '..', '..');

type Tree = { [key: string]: string | Tree };

function values(tree: Tree, prefix = ''): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]) => {
    const full = prefix ? `${prefix}.${key}` : key;
    return typeof value === 'string' ? [[full, value] as [string, string]] : values(value, full);
  });
}

const withOldName = (lines: [string, string][]) =>
  lines.filter(([, text]) => OLD_NAME.test(text)).map(([where]) => where);

const termsLines = (sections: ReturnType<typeof termsSections>) =>
  sections.flatMap((s) => [s.heading, ...(s.paragraphs ?? []), ...(s.bullets ?? [])]);

describe('the old "Gipedo Pano" name', () => {
  it('is in no English or Greek word', () => {
    expect(withOldName(values(en as Tree))).toEqual([]);
    expect(withOldName(values(el as Tree))).toEqual([]);
  });

  it('is in no line of the Terms of Use, in either language', () => {
    for (const rules of [SPEC_RULES, CHANGED_RULES]) {
      expect(termsLines(termsSections(rules)).filter((l) => OLD_NAME.test(l))).toEqual([]);
      expect(termsLines(termsSectionsEl(rules)).filter((l) => OLD_NAME.test(l))).toEqual([]);
    }
  });

  it('is on neither of the website’s terms pages', () => {
    for (const page of ['site/terms/index.html', 'site/el/terms/index.html']) {
      const html = fs.readFileSync(path.join(root, page), 'utf8');
      expect({ page, oldName: OLD_NAME.test(html) }).toEqual({ page, oldName: false });
    }
  });

  it('is in no push text built from the words', () => {
    const file = path.join(root, 'supabase/functions/_shared/notification-words.ts');
    expect(OLD_NAME.test(fs.readFileSync(file, 'utf8'))).toBe(false);
  });

  it('calls the game "Losers pay" / «Πληρώνουν οι χαμένοι»', () => {
    expect(termsSections(SPEC_RULES).map((s) => s.heading)).toContain('Losers pay');
    expect(termsSectionsEl(SPEC_RULES).map((s) => s.heading)).toContain('Πληρώνουν οι χαμένοι');
    expect(withOldName([['probe', 'Your Gipedo Pano game']])).toEqual(['probe']);
    expect(withOldName([['probe', 'Γήπεδο πάνω: αποχώρηση']])).toEqual(['probe']);
  });
});
