import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { ListRow } from '@/components/ui/list-row';

jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

let mockFontScale = 1;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 390, height: 844, scale: 3, fontScale: mockFontScale }),
}));

describe('ListRow', () => {
  it('renders title and subtitle as plain content', async () => {
    await render(<ListRow title="Payment methods" subtitle="Visa ending 4242" />);
    expect(screen.getByText('Payment methods')).toBeTruthy();
    expect(screen.getByText('Visa ending 4242')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('is a button with a chevron when pressable', async () => {
    const onPress = jest.fn();
    await render(<ListRow title="Settings" leading={{ icon: 'gearshape.fill' }} chevron onPress={onPress} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Settings' }));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('list-row-chevron')).toBeTruthy();
    expect(screen.getByTestId('list-row-leading-icon')).toBeTruthy();
  });

  it('shows an avatar and a trailing accessory', async () => {
    await render(
      <ListRow title="Andreas Georgiou" leading={{ avatar: { name: 'Andreas Georgiou' } }} trailing={<Text>Paid</Text>} />,
    );
    expect(screen.getByText('AG')).toBeTruthy();
    expect(screen.getByText('Paid')).toBeTruthy();
  });
});

// Bug hunt 15 December, bugs 19 and 23: «106,30 € Πληρώθηκε» kept its full
// width and squeezed the text into a thin column that broke inside words.
// The text and the trailing part share a row that wraps: the text claims
// at least 55% of it, so the trailing part moves under the text when the
// two don't fit side by side.
describe('ListRow at large text', () => {
  const { flatStyle } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
  const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
  const row = (slider: number, phone: number) => (
    <TestThemeProvider settings={{ textScale: slider }} system={{ fontScale: phone }}>
      <ListRow variant="pill" title="Personal Premium" subtitle="€4.99 a month" trailing={<Text>Off</Text>} />
    </TestThemeProvider>
  );

  // Review on #546: with the app's «Μέγεθος κειμένου» at 200% and the phone
  // at 100%, «Ανενεργό» stayed beside «Προ / σωπ / ικό / Pre / miu / m».
  it('the app setting at 200%, the phone at 100%: the trailing part goes under the text', async () => {
    mockFontScale = 1;
    await render(row(2, 1));
    expect(flatStyle(screen.getByTestId('list-row-body'))).toMatchObject({ flexDirection: 'column', alignItems: 'flex-start' });
    expect(flatStyle(screen.getByTestId('list-row-text'))).toMatchObject({ flexBasis: 'auto', alignSelf: 'stretch' });
  });

  it('the phone at 200%, the app at 100%: the same', async () => {
    mockFontScale = 2;
    await render(row(1, 2));
    expect(flatStyle(screen.getByTestId('list-row-body')).flexDirection).toBe('column');
  });

  it('both at 100%: side by side, wrapping only if they don’t fit', async () => {
    mockFontScale = 1;
    await render(row(1, 1));
    expect(flatStyle(screen.getByTestId('list-row-body'))).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
  });

  it('the text and the trailing part wrap, the text keeping at least 55%', async () => {
    await render(<ListRow variant="pill" title="You" subtitle="Made the booking · Paid in the app" trailing={<Text>€106.30</Text>} />);
    const body = screen.getByTestId('list-row-body');
    expect(flatStyle(body)).toMatchObject({ flex: 1, flexDirection: 'row', flexWrap: 'wrap' });
    expect(flatStyle(screen.getByTestId('list-row-text'))).toMatchObject({ flexGrow: 1, flexShrink: 1, flexBasis: '55%' });
    expect(flatStyle(screen.getByTestId('list-row-trailing'))).toMatchObject({ flexShrink: 0, maxWidth: '100%' });
  });

  it('no trailing part: no empty piece', async () => {
    await render(<ListRow title="Settings" />);
    expect(screen.queryByTestId('list-row-trailing')).toBeNull();
  });
});

describe('ListRow avatar look (S18)', () => {
  it('passes an illustration through to the avatar', async () => {
    await render(<ListRow title="Andreas Georgiou" leading={{ avatar: { name: 'Andreas Georgiou', kit: { illustration: 'avatar-09' } } }} />);
    expect(screen.getByTestId('avatar-illustration')).toBeTruthy();
    expect(screen.queryByText('AG')).toBeNull();
  });
});

// R0 (Futty Redesign 2): a pill row with a leading 44 circle and a trailing
// chevron circle or small pill.
describe('ListRow pill', () => {
  const { flatStyle, withTheme } = jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils');
  const { darkPalette, lightPalette, radius } = jest.requireActual<typeof import('@/constants/futty-theme')>(
    '@/constants/futty-theme',
  );

  it('is a surface pill', async () => {
    await render(<ListRow variant="pill" title="Played venues" testID="profile-played-venues" onPress={() => {}} />);
    expect(flatStyle(screen.getByTestId('profile-played-venues'))).toMatchObject({
      borderRadius: radius.pill,
      backgroundColor: lightPalette.surface,
    });
  });

  // Bug hunt 15 December, bug 23: at 200% the Premium row grew tall and
  // radius.pill turned it into an oval. Taller than one line (a 44 circle
  // and its padding, 60), it keeps that pill's corners: a card.
  it.each([
    ['pressable', () => {}],
    ['not pressable', undefined],
  ])('a pill row grown taller than one line is a card, not an oval (%s)', async (_, onPress) => {
    await render(<ListRow variant="pill" title="Personal Premium" testID="row" onPress={onPress} />);
    const row = screen.getByTestId('row');
    await fireEvent(row, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 60 } } });
    expect(flatStyle(screen.getByTestId('row')).borderRadius).toBe(radius.pill);
    await fireEvent(row, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 280 } } });
    expect(flatStyle(screen.getByTestId('row')).borderRadius).toBe(30);
  });

  it('puts an icon inside a 44 fill circle', async () => {
    await render(<ListRow variant="pill" title="Played venues" leading={{ icon: 'mappin.and.ellipse' }} />);
    expect(flatStyle(screen.getByTestId('list-row-leading-icon'))).toMatchObject({
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: lightPalette.fill,
    });
  });

  it('takes any circle in front (a team badge)', async () => {
    await render(<ListRow variant="pill" title="Latsia FC" leading={{ circle: <Text>LF</Text> }} />);
    expect(screen.getByText('LF')).toBeTruthy();
  });

  it('draws the chevron in a fill circle', async () => {
    await render(<ListRow variant="pill" title="Latsia FC" chevron onPress={() => {}} />);
    expect(flatStyle(screen.getByTestId('list-row-chevron'))).toMatchObject({ backgroundColor: lightPalette.fill, borderRadius: 999 });
    expect(screen.getByTestId('icon-chevron.right')).toBeTruthy();
  });

  it('follows dark mode', async () => {
    await render(withTheme(<ListRow variant="pill" title="Messages" testID="row" />, { appearance: 'dark' }));
    expect(flatStyle(screen.getByTestId('row')).backgroundColor).toBe(darkPalette.surface);
  });

  it('plain rows keep their look', async () => {
    await render(<ListRow title="Settings" testID="row" chevron onPress={() => {}} />);
    expect(flatStyle(screen.getByTestId('row')).borderRadius).toBeUndefined();
    expect(flatStyle(screen.getByTestId('list-row-chevron')).backgroundColor).toBeUndefined();
  });

  it('opens what it names', async () => {
    const onPress = jest.fn();
    await render(<ListRow variant="pill" title="Stavros Charalambous" onPress={onPress} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Stavros Charalambous' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
