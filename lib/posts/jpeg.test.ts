import { hasJpegMetadata, stripJpegMetadata } from './jpeg';

const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));

/** A segment: marker, 2-byte length (counting itself), payload. */
function segment(marker: number, payload: number[]): number[] {
  const len = payload.length + 2;
  return [0xff, marker, len >> 8, len & 0xff, ...payload];
}

const JFIF = segment(0xe0, [...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
// An Exif block with a GPS position in it, as a phone camera writes.
const EXIF_GPS = segment(0xe1, [...ascii('Exif'), 0, 0, ...ascii('MM'), 0, 42, ...ascii('GPSLatitude 34.77 GPSLongitude 32.42')]);
const XMP = segment(0xe1, [...ascii('http://ns.adobe.com/xap/1.0/'), 0, ...ascii('<x:xmpmeta exif:GPSLatitude="34,46N"/>')]);
const COMMENT = segment(0xfe, ascii('Taken at home'));
const ICC = segment(0xe2, [...ascii('ICC_PROFILE'), 0, 1, 1]);
const DQT = segment(0xdb, [0, ...Array(64).fill(1)]);
// Start of scan, then entropy-coded pixels (an FF 00 stuffing byte in them), then the end.
const SCAN = [...segment(0xda, [1, 1, 0, 0, 0x3f, 0]), 0x12, 0xff, 0x00, 0x34, 0xe1, 0x56];
const EOI = [0xff, 0xd9];

const jpeg = (...parts: number[][]) => Uint8Array.from([0xff, 0xd8, ...parts.flat()]);

function contains(bytes: Uint8Array, text: string): boolean {
  return Buffer.from(bytes).includes(Buffer.from(text, 'latin1'));
}

describe('stripJpegMetadata', () => {
  it('removes Exif (with GPS), XMP, comments and ICC; keeps JFIF, tables and the pixels', () => {
    const input = jpeg(JFIF, EXIF_GPS, XMP, COMMENT, ICC, DQT, SCAN, EOI);
    expect(contains(input, 'GPSLatitude')).toBe(true);

    const out = stripJpegMetadata(input);

    expect(contains(out, 'Exif')).toBe(false);
    expect(contains(out, 'GPS')).toBe(false);
    expect(contains(out, 'xmpmeta')).toBe(false);
    expect(contains(out, 'Taken at home')).toBe(false);
    expect(contains(out, 'ICC_PROFILE')).toBe(false);
    expect(Array.from(out)).toEqual(Array.from(jpeg(JFIF, DQT, SCAN, EOI)));
    expect(hasJpegMetadata(out)).toBe(false);
  });

  it('leaves a JPEG with no metadata byte for byte the same', () => {
    const clean = jpeg(JFIF, DQT, SCAN, EOI);
    expect(Array.from(stripJpegMetadata(clean))).toEqual(Array.from(clean));
  });

  it('keeps every byte after the start of scan, even bytes that look like markers', () => {
    const out = stripJpegMetadata(jpeg(EXIF_GPS, DQT, SCAN, EOI));
    expect(Array.from(out.slice(-8))).toEqual([0x12, 0xff, 0x00, 0x34, 0xe1, 0x56, 0xff, 0xd9]);
  });

  it('refuses something that is not a JPEG', () => {
    expect(() => stripJpegMetadata(Uint8Array.from(ascii('PNG data')))).toThrow('not_jpeg');
  });

  it('refuses a JPEG whose segment runs past the end', () => {
    expect(() => stripJpegMetadata(Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x40, 1, 2]))).toThrow('bad_jpeg');
  });

  it('hasJpegMetadata finds Exif and comments', () => {
    expect(hasJpegMetadata(jpeg(JFIF, EXIF_GPS, DQT, SCAN, EOI))).toBe(true);
    expect(hasJpegMetadata(jpeg(COMMENT, DQT, SCAN, EOI))).toBe(true);
    expect(hasJpegMetadata(jpeg(JFIF, DQT, SCAN, EOI))).toBe(false);
  });
});
