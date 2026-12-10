import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { loadWithFile } from '@/components/ui/test-utils';
import { MenuReadSection } from '@/components/venue/menu-read-section';
import { i18n } from '@/lib/i18n';

// P3b: reading the menu from a photo (spec 13: "staff upload a photo or PDF
// of their menu; the app reads the items and prices and staff check every
// one before it is published"). Nothing is saved until Publish menu, which
// saves the drafts one by one; after a refusal the saved ones stay saved and
// the screen says how many (Panos, 10 December). Staff choose Photo or PDF;
// a PDF shows its own name (Panos, 10 December).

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
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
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

beforeEach(async () => {
  await i18n.changeLanguage('en');
  mockRpc.mockReset();
  mockInvoke.mockReset();
  mockUpload.mockReset();
  mockUpload.mockResolvedValue({ data: {}, error: null });
  mockInvoke.mockResolvedValue({ data: { drafts: READ, readsToday: 1, limit: 10 }, error: null });
  mockRpc.mockResolvedValue({ data: 'saved', error: null });
});

async function upload(onPublished = jest.fn()) {
  await render(<MenuReadSection venueId={VENUE} onPublished={onPublished} pick={() => Promise.resolve('file:///cache/menu-photo.jpg')} />);
  await fireEvent.press(screen.getByText('Photo'));
  await screen.findByTestId('menu-read-file');
  return onPublished;
}

