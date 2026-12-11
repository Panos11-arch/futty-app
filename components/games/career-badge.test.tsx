// Phone test, 11 December: Career path drew Real Madrid as an almost empty
// white circle. Two ways a club badge can lose its letters, each checked
// here: the letters' colour on a white club colour, and a short name with
// no Latin letters (a short name Wikidata gives only in another script).
import { render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { clubCode } from '@/components/ui/club-badge';
import { withTheme } from '@/components/ui/test-utils';
import type { Clue } from '@/lib/games';

import { CareerList } from './career-list';
import { CategoryCircle } from './category-circle';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

type ClubValue = { clubId: string; name: string; shortName?: string; colours?: string[]; from: number; to: number };
const club = (value: Partial<ClubValue> & { name: string }): Clue =>
  ({ kind: 'club', value: { clubId: 'Q8682', from: 2009, to: 2018, ...value } }) as never;

/** WCAG contrast of two #RRGGBB colours. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const ch = (i: number) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * ch(1) + 0.7152 * ch(3) + 0.0722 * ch(5);
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The letters drawn in the first badge. */
function badgeLetters() {
  const badge = screen.getByTestId('career-badge-1');
  const text = within(badge).queryAllByText(/.*/).find((t) => typeof t.props.children === 'string');
  return { text: (text?.props.children as string | undefined) ?? '', color: text ? StyleSheet.flatten(text.props.style).color : null };
}

describe.each(['light', 'dark'] as const)('%s', (appearance) => {
  it.each([
    ['white only', ['#FFFFFF']],
    ['white and white', ['#FFFFFF', '#FFFFFF']],
    ['white and gold', ['#FFFFFF', '#FEBE10']],
  ])('a white club (%s): its letters show with at least 4.5:1 contrast', async (_name, colours) => {
    await render(withTheme(<CareerList clues={[club({ name: 'Real Madrid', shortName: 'Real Madrid', colours })]} />, { appearance }));
    const { text, color } = badgeLetters();
    expect(text).toBe('RM');
    expect(contrast(String(color), '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
  });

  it('a short name with no Latin letters: the badge shows the full name\'s initials, never an empty circle', async () => {
    await render(
      withTheme(
        <CareerList clues={[club({ name: 'Real Madrid Club de Fútbol', shortName: 'Ρεάλ Μαδρίτης', colours: ['#FFFFFF'] })]} />,
        { appearance },
      ),
    );
    const { text } = badgeLetters();
    expect(text).toBe(clubCode(null, 'Real Madrid Club de Fútbol'));
    expect(text).not.toBe('');
    // The row still names the club as the game shows it.
    expect(screen.getByText('Ρεάλ Μαδρίτης')).toBeTruthy();
    expect(screen.getByTestId('career-badge-1').props.accessibilityLabel).toBe('Ρεάλ Μαδρίτης badge');
  });

  it("the Grid's club circle: the same fallback", async () => {
    await render(
      withTheme(
        <CategoryCircle
          category={{ kind: 'club', id: 'Q8682', name: 'Real Madrid Club de Fútbol', shortName: 'Ρεάλ Μαδρίτης', colours: ['#FFFFFF'] }}
          size={44}
          testID="grid-row-0"
        />,
        { appearance },
      ),
    );
    expect(within(screen.getByTestId('grid-row-0-badge')).getByText(clubCode(null, 'Real Madrid Club de Fútbol'))).toBeTruthy();
  });
});
