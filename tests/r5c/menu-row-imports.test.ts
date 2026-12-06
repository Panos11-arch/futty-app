// R5c part 2: drawing a menu row (an icon circle, a label, a chevron) needs
// no data, so loading the menu rows never loads the Supabase client. Screens
// that only show menus then need no Supabase mock in their tests.
let mockSupabaseLoaded = false;
jest.mock('@/lib/supabase', () => {
  mockSupabaseLoaded = true;
  return { supabase: {} };
});

it('the menu rows and the icon circle load without the Supabase client', () => {
  jest.isolateModules(() => {
    require('@/components/menu-row');
    require('@/components/venue/icon-circle');
  });
  expect(mockSupabaseLoaded).toBe(false);
});

it("venue-parts still exports the same IconCircle", () => {
  const { IconCircle } = jest.requireActual<typeof import('@/components/venue/venue-parts')>('@/components/venue/venue-parts');
  const own = jest.requireActual<typeof import('@/components/venue/icon-circle')>('@/components/venue/icon-circle');
  expect(IconCircle).toBe(own.IconCircle);
});
