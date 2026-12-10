import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { loadWithFile } from '@/components/ui/test-utils';
import { MenuReadSection } from '@/components/venue/menu-read-section';

// P3b: reading the menu from a photo (spec 13: "staff upload a photo or PDF
// of their menu; the app reads the items and prices and staff check every
// one before it is published"). Nothing is saved until Publish menu, which
// saves the drafts one by one; after a refusal the saved ones stay saved and
// the screen says how many (Panos, 10 December).

loadWithFile(MenuReadSection);

const VENUE = '3f0c1a52-9a7e-4a55-8b1e-0d6c2f1e9a10';
const mockRpc = jest.fn();
const mockInvoke = jest.fn();
const mockUpload = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => mockRpc(...a),
    functions: { invoke: (...a: unknown[]) => mockInvoke(...a) },
    storage: { from: () => ({ upload: (...a: unknown[]) => mockUpload(...a) }) },
  },
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('expo-crypto', () => ({ randomUUID: () => 'eeeeeeee-0000-4000-8000-000000000001' }));
jest.mock('expo-file-system', () => ({
  File: jest.fn().mockImplementation(() => ({ arrayBuffer: () => Promise.resolve('jpeg bytes') })),
}));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-image-manipulator', () => ({ SaveFormat: { JPEG: 'jpeg' }, ImageManipulator: { manipulate: jest.fn() } }));

const READ = [
  { name: 'Water 500 ml', category: 'Drinks', priceCents: 100 },
  { name: 'Frappé', category: 'Drinks', priceCents: 300 },
  { name: 'Keo beer', category: 'Drinks', priceCents: 400 },
  { name: 'Halloumi wrap', category: 'Food', priceCents: 550 },
  { name: 'Chips', category: 'Snacks', priceCents: 150 },
  { name: 'Coke', category: 'Drinks', priceCents: 200 },
  { name: 'Toast', category: 'Food', priceCents: 350 },
  { name: 'Espresso', category: 'Drinks', priceCents: 200 },
];

beforeEach(() => {
  mockRpc.mockReset();
  mockInvoke.mockReset();
  mockUpload.mockReset();
  mockUpload.mockResolvedValue({ data: {}, error: null });
  mockInvoke.mockResolvedValue({ data: { drafts: READ, readsToday: 1, limit: 10 }, error: null });
  mockRpc.mockResolvedValue({ data: 'saved', error: null });
});

async function upload(onPublished = jest.fn()) {
  await render(<MenuReadSection venueId={VENUE} onPublished={onPublished} pick={() => Promise.resolve('file:///cache/menu-photo.jpg')} />);
  await fireEvent.press(screen.getByText('Upload a photo of your menu'));
  await screen.findByTestId('menu-read-file');
  return onPublished;
}

