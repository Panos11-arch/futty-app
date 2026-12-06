// R5c part 2: the sign-in fields (components/auth-form.tsx AuthField) are
// pills now, so the three other screens that use them change too: Edit
// profile, a booking's result form and a fixture's score form. Each is
// checked in light and dark at 100% and 200% (slider and phone) and under
// the Accessibility settings. The Description box stays a card (it is
// multi-line). A booking's score boxes widen with the text size, as the
// fixture form's already do, so the numbers are never cut.
import { screen } from '@testing-library/react-native';

import EditProfileScreen from '@/app/edit-profile';
import { BookingResultForm } from '@/components/booking-result-form';
import { FixtureScoreForm } from '@/components/fixture-score-form';
import { flatStyle } from '@/components/ui/test-utils';
import { radius, space } from '@/constants/futty-theme';
import type { Fixture } from '@/lib/fixtures';
import type { MyBooking } from '@/lib/use-my-bookings';

import { A11Y_CASES, expectFollows, showWith } from './a11y';
import { CASES, expectNotCut, show } from '../r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) };
});
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/phone-field', () => ({ PhoneField: () => null }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: jest.fn() },
  useFocusEffect: () => undefined,
  useNavigation: () => ({ addListener: jest.fn(() => jest.fn()), dispatch: jest.fn() }),
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ isUsernameAvailable: jest.fn(() => Promise.resolve(true)) }) }));
// One object for every render, as useProfile gives (a new one each render loops Edit profile's effect).
const mockProfile = {
  status: 'ready',
  profile: {
    id: 'me',
    username: 'dimi',
    full_name: 'Dimi Card',
    phone: null,
    gender: null,
    bio: null,
    city: null,
    position: 'Midfielder',
    preferred_foot: 'Right',
    favourite_player: 'Iniesta',
    preferred_days: [],
    preferred_times: [],
    show_phone_publicly: false,
  },
};
jest.mock('@/lib/use-profile', () => ({
  ...jest.requireActual('@/lib/use-profile'),
  useProfile: () => mockProfile,
  updateProfile: jest.fn(),
}));

const BOOKING: MyBooking = {
  id: 'b1',
  venue_id: 'v1',
  booking_day: '2026-12-04',
  start_time: '20:00:00',
  end_time: '21:00:00',
  pitches: 1,
  capacity: 10,
  format: '5-a-side',
};
const FIXTURE = { id: 'f1', home_team: { name: 'Tigers' }, away_team: { name: 'Lions' } } as unknown as Fixture;

const booking = <BookingResultForm booking={BOOKING} venueName="Nicosia Arena" onSubmitted={jest.fn()} />;
const fixture = <FixtureScoreForm fixture={FIXTURE} onSubmitted={jest.fn()} />;

describe('Edit profile, the booking result form and the fixture score form (changed screens)', () => {
  it('the fields are pills; the multi-line Description stays a card', async () => {
    await show(<EditProfileScreen />, 'light', 1, 1);
    expect(flatStyle(screen.getByLabelText('Full name')).borderRadius).toBe(radius.pill);
    expect(flatStyle(screen.getByLabelText('Description')).borderRadius).toBe(radius.card);
    await screen.unmount();
    await show(booking, 'light', 1, 1);
    expect(flatStyle(screen.getByLabelText('Your goals')).borderRadius).toBe(radius.pill);
    await screen.unmount();
    await show(fixture, 'light', 1, 1);
    expect(flatStyle(screen.getByLabelText('Tigers score')).borderRadius).toBe(radius.pill);
  });

  it("a booking's score boxes widen with the text size, as the fixture form's do", async () => {
    await show(booking, 'light', 1, 1);
    const small = Number(flatStyle(screen.getByLabelText('Your goals')).width);
    await screen.unmount();
    await show(booking, 'light', 2, 1);
    expect(Number(flatStyle(screen.getByLabelText('Your goals')).width)).toBe(small * 2);
    expect(small).toBe(space.xxl + space.lg);
  });

  it.each(CASES)('%s, %s: nothing is cut', async (scheme, _label, slider, phone) => {
    await show(<EditProfileScreen />, scheme, slider, phone);
    expect(screen.getByLabelText('Full name')).toBeTruthy();
    await screen.unmount();
    await show(booking, scheme, slider, phone);
    for (const label of ['Log result', 'Cancel booking']) expectNotCut(label);
    await screen.unmount();
    await show(fixture, scheme, slider, phone);
    for (const label of ['Tigers vs Lions', 'Log score']) expectNotCut(label);
  });

  it.each(A11Y_CASES)('%s, %s: the words follow the setting', async (scheme, _name, key) => {
    await showWith(booking, scheme, key);
    expectFollows('Log result', key);
    await screen.unmount();
    await showWith(fixture, scheme, key);
    expectFollows('Log score', key);
  });
});
