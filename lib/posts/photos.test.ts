import { hasJpegMetadata } from './jpeg';
import { pendingPhotoPath, pickPhotos, preparePhoto, signedPhotoUrls, uploadPendingPhoto } from './photos';

const mockUpload = jest.fn();
const mockSigned = jest.fn();
const mockBucket = jest.fn((_b: string) => ({ upload: mockUpload, createSignedUrls: mockSigned }));
jest.mock('@/lib/supabase', () => ({ supabase: { storage: { from: (b: string) => mockBucket(b) } } }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'ABCDEF01-2345-4678-89AB-CDEF01234567' }));

let mockFileBytes: Uint8Array = new Uint8Array();
const mockFileUris: string[] = [];
jest.mock('expo-file-system', () => ({
  File: jest.fn().mockImplementation((uri: string) => {
    mockFileUris.push(uri);
    return { arrayBuffer: async () => mockFileBytes.slice().buffer };
  }),
}));

const mockCameraPerm = jest.fn();
const mockLibraryPerm = jest.fn();
const mockCamera = jest.fn();
const mockLibrary = jest.fn();
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: () => mockCameraPerm(),
  requestMediaLibraryPermissionsAsync: () => mockLibraryPerm(),
  launchCameraAsync: (o: unknown) => mockCamera(o),
  launchImageLibraryAsync: (o: unknown) => mockLibrary(o),
}));

const mockResize = jest.fn();
const mockSave = jest.fn();
const mockManipulate = jest.fn();
jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg', PNG: 'png' },
  ImageManipulator: {
    manipulate: (uri: string) => {
      mockManipulate(uri);
      const ctx = {
        resize: (s: unknown) => {
          mockResize(s);
          return ctx;
        },
        renderAsync: async () => ({ width: 1600, height: 1200, saveAsync: (o: unknown) => mockSave(o) }),
      };
      return ctx;
    },
  },
}));

// A JPEG as a phone might still hand it over: Exif with a GPS position.
const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const seg = (m: number, p: number[]) => [0xff, m, (p.length + 2) >> 8, (p.length + 2) & 0xff, ...p];
const WITH_GPS = Uint8Array.from([
  0xff, 0xd8,
  ...seg(0xe1, [...ascii('Exif'), 0, 0, ...ascii('GPSLatitude 34.77 GPSLongitude 32.42')]),
  ...seg(0xdb, [0, 1, 2, 3]),
  ...seg(0xda, [1, 1, 0, 0, 0x3f, 0]), 9, 9, 9,
  0xff, 0xd9,
]);

beforeEach(() => {
  jest.clearAllMocks();
  mockFileUris.length = 0;
  mockFileBytes = WITH_GPS;
  mockSave.mockResolvedValue({ uri: 'file:///resized.jpg', width: 1600, height: 1200 });
});

describe('pickPhotos', () => {
  it('Take photo: asks for the camera, then opens it with no Exif', async () => {
    mockCameraPerm.mockResolvedValue({ granted: true });
    mockCamera.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///a.jpg', width: 4000, height: 3000 }] });
    await expect(pickPhotos('camera', 4)).resolves.toEqual({
      status: 'picked',
      assets: [{ uri: 'file:///a.jpg', width: 4000, height: 3000 }],
    });
    expect(mockCamera).toHaveBeenCalledWith(expect.objectContaining({ mediaTypes: ['images'], exif: false }));
    expect(mockLibrary).not.toHaveBeenCalled();
  });

  it('Choose photo: the library, as many as are left', async () => {
    mockLibraryPerm.mockResolvedValue({ granted: true });
    mockLibrary.mockResolvedValue({ canceled: false, assets: [{ uri: 'a' }, { uri: 'b' }, { uri: 'c' }] });
    const out = await pickPhotos('library', 2);
    expect(mockLibrary).toHaveBeenCalledWith(
      expect.objectContaining({ mediaTypes: ['images'], exif: false, allowsMultipleSelection: true, selectionLimit: 2 }),
    );
    // Never more than were left, whatever the picker returns.
    expect(out).toEqual({ status: 'picked', assets: [{ uri: 'a' }, { uri: 'b' }] });
  });

  it('denied permission', async () => {
    mockCameraPerm.mockResolvedValue({ granted: false });
    await expect(pickPhotos('camera', 1)).resolves.toEqual({ status: 'denied' });
    expect(mockCamera).not.toHaveBeenCalled();
  });

  it('cancelled, or nothing left to add', async () => {
    mockLibraryPerm.mockResolvedValue({ granted: true });
    mockLibrary.mockResolvedValue({ canceled: true, assets: null });
    await expect(pickPhotos('library', 3)).resolves.toEqual({ status: 'cancelled' });
    await expect(pickPhotos('library', 0)).resolves.toEqual({ status: 'cancelled' });
  });

  it('a picker that throws is cancelled, never a crash', async () => {
    mockLibraryPerm.mockRejectedValue(new Error('no'));
    await expect(pickPhotos('library', 1)).resolves.toEqual({ status: 'cancelled' });
  });
});

