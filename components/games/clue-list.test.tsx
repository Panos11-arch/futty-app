// Phone test, 11 December: Guess the player's nationality clue is the real
// round flag, the same Flag as the guess search list, with the country's
// name. The Flag colours clue is gone (Panos, 11 December): five clues; a
// puzzle played before keeps it, shown as its label alone. In light and
// dark, at 100% and 200%, English and Greek.
import { render, screen } from '@testing-library/react-native';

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
const messiBorn: Clue = { kind: 'born', value: 1987 };
const five: Clue[] = [
  { kind: 'position', value: 'FWD' },
  { kind: 'active', value: { from: 2003, to: null } },
  messiBorn,
  messiNation,
  { kind: 'initial', value: 'M' },
];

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
    const show = (clues: Clue[], total = 0) => {
      mockFontScale = phone;
      const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
      return render(
        <TestThemeProvider settings={{ textScale: slider, appearance }} system={{ fontScale: phone }}>
          <ClueList clues={clues} total={total} />
        </TestThemeProvider>,
      );
    };

    it('five clues: five rows, none still to come, nationality fourth', async () => {
      await show(five, 5);
      for (const n of [1, 2, 3, 4, 5]) expect(screen.getByTestId(`guess-clue-${n}`)).toBeTruthy();
      expect(screen.queryByTestId('guess-clue-6')).toBeNull();
      expect(screen.queryAllByTestId(/^guess-clue-left-/, hidden)).toHaveLength(0);
      expect(screen.getByTestId('guess-clue-4').props.accessibilityLabel).toBe('Nationality: Argentina');
      expect(screen.getByTestId('guess-clue-5').props.accessibilityLabel).toBe('First letter: M');
    });

    it('one clue of five: four numbered rows still to come, 2 to 5', async () => {
      await show(five.slice(0, 1), 5);
      expect(screen.getAllByTestId(/^guess-clue-left-/, hidden).map((r) => r.props.testID)).toEqual([
        'guess-clue-left-2',
        'guess-clue-left-3',
        'guess-clue-left-4',
        'guess-clue-left-5',
      ]);
    });

    it('a puzzle played before keeps its Flag colours clue: its label alone, no disc and no colour names', async () => {
      await show([messiColours]);
      expect(flags).toEqual([]);
      expect(screen.queryByTestId('guess-clue-colours-1', hidden)).toBeNull();
      expect(screen.queryAllByTestId('colours-band', hidden)).toHaveLength(0);
      expect(screen.queryByTestId('guess-clue-value-1')).toBeNull();
      expect(screen.getByTestId('guess-clue-1').props.accessibilityLabel).toBe('Flag colours');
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
      await show([messiBorn, messiNation]);
      for (const n of [1, 2]) {
        expect(screen.getByTestId(`guess-clue-value-${n}`).props.numberOfLines).toBeUndefined();
        expect(flatStyle(screen.getByTestId(`guess-clue-text-${n}`)).flexDirection).toBe(large ? undefined : 'row');
      }
    });

    it('Greek: «Χρώματα σημαίας» alone on an old puzzle; Argentina in Greek', async () => {
      await i18n.changeLanguage('el');
      await show([messiColours, messiNation]);
      expect(screen.getByTestId('guess-clue-1').props.accessibilityLabel).toBe('Χρώματα σημαίας');
      expect(flags).toEqual([{ code: 'AR', size: CIRCLE }]);
      expect(screen.getByTestId('guess-clue-value-2')).toHaveTextContent('Αργεντινή');
    });
  });
});
