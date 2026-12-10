// P3b: reading a menu photo into drafts and publishing them one by one.
// The upload's name is checked against the menu-uploads bucket's own insert
// policy (menu_upload_venue's pattern, read from the migration itself).
import fs from 'node:fs';
import path from 'node:path';

import * as DocumentPicker from 'expo-document-picker';

import { menuUploadPath, pickMenuPdf, publishDrafts, readMenuPdf, readMenuPhoto, type MenuDraft } from '@/lib/menu-upload';

const mockRpc = jest.fn();
const mockInvoke = jest.fn();
const mockUpload = jest.fn();
const mockBucket = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => mockRpc(...a),
    functions: { invoke: (...a: unknown[]) => mockInvoke(...a) },
    storage: {
      from: (bucket: string) => {
        mockBucket(bucket);
        return { upload: (...a: unknown[]) => mockUpload(...a) };
      },
    },
  },
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'EEEEEEEE-0000-4000-8000-000000000001' }));
jest.mock('expo-file-system', () => ({
  File: jest.fn().mockImplementation(() => ({ arrayBuffer: () => Promise.resolve('jpeg bytes') })),
}));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-image-manipulator', () => ({ SaveFormat: { JPEG: 'jpeg' }, ImageManipulator: { manipulate: jest.fn() } }));

const VENUE = '3f0c1a52-9a7e-4a55-8b1e-0d6c2f1e9a10';

beforeEach(() => {
  mockRpc.mockReset();
  mockInvoke.mockReset();
  mockUpload.mockReset();
  mockBucket.mockReset();
});

/** The pattern menu_upload_venue (and so the bucket's insert policy) accepts. */
function policyPattern(): RegExp {
  const sql = fs.readFileSync(
    path.join(__dirname, '..', 'supabase', 'migrations', '20261209140600_pay_menu_reads.sql'),
    'utf8',
  );
  const match = sql.match(/when p_name ~ '([^']+)'/);
  if (!match) throw new Error('menu_upload_venue pattern not found');
  return new RegExp(match[1]);
}

describe('the upload’s name', () => {
  it('is <venue id>/<uuid>.jpg, lower case, as the bucket’s policy accepts', () => {
    const name = menuUploadPath(VENUE);
    expect(name).toBe(`${VENUE}/eeeeeeee-0000-4000-8000-000000000001.jpg`);
    expect(policyPattern().test(name)).toBe(true);
    // The venue's folder is the first part, as menu_upload_venue reads it.
    expect(name.split('/')[0]).toBe(VENUE);
  });

  it('a venue id in capitals is still in the venue’s folder', () => {
    expect(policyPattern().test(menuUploadPath(VENUE.toUpperCase()))).toBe(true);
  });
});