describe('preparePhoto', () => {
  it('a wide photo: 1600 px wide, JPEG', async () => {
    await preparePhoto({ uri: 'file:///a.jpg', width: 4000, height: 3000 });
    expect(mockManipulate).toHaveBeenCalledWith('file:///a.jpg');
    expect(mockResize).toHaveBeenCalledWith({ width: 1600 });
    expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ format: 'jpeg' }));
    expect(mockFileUris).toEqual(['file:///resized.jpg']);
  });

  it('a tall photo: 1600 px high', async () => {
    await preparePhoto({ uri: 'x', width: 3000, height: 4000 });
    expect(mockResize).toHaveBeenCalledWith({ height: 1600 });
  });

  it('a small photo is never enlarged, but still re-encoded', async () => {
    await preparePhoto({ uri: 'x', width: 800, height: 600 });
    expect(mockResize).not.toHaveBeenCalled();
    expect(mockSave).toHaveBeenCalled();
  });

  it('no size from the picker: still capped at 1600', async () => {
    await preparePhoto({ uri: 'x' });
    expect(mockResize).toHaveBeenCalledWith({ width: 1600 });
  });

  it('the bytes that leave the phone carry no Exif and no GPS', async () => {
    const bytes = await preparePhoto({ uri: 'x', width: 4000, height: 3000 });
    expect(hasJpegMetadata(bytes)).toBe(false);
    expect(Buffer.from(bytes).includes(Buffer.from('GPS'))).toBe(false);
    expect(Buffer.from(bytes).includes(Buffer.from('Exif'))).toBe(false);
  });
});

describe('uploadPendingPhoto', () => {
  it('uploads to post-photos/pending/<own id>/<uuid>.jpg, with no metadata', async () => {
    mockUpload.mockResolvedValue({ error: null });
    const bytes = await preparePhoto({ uri: 'x', width: 4000, height: 3000 });
    const out = await uploadPendingPhoto('user-1', bytes);
    const path = 'pending/user-1/abcdef01-2345-4678-89ab-cdef01234567.jpg';
    expect(out).toEqual({ path, error: null });
    expect(mockBucket).toHaveBeenCalledWith('post-photos');
    const [sentPath, sentBody, options] = mockUpload.mock.calls[0];
    expect(sentPath).toBe(path);
    expect(options).toEqual({ contentType: 'image/jpeg', upsert: false });
    const sent = new Uint8Array(sentBody as ArrayBuffer);
    expect(hasJpegMetadata(sent)).toBe(false);
    expect(Buffer.from(sent).includes(Buffer.from('GPS'))).toBe(false);
  });

  it('strips metadata even if handed bytes that still have it', async () => {
    mockUpload.mockResolvedValue({ error: null });
    await uploadPendingPhoto('user-1', WITH_GPS);
    const sent = new Uint8Array(mockUpload.mock.calls[0][1] as ArrayBuffer);
    expect(hasJpegMetadata(sent)).toBe(false);
  });

  it('a refused upload or a broken file is upload_failed', async () => {
    mockUpload.mockResolvedValue({ error: { message: 'policy' } });
    await expect(uploadPendingPhoto('u', WITH_GPS)).resolves.toEqual({ path: null, error: 'upload_failed' });
    await expect(uploadPendingPhoto('u', Uint8Array.from([1, 2, 3]))).resolves.toEqual({ path: null, error: 'upload_failed' });
  });

  it('the path matches what community-post accepts', () => {
    expect(pendingPhotoPath('u1')).toMatch(/^pending\/u1\/[A-Za-z0-9_-]{1,64}\.jpg$/);
  });
});

describe('signedPhotoUrls', () => {
  it('asks the server for signed links, in order', async () => {
    mockSigned.mockResolvedValue({ data: [{ path: 'posts/p/0.jpg', signedUrl: 'https://s/0' }, { path: 'posts/p/1.jpg', signedUrl: null }], error: null });
    await expect(signedPhotoUrls(['posts/p/0.jpg', 'posts/p/1.jpg'])).resolves.toEqual(['https://s/0', null]);
    expect(mockSigned).toHaveBeenCalledWith(['posts/p/0.jpg', 'posts/p/1.jpg'], 3600);
  });

  it('none to sign, an error, or a throw', async () => {
    await expect(signedPhotoUrls([])).resolves.toEqual([]);
    expect(mockSigned).not.toHaveBeenCalled();
    mockSigned.mockResolvedValue({ data: null, error: { message: 'no' } });
    await expect(signedPhotoUrls(['a'])).resolves.toEqual([null]);
    mockSigned.mockRejectedValue(new Error('x'));
    await expect(signedPhotoUrls(['a'])).resolves.toEqual([null]);
  });
});
