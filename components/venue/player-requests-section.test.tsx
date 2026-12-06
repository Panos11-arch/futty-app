// N2: the dashboard's "Player requests": each open request with its facts,
// one per pill, and "Offer a player"; nothing when there are none; at 200%
// the button moves under the name and nothing is cut, light and dark.
import { fireEvent, screen } from '@testing-library/react-native';

import { PlayerRequestsSection } from '@/components/venue/player-requests-section';
import type { OpenPlayerRequest } from '@/lib/venue-today';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('@/tests/r4c/scale')>('@/tests/r4c/scale').windowDimensionsMock(),
);

const request: OpenPlayerRequest = {
  id: 'r1',
  booking_id: 'b1',
  booking_day: '2026-12-07',
  start_time: '19:00',
  end_time: '20:00',
  requested_by: 'Andreas Constantinou Papadopoulos',
  players: 2,
  players_added: 1,
};

describe('PlayerRequestsSection', () => {
  it('nothing when there are no requests', async () => {
    await show(<PlayerRequestsSection requests={[]} today="2026-12-06" onOffer={jest.fn()} />, 'light', 1, 1);
    expect(screen.queryByTestId('player-requests')).toBeNull();
    expect(screen.queryByText('Player requests')).toBeNull();
  });

  it('a request: who asked, when, how many and how many added, one fact per pill', async () => {
    await show(<PlayerRequestsSection requests={[request]} today="2026-12-06" onOffer={jest.fn()} />, 'light', 1, 1);
    expect(screen.getByText('Player requests')).toBeTruthy();
    expect(screen.getByText('Andreas Constantinou Papadopoulos')).toBeTruthy();
    expect(screen.getByText('Tomorrow')).toBeTruthy();
    expect(screen.getByText('19:00–20:00')).toBeTruthy();
    expect(screen.getByText('2 players')).toBeTruthy();
    expect(screen.getByText('1 added')).toBeTruthy();
    expect(screen.queryByText(/·/)).toBeNull();
    expect(screen.queryByText(/€/)).toBeNull();
  });

  it('a later day reads as its date', async () => {
    await show(
      <PlayerRequestsSection requests={[{ ...request, booking_day: '2026-12-12' }]} today="2026-12-06" onOffer={jest.fn()} />,
      'light',
      1,
      1,
    );
    expect(screen.getByText('Sat 12 Dec')).toBeTruthy();
  });

  it('"Offer a player" hands back that request', async () => {
    const onOffer = jest.fn();
    await show(<PlayerRequestsSection requests={[request]} today="2026-12-06" onOffer={onOffer} />, 'light', 1, 1);
    await fireEvent.press(screen.getByTestId('offer-for-request-r1'));
    expect(onOffer).toHaveBeenCalledWith(request);
    expect(screen.getByRole('button', { name: 'Offer a player to Andreas Constantinou Papadopoulos' })).toBeTruthy();
  });

  it.each(CASES)('%s at %s: the name is never cut', async (scheme, label, slider, phone) => {
    await show(<PlayerRequestsSection requests={[request]} today="2026-12-06" onOffer={jest.fn()} />, scheme, slider, phone);
    expectNotCut('Andreas Constantinou Papadopoulos');
    expectNotCut('Player requests');
    expect(screen.getByTestId('offer-for-request-r1')).toBeTruthy();
    // From 120% the button sits under the facts, not beside the name.
    if (label === '100%') expect(screen.queryByTestId('player-request-under-r1')).toBeNull();
    else expect(screen.getByTestId('player-request-under-r1')).toBeTruthy();
  });
});