describe('MenuReadSection', () => {
  it('before any upload: only the upload and Add an item, nothing to publish', async () => {
    await render(<MenuReadSection venueId={VENUE} onPublished={jest.fn()} pick={() => Promise.resolve(null)} />);
    expect(screen.getByText('Upload a photo of your menu')).toBeTruthy();
    expect(screen.queryByText('Publish menu')).toBeNull();
    await fireEvent.press(screen.getByText('Upload a photo of your menu'));
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it('shows the file and what was read as editable drafts, and saves nothing', async () => {
    await upload();
    expect(screen.getByTestId('menu-read-file')).toHaveTextContent('menu-photo.jpg · Read 8 items');
    expect(screen.getByText('Upload another photo')).toBeTruthy();
    expect(screen.getByTestId('menu-read-check')).toHaveTextContent(
      'Check every name and price. Nothing shows to players until you publish.',
    );
    const first = screen.getByTestId('draft-0');
    expect(within(first).getByDisplayValue('Water 500 ml')).toBeTruthy();
    expect(within(first).getByDisplayValue('1.00')).toBeTruthy();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('publishes the checked drafts with staff’s edits and the Alcohol switch', async () => {
    const onPublished = await upload();
    const third = screen.getByTestId('draft-2');
    await fireEvent.changeText(within(third).getByDisplayValue('4.00'), '4,50');
    await fireEvent(screen.getByTestId('draft-2-alcohol'), 'valueChange', true);
    await fireEvent.press(screen.getByText('Publish menu'));
    await waitFor(() => expect(mockRpc).toHaveBeenCalledTimes(8));
    expect(mockRpc).toHaveBeenNthCalledWith(3, 'save_menu_item', {
      p_venue_id: VENUE,
      p_item_id: null,
      p_item: expect.objectContaining({ name: 'Keo beer', price_cents: 450, is_alcohol: true }),
    });
    expect(mockRpc).toHaveBeenNthCalledWith(1, 'save_menu_item', expect.objectContaining({
      p_item: expect.objectContaining({ name: 'Water 500 ml', price_cents: 100, is_alcohol: false }),
    }));
    expect(await screen.findByTestId('menu-read-done')).toHaveTextContent('8 items published.');
    expect(screen.queryByText('Publish menu')).toBeNull();
    expect(onPublished).toHaveBeenCalled();
  });

  it('after a refusal: "3 of 8 published", the rest stay, and the next Publish sends only them', async () => {
    mockRpc
      .mockResolvedValueOnce({ data: 'a', error: null })
      .mockResolvedValueOnce({ data: 'b', error: null })
      .mockResolvedValueOnce({ data: 'c', error: null })
      .mockResolvedValueOnce({ data: null, error: { message: 'item_name_taken' } });
    await upload();
    await fireEvent.press(screen.getByText('Publish menu'));
    expect(await screen.findByTestId('menu-read-done')).toHaveTextContent('3 of 8 published. Fix this one and publish again.');
    expect(screen.getByTestId('menu-read-error')).toBeTruthy();
    // The refused one is first now; the saved three are gone from the screen.
    expect(within(screen.getByTestId('draft-0')).getByDisplayValue('Halloumi wrap')).toBeTruthy();
    expect(screen.queryByDisplayValue('Water 500 ml')).toBeNull();

    mockRpc.mockClear();
    mockRpc.mockResolvedValue({ data: 'saved', error: null });
    await fireEvent.changeText(screen.getByDisplayValue('Halloumi wrap'), 'Halloumi pitta');
    await fireEvent.press(screen.getByText('Publish menu'));
    await waitFor(() => expect(mockRpc).toHaveBeenCalledTimes(5));
    const names = mockRpc.mock.calls.map(([, args]) => (args as { p_item: { name: string } }).p_item.name);
    expect(names).toEqual(['Halloumi pitta', 'Chips', 'Coke', 'Toast', 'Espresso']);
  });

  it('Add an item and Remove', async () => {
    await upload();
    await fireEvent.press(screen.getByText('Add an item'));
    expect(screen.getByTestId('draft-8')).toBeTruthy();
    await fireEvent.press(within(screen.getByTestId('draft-0')).getByText('Remove'));
    expect(screen.queryByDisplayValue('Water 500 ml')).toBeNull();
  });

  it('a menu read refused for the day says so', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: new Error('menu_read_limit') });
    await render(<MenuReadSection venueId={VENUE} onPublished={jest.fn()} pick={() => Promise.resolve('file:///x.jpg')} />);
    await fireEvent.press(screen.getByText('Upload a photo of your menu'));
    expect(await screen.findByText('Too many reads today. Try again tomorrow.')).toBeTruthy();
    expect(screen.queryByText('Publish menu')).toBeNull();
  });

  it('a photo with nothing on it', async () => {
    mockInvoke.mockResolvedValue({ data: { drafts: [], readsToday: 1, limit: 10 }, error: null });
    await upload();
    expect(screen.getByTestId('menu-read-none')).toHaveTextContent('No items found. Try a clearer photo, or add them.');
  });
});