describe('reading a photo', () => {
  it('uploads it to menu-uploads, asks read-menu, and returns drafts with the read prices', async () => {
    mockUpload.mockResolvedValue({ data: {}, error: null });
    mockInvoke.mockResolvedValue({
      data: {
        drafts: [
          { name: 'Water 500 ml', category: 'Drinks', priceCents: 100 },
          { name: 'Frappé', category: '', priceCents: 300 },
        ],
        readsToday: 1,
        limit: 10,
      },
      error: null,
    });
    const outcome = await readMenuPhoto(VENUE, 'file:///cache/menu-photo.jpg');
    expect(mockBucket).toHaveBeenCalledWith('menu-uploads');
    const name = `${VENUE}/eeeeeeee-0000-4000-8000-000000000001.jpg`;
    expect(mockUpload).toHaveBeenCalledWith(name, 'jpeg bytes', { contentType: 'image/jpeg', upsert: false });
    expect(mockInvoke).toHaveBeenCalledWith('read-menu', { body: { venueId: VENUE, path: name } });
    expect(outcome.error).toBeNull();
    expect(outcome.drafts?.map(({ key: _key, ...d }) => d)).toEqual([
      { name: 'Water 500 ml', category: 'Drinks', priceText: '1.00', isAlcohol: false },
      { name: 'Frappé', category: '', priceText: '3.00', isAlcohol: false },
    ]);
  });

  it('a failed upload asks nothing of read-menu', async () => {
    mockUpload.mockResolvedValue({ data: null, error: { message: 'denied' } });
    expect(await readMenuPhoto(VENUE, 'file:///x.jpg')).toEqual({ drafts: null, error: "Couldn't upload the photo. Try again." });
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it('the daily limit in words', async () => {
    mockUpload.mockResolvedValue({ data: {}, error: null });
    mockInvoke.mockResolvedValue({ data: null, error: new Error('menu_read_limit') });
    expect(await readMenuPhoto(VENUE, 'file:///x.jpg')).toEqual({
      drafts: null,
      error: 'Too many reads today. Try again tomorrow.',
    });
  });
});

describe('reading a PDF', () => {
  const PDF_NAME = `${VENUE}/eeeeeeee-0000-4000-8000-000000000001.pdf`;

  it('its name is <venue id>/<uuid>.pdf, as the bucket’s policy accepts', () => {
    expect(menuUploadPath(VENUE, 'pdf')).toBe(PDF_NAME);
    expect(policyPattern().test(PDF_NAME)).toBe(true);
  });

  it('uploads it as application/pdf and asks read-menu exactly as for a photo', async () => {
    mockUpload.mockResolvedValue({ data: {}, error: null });
    mockInvoke.mockResolvedValue({
      data: { drafts: [{ name: 'Keo beer', category: 'Drinks', priceCents: 400 }], readsToday: 2, limit: 10 },
      error: null,
    });
    const outcome = await readMenuPdf(VENUE, 'file:///cache/DocumentPicker/menu.pdf');
    expect(mockBucket).toHaveBeenCalledWith('menu-uploads');
    expect(mockUpload).toHaveBeenCalledWith(PDF_NAME, 'jpeg bytes', { contentType: 'application/pdf', upsert: false });
    expect(mockInvoke).toHaveBeenCalledWith('read-menu', { body: { venueId: VENUE, path: PDF_NAME } });
    expect(outcome.drafts?.map(({ key: _key, ...d }) => d)).toEqual([
      { name: 'Keo beer', category: 'Drinks', priceText: '4.00', isAlcohol: false },
    ]);
  });

  it('a file over the bucket’s limit: the server’s refusal in words, no size, and no read', async () => {
    mockUpload.mockResolvedValue({
      data: null,
      error: { message: 'The object exceeded the maximum allowed size', statusCode: '413', status: 400 },
    });
    expect(await readMenuPdf(VENUE, 'file:///big.pdf')).toEqual({
      drafts: null,
      error: 'That file is too big. Try a smaller one.',
    });
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it('a 413 status means the same', async () => {
    mockUpload.mockResolvedValue({ data: null, error: { message: 'Payload too large', status: 413 } });
    expect((await readMenuPdf(VENUE, 'file:///big.pdf')).error).toBe('That file is too big. Try a smaller one.');
  });

  it('any other refused upload says the PDF wasn’t uploaded', async () => {
    mockUpload.mockResolvedValue({ data: null, error: { message: 'denied', statusCode: '403' } });
    expect(await readMenuPdf(VENUE, 'file:///x.pdf')).toEqual({ drafts: null, error: "Couldn't upload the PDF. Try again." });
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it('a read that fails says to try another PDF; the daily limit is the same as for photos', async () => {
    mockUpload.mockResolvedValue({ data: {}, error: null });
    mockInvoke.mockResolvedValueOnce({ data: null, error: new Error('menu_read_failed') });
    expect((await readMenuPdf(VENUE, 'file:///x.pdf')).error).toBe("Couldn't read the menu. Try another PDF.");
    mockInvoke.mockResolvedValueOnce({ data: null, error: new Error('menu_read_limit') });
    expect((await readMenuPdf(VENUE, 'file:///x.pdf')).error).toBe('Too many reads today. Try again tomorrow.');
  });
});

describe('picking a PDF', () => {
  const getDocumentAsync = DocumentPicker.getDocumentAsync as jest.Mock;
  beforeEach(() => getDocumentAsync.mockReset());

  it('asks for a PDF copied to the cache and returns its address and own name', async () => {
    getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/DocumentPicker/abc.pdf', name: 'Bar menu.pdf', mimeType: 'application/pdf', size: 1000 }],
    });
    expect(await pickMenuPdf()).toEqual({ uri: 'file:///cache/DocumentPicker/abc.pdf', name: 'Bar menu.pdf' });
    expect(getDocumentAsync).toHaveBeenCalledWith({ type: 'application/pdf', copyToCacheDirectory: true });
  });

  it('a cancelled pick is null', async () => {
    getDocumentAsync.mockResolvedValue({ canceled: true, assets: null });
    expect(await pickMenuPdf()).toBeNull();
  });
});

describe('publishing', () => {
  const draft = (n: number, patch: Partial<MenuDraft> = {}): MenuDraft => ({
    key: `d${n}`,
    name: `Item ${n}`,
    category: 'Drinks',
    priceText: '2.50',
    isAlcohol: false,
    ...patch,
  });

  it('saves each through save_menu_item with its whole-cent price and alcohol flag', async () => {
    mockRpc.mockResolvedValue({ data: 'id', error: null });
    const outcome = await publishDrafts(VENUE, [draft(1), draft(2, { isAlcohol: true, priceText: '4' })]);
    expect(outcome).toEqual({ published: 2, left: [], error: null });
    expect(mockRpc).toHaveBeenCalledTimes(2);
    expect(mockRpc).toHaveBeenNthCalledWith(2, 'save_menu_item', {
      p_venue_id: VENUE,
      p_item_id: null,
      p_item: expect.objectContaining({ name: 'Item 2', category: 'Drinks', price_cents: 400, is_alcohol: true, active: true }),
    });
  });

  it('stops at a refusal: the saved ones stay saved and are never sent again', async () => {
    mockRpc
      .mockResolvedValueOnce({ data: 'a', error: null })
      .mockResolvedValueOnce({ data: 'b', error: null })
      .mockResolvedValueOnce({ data: 'c', error: null })
      .mockResolvedValueOnce({ data: null, error: { message: 'item_name_taken' } });
    const drafts = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => draft(n));
    const outcome = await publishDrafts(VENUE, drafts);
    expect(outcome.published).toBe(3);
    expect(outcome.left.map((d) => d.key)).toEqual(['d4', 'd5', 'd6', 'd7', 'd8']);
    expect(outcome.error).toBeTruthy();
    expect(mockRpc).toHaveBeenCalledTimes(4);
  });

  it('a price that isn’t an amount stops before anything is sent for it', async () => {
    mockRpc.mockResolvedValue({ data: 'a', error: null });
    const outcome = await publishDrafts(VENUE, [draft(1), draft(2, { priceText: 'abc' }), draft(3)]);
    expect(outcome.published).toBe(1);
    expect(outcome.left.map((d) => d.key)).toEqual(['d2', 'd3']);
    expect(mockRpc).toHaveBeenCalledTimes(1);
  });
});
