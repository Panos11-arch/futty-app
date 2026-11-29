// S7b: a post photo leaves the phone with no metadata. The resize already
// writes a fresh JPEG from the pixels (iOS UIImage.jpegData, Android
// Bitmap.compress: neither copies Exif), and this strips anything left as a
// second guard: every APP1-APP15 segment (Exif with GPS, XMP, ICC, maker
// notes) and every comment. APP0 (JFIF), the tables and the pixels stay.

const SOI = 0xd8;
const SOS = 0xda;
const EOI = 0xd9;
const APP0 = 0xe0;
const COM = 0xfe;

/** A marker that is only metadata: APP1-APP15 or a comment. */
function isMetadata(marker: number): boolean {
  return (marker > APP0 && marker <= 0xef) || marker === COM;
}

/** Calls back for each segment before the pixels: [start, end) covers the marker too. */
function walk(bytes: Uint8Array, onSegment: (marker: number, start: number, end: number) => void): number {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== SOI) throw new Error('not_jpeg');
  let i = 2;
  while (i < bytes.length) {
    if (bytes[i] !== 0xff) throw new Error('bad_jpeg');
    // Fill bytes: any number of FF before the marker.
    let m = i + 1;
    while (m < bytes.length && bytes[m] === 0xff) m++;
    if (m >= bytes.length) throw new Error('bad_jpeg');
    const marker = bytes[m];
    if (marker === EOI) return i;
    if (m + 2 >= bytes.length) throw new Error('bad_jpeg');
    const end = m + 1 + ((bytes[m + 1] << 8) | bytes[m + 2]);
    if (end > bytes.length) throw new Error('bad_jpeg');
    // From the start of scan on, it's pixels to the end of the file.
    if (marker === SOS) return i;
    onSegment(marker, i, end);
    i = end;
  }
  return i;
}

/** The same JPEG with every metadata segment removed. Throws on a file that isn't a JPEG. */
export function stripJpegMetadata(bytes: Uint8Array): Uint8Array {
  const keep: [number, number][] = [[0, 2]];
  const pixelsAt = walk(bytes, (marker, start, end) => {
    if (!isMetadata(marker)) keep.push([start, end]);
  });
  keep.push([pixelsAt, bytes.length]);
  const out = new Uint8Array(keep.reduce((n, [a, b]) => n + (b - a), 0));
  let at = 0;
  for (const [a, b] of keep) {
    out.set(bytes.subarray(a, b), at);
    at += b - a;
  }
  return out;
}

/** Whether a JPEG still carries any metadata segment. */
export function hasJpegMetadata(bytes: Uint8Array): boolean {
  let found = false;
  walk(bytes, (marker) => {
    if (isMetadata(marker)) found = true;
  });
  return found;
}
