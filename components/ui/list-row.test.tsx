import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { ListRow } from '@/components/ui/list-row';

jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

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
