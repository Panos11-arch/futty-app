// Retest 14 December (Part 2): at 200% the native header title stayed small
// on Android, and on iPhone it was cut or ran into the back button. Every
// branded header (app/_layout.tsx) now draws its title with HeaderTitle: on
// the type scale, one line, shrinking to fit and then "…", never wider than
// the room the back button leaves on each side.
import { screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { HEADER_SIDE_ROOM, HEADER_TITLE_MIN_SCALE, HeaderTitle } from '@/components/navigation/header-title';
import { controlSize, space } from '@/constants/futty-theme';
import { i18n } from '@/lib/i18n';
import { CASES, show } from '@/tests/r4c/scale';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../../tests/r4c/scale').windowDimensionsMock(),
);

// The mocked window is 375 wide.
const WIDTH = 375;

afterEach(async () => {
  await i18n.changeLanguage('en');
});

const TITLES = [
  ['English', 'en', 'Venue dashboard'],
  ['Greek', 'el', 'Διαχείριση γηπέδου'],
  ['a long Greek title', 'el', 'Οι πληρωμές και οι συναλλαγές του λογαριασμού σου'],
] as const;

describe.each(TITLES)('%s', (_label, language, title) => {
  it.each(CASES)('%s, %s: one line, shrinks then "…", clear of the back button', async (scheme, _scale, slider, phone) => {
    await i18n.changeLanguage(language);
    await show(<HeaderTitle>{title}</HeaderTitle>, scheme, slider, phone);
    const node = screen.getByText(title);
    expect(node.props.numberOfLines).toBe(1);
    expect(node.props.ellipsizeMode).toBe('tail');
    expect(node.props.adjustsFontSizeToFit).toBe(true);
    expect(node.props.minimumFontScale).toBe(HEADER_TITLE_MIN_SCALE);
    expect(node.props.accessibilityRole).toBe('header');
    const style = StyleSheet.flatten(node.props.style);
    // The same room on both sides (iOS centres the title).
    expect(style.maxWidth).toBe(WIDTH - 2 * HEADER_SIDE_ROOM);
    // On the type scale, so it grows with the text size: 17 at 100%, the
    // slider's part in the size and the phone's part through the cap,
    // together never above 200% (lib/theme/build-theme.ts).
    const inApp = Math.min(slider, 2 / phone);
    expect(style.fontSize).toBe(17 * inApp);
    expect(node.props.maxFontSizeMultiplier).toBe(2 / inApp);
    // Inter, which has Greek letters.
    expect(style.fontFamily).toMatch(/Inter/);
  });
});

it('the room on each side holds the back button with a gap', () => {
  expect(HEADER_SIDE_ROOM).toBe(controlSize.circle.md + space.xl);
  // Shrinks no smaller than 60% of its size before the "…".
  expect(HEADER_TITLE_MIN_SCALE).toBe(0.6);
});
