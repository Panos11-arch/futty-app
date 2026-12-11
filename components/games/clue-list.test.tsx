// Phone test, 11 December: Guess the player's flag clues. Clue 4 (Flag
// colours) is a colours disc named in words, never the flag (that would give
// away clue 5); clue 5 (Nationality) is the real round flag, the same Flag
// as the guess search list, with the country's name. In light and dark, at
// 100% and 200%, English and Greek.
import { render, screen } from '@testing-library/react-native';
import { processColor } from 'react-native';

import { flatStyle } from '@/components/ui/test-utils';
import { radius } from '@/constants/futty-theme';
import { i18n } from '@/lib/i18n';
import type { Clue } from '@/lib/games';

import { ClueList } from './clue-list';

let mockFontScale = 1;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 375, height: 812, scale: 3, fontScale: mockFontScale }),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

// Every Flag drawn, with the props it was given.
const flags: { code: string | null | undefined; size: number }[] = [];
jest.mock('@/components/ui/flag', () => {
  const actual = jest.requireActual<typeof import('@/components/ui/flag')>('@/components/ui/flag');
  return {
    ...actual,
    Flag: (props: Parameters<typeof actual.Flag>[0]) => {
      flags.push({ code: props.code, size: props.size });
      return actual.Flag(props);
    },
  };
});

const CIRCLE = 44;
const hidden = { includeHiddenElements: true };
const messiColours = { kind: 'shirt' as const, value: ['#77B5FE', '#FFFFFF', '#FFFF00'] } satisfies Clue;
const messiNation: Clue = { kind: 'nationality', value: 'Argentina', code: 'AR' };

beforeEach(() => {
  flags.length = 0;
});
afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe.each(['light', 'dark'] as const)('%s', (appearance) => {
  describe.each([
    ['100%', 1, 1],
    ['200% from the slider', 2, 1],
    ['200% from the phone', 1, 2],
  ] as const)('%s', (_name, slider, phone) => {
    const large = slider * phone > 1;
    const show = (clues: Clue[]) => {
      mockFontScale = phone;
      const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
      return render(
        <TestThemeProvider settings={{ textScale: slider, appearance }} system={{ fontScale: phone }}>
          <ClueList clues={clues} />
        </TestThemeProvider>,
      );
    };

    it('clue 4: a colours disc, never Flag; its colours named in words, also for screen readers', async () => {
      await show([messiColours]);
      expect(flags).toEqual([]);
      expect(screen.queryByTestId('guess-clue-flag-1')).toBeNull();
      const disc = screen.getByTestId('guess-clue-colours-1', hidden);
      expect(disc.props.width ?? flatStyle(disc).width).toBe(CIRCLE);
      expect(screen.getAllByTestId('colours-band', hidden).map((b) => [b.props.fill.payload, b.props.width])).toEqual(
        messiColours.value.map((hex) => [(processColor(hex) as number) >>> 0, 100 / 3]),
      );
      expect(screen.getByTestId('guess-clue-value-1')).toHaveTextContent('light blue, white and yellow');
      expect(screen.getByTestId('guess-clue-1').props.accessibilityLabel).toBe('Flag colours: light blue, white and yellow');
    });

    it('clue 5: the real round flag with Argentina\'s code, the size of the other rows\' circles, and the name', async () => {
      await show([messiNation]);
      expect(flags).toContainEqual({ code: 'AR', size: CIRCLE });
      expect(flatStyle(screen.getByTestId('guess-clue-flag-1'))).toMatchObject({ width: CIRCLE, height: CIRCLE, borderRadius: radius.pill });
      expect(screen.getByTestId('guess-clue-value-1')).toHaveTextContent('Argentina');
      expect(screen.getByTestId('guess-clue-1').props.accessibilityLabel).toBe('Nationality: Argentina');
    });

    it('clue 5 without a code: today\'s icon and the server\'s name', async () => {
      await show([{ kind: 'nationality', value: 'Atlantis' }]);
      expect(flags).toEqual([]);
      expect(screen.getByTestId('icon-flag.fill')).toBeTruthy();
      expect(screen.getByTestId('guess-clue-value-1')).toHaveTextContent('Atlantis');
    });

    it('the value is never cut; from 120% it goes under its label', async () => {
      await show([messiColours, messiNation]);
      for (const n of [1, 2]) {
        expect(screen.getByTestId(`guess-clue-value-${n}`).props.numberOfLines).toBeUndefined();
        expect(flatStyle(screen.getByTestId(`guess-clue-text-${n}`)).flexDirection).toBe(large ? undefined : 'row');
      }
    });

    it('Greek: «Χρώματα σημαίας» with «λευκό»; Argentina in Greek', async () => {
      await i18n.changeLanguage('el');
      await show([messiColours, messiNation]);
      expect(screen.getByTestId('guess-clue-value-1')).toHaveTextContent('γαλάζιο, λευκό και κίτρινο');
      expect(screen.getByTestId('guess-clue-1').props.accessibilityLabel).toBe('Χρώματα σημαίας: γαλάζιο, λευκό και κίτρινο');
      expect(flags).toEqual([{ code: 'AR', size: CIRCLE }]);
      expect(screen.getByTestId('guess-clue-value-2')).toHaveTextContent('Αργεντινή');
    });
  });
});