describe('MenuReadSection', () => {
  it('before any upload: only the upload and Add an item, nothing to publish', async () => {
    await render(<MenuReadSection venueId={VENUE} onPublished={jest.fn()} pick={() => Promise.resolve(null)} />);
    expect(screen.getByText('Upload a photo or PDF of your menu')).toBeTruthy();
    expect(screen.queryByText('Publish menu')).toBeNull();
    await fireEvent.press(screen.getByText('Photo'));
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it('shows the file and what was read as editable drafts, and saves nothing', async () => {
    await upload();
    expect(screen.getByTestId('menu-read-file')).toHaveTextContent('menu-photo.jpg · Read 8 items');
    expect(screen.getByText('Upload another photo or PDF')).toBeTruthy();
    expect(screen.getByTestId('menu-read-check')).toHaveTextContent(
      'Check every name and price. Players see nothing until you publish.',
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
    await fireEvent.press(screen.getByText('Photo'));
    expect(await screen.findByText('Too many reads today. Try again tomorrow.')).toBeTruthy();
    expect(screen.queryByText('Publish menu')).toBeNull();
  });

  it('a photo with nothing on it', async () => {
    mockInvoke.mockResolvedValue({ data: { drafts: [], readsToday: 1, limit: 10 }, error: null });
    await upload();
    expect(screen.getByTestId('menu-read-none')).toHaveTextContent('No items found. Try a clearer photo, or add them.');
  });
});

describe('MenuReadSection: Photo or PDF', () => {
  const PDF = { uri: 'file:///cache/DocumentPicker/5d1c.pdf', name: 'Bar menu 2026.pdf' };
  const PDF_PATH = `${VENUE}/eeeeeeee-0000-4000-8000-000000000001.pdf`;

  function renderBoth(pickPdf: () => Promise<{ uri: string; name: string } | null> = () => Promise.resolve(PDF)) {
    const pick = jest.fn(() => Promise.resolve('file:///cache/menu-photo.jpg'));
    return render(<MenuReadSection venueId={VENUE} onPublished={jest.fn()} pick={pick} pickPdf={pickPdf} />).then(() => pick);
  }

  it('offers both choices before any upload', async () => {
    await renderBoth();
    expect(screen.getByTestId('menu-read-photo')).toHaveTextContent('Photo');
    expect(screen.getByTestId('menu-read-pdf')).toHaveTextContent('PDF');
  });

  it('a PDF is uploaded as a .pdf, read, and shown with its own name', async () => {
    const pick = await renderBoth();
    await fireEvent.press(screen.getByText('PDF'));
    expect(await screen.findByTestId('menu-read-file')).toHaveTextContent('Bar menu 2026.pdf · Read 8 items');
    expect(pick).not.toHaveBeenCalled();
    expect(mockUpload).toHaveBeenCalledWith(PDF_PATH, 'jpeg bytes', { contentType: 'application/pdf', upsert: false });
    expect(mockInvoke).toHaveBeenCalledWith('read-menu', { body: { venueId: VENUE, path: PDF_PATH } });
    expect(screen.getByTestId('draft-7')).toBeTruthy();
  });

  it('a cancelled PDF pick does nothing', async () => {
    await renderBoth(() => Promise.resolve(null));
    await fireEvent.press(screen.getByText('PDF'));
    expect(mockUpload).not.toHaveBeenCalled();
    expect(screen.queryByTestId('menu-read-error')).toBeNull();
    expect(screen.getByText('Upload a photo or PDF of your menu')).toBeTruthy();
  });

  it('a PDF that can’t be opened says so', async () => {
    await renderBoth(() => Promise.reject(new Error('no')));
    await fireEvent.press(screen.getByText('PDF'));
    expect(await screen.findByTestId('menu-read-error')).toHaveTextContent("That PDF couldn't be opened. Try another one.");
  });

  it('a PDF over the bucket’s limit: the refusal as an error line', async () => {
    mockUpload.mockResolvedValue({ data: null, error: { message: 'The object exceeded the maximum allowed size', statusCode: '413' } });
    await renderBoth();
    await fireEvent.press(screen.getByText('PDF'));
    expect(await screen.findByTestId('menu-read-error')).toHaveTextContent('That file is too big. Try a smaller one.');
    expect(mockInvoke).not.toHaveBeenCalled();
    expect(screen.queryByTestId('menu-read-file')).toBeNull();
  });

  it('a PDF with nothing on it says to try another PDF', async () => {
    mockInvoke.mockResolvedValue({ data: { drafts: [], readsToday: 1, limit: 10 }, error: null });
    await renderBoth();
    await fireEvent.press(screen.getByText('PDF'));
    expect(await screen.findByTestId('menu-read-none')).toHaveTextContent('No items found. Try another PDF, or add them.');
  });

  it('after a read, the link brings the two choices back, and a second file adds its items', async () => {
    await renderBoth();
    await fireEvent.press(screen.getByText('Photo'));
    await screen.findByTestId('menu-read-file');
    expect(screen.queryByTestId('menu-read-pdf')).toBeNull();
    await fireEvent.press(screen.getByText('Upload another photo or PDF'));
    await fireEvent.press(screen.getByText('PDF'));
    await waitFor(() => expect(screen.getByTestId('menu-read-file')).toHaveTextContent('Bar menu 2026.pdf · Read 8 items'));
    expect(screen.getByTestId('draft-15')).toBeTruthy();
    expect(screen.queryByTestId('menu-read-pdf')).toBeNull();
  });

  it('in Greek', async () => {
    await i18n.changeLanguage('el');
    mockUpload.mockResolvedValue({ data: null, error: { message: 'too big', statusCode: '413' } });
    await renderBoth();
    expect(screen.getByText('Ανέβασε φωτογραφία ή PDF του μενού σου')).toBeTruthy();
    expect(screen.getByText('Φωτογραφία')).toBeTruthy();
    await fireEvent.press(screen.getByText('PDF'));
    expect(await screen.findByTestId('menu-read-error')).toHaveTextContent('Το αρχείο είναι πολύ μεγάλο. Δοκίμασε μικρότερο.');
  });

  it('in Greek, after a read', async () => {
    await i18n.changeLanguage('el');
    await renderBoth();
    await fireEvent.press(screen.getByText('PDF'));
    expect(await screen.findByText('Ανέβασε άλλη φωτογραφία ή PDF')).toBeTruthy();
    expect(screen.getByTestId('menu-read-file')).toHaveTextContent('Bar menu 2026.pdf · Βρέθηκαν 8 είδη');
  });
});
