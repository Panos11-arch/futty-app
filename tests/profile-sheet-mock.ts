// S22: screens open players in one profile sheet (ProfileSheetHost). Screen
// tests mock the sheet's card hook with this, then check who it was opened
// for; the sheet's own states are tested in components/friends/profile-sheet.test.tsx.
//
//   jest.mock('@/lib/use-friends', () => jest.requireActual('../profile-sheet-mock').useFriendsMock());
//   import { openedProfiles } from '../profile-sheet-mock';
//   expect(openedProfiles.at(-1)).toEqual({ profileId: 'p1' });
//
// The sheet's frame also needs useSafeAreaInsets in the screen's safe-area mock.

/** Every player the profile sheet was opened for, oldest first. */
export const openedProfiles: unknown[] = [];

export function useFriendsMock(extra: Record<string, unknown> = {}) {
  return {
    ...jest.requireActual('@/lib/use-friends'),
    useProfileCard: (who: unknown) => {
      if (who && openedProfiles.at(-1) !== who) openedProfiles.push(who);
      return { state: { status: 'loading' }, reload: () => {}, setCard: () => {} };
    },
    ...extra,
  };
}
