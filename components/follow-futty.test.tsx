import { fireEvent, render, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';

import { FollowFutty } from '@/components/follow-futty';
import { flatStyle } from '@/components/ui/test-utils';
import { radius } from '@/constants/futty-theme';
import { FOLLOW_LINKS } from '@/lib/follow-futty';

import { CASES, expectNotCut, show } from '../tests/r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../tests/r4c/scale').windowDimensionsMock(),
);
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

let openURL: jest.SpyInstance;
beforeEach(() => {
  openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
});
afterEach(() => openURL.mockRestore());

describe('Follow Futty (spec 05 section 17)', () => {
  it("has the spec's two links", () => {
    expect(FOLLOW_LINKS).toEqual([
      { site: 'Instagram', handle: '@app.futty', url: 'https://www.instagram.com/app.futty' },
      { site: 'Facebook', handle: null, url: 'https://www.facebook.com/people/Futty-App/61596716099743/' },
    ]);
  });

  it('shows the heading and a pill per site, with their names', async () => {
    await render(<FollowFutty />);
    expect(screen.getByRole('header', { name: 'Follow Futty' })).toBeTruthy();
    expect(screen.getByText('Instagram')).toBeTruthy();
    expect(screen.getByText('Facebook')).toBeTruthy();
    expect(flatStyle(screen.getByTestId('follow-futty-instagram')).borderRadius).toBe(radius.pill);
  });

  it('Instagram opens @app.futty', async () => {
    await render(<FollowFutty />);
    await fireEvent.press(screen.getByRole('button', { name: 'Follow Futty on Instagram, @app.futty' }));
    expect(openURL).toHaveBeenCalledWith('https://www.instagram.com/app.futty');
  });

  it("Facebook opens Futty's page", async () => {
    await render(<FollowFutty />);
    await fireEvent.press(screen.getByRole('button', { name: 'Follow Futty on Facebook' }));
    expect(openURL).toHaveBeenCalledWith('https://www.facebook.com/people/Futty-App/61596716099743/');
  });

  it('a link that cannot open does nothing more', async () => {
    openURL.mockRejectedValue(new Error('no app'));
    await render(<FollowFutty />);
    await fireEvent.press(screen.getByTestId('follow-futty-facebook'));
    expect(openURL).toHaveBeenCalled();
  });

  it.each(CASES)('%s, %s: the names are never cut', async (scheme, _label, slider, phone) => {
    await show(<FollowFutty />, scheme, slider, phone);
    expectNotCut('Instagram');
    expectNotCut('Facebook');
    expect(screen.getByRole('button', { name: 'Follow Futty on Instagram, @app.futty' })).toBeTruthy();
  });
});

describe('Follow Futty is not on Home or the game screens (spec 05 section 17)', () => {
  const fs = jest.requireActual<typeof import('fs')>('fs');
  const path = jest.requireActual<typeof import('path')>('path');
  const root = path.join(__dirname, '..');
  const files = (dir: string): string[] =>
    fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
      const rel = path.join(dir, e.name);
      if (e.isDirectory()) return files(rel);
      return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [rel] : [];
    });

  it.each([
    path.join('app', '(tabs)', 'index.tsx'),
    ...files(path.join('components', 'home')),
    ...files(path.join('app', 'match')),
    ...files(path.join('components', 'match')),
  ])('%s', (file) => {
    expect(fs.readFileSync(path.join(root, file), 'utf8')).not.toMatch(/follow-futty|FOLLOW_LINKS/);
  });
});
