// Real text widths for layout tests: reads the advance widths of the app's own
// font files (the .ttf each @expo-google-fonts family ships), so a test can
// check a label fits its space without a device. Kerning is left out, which
// only ever makes a line measure a little wider than it draws.
import fs from 'node:fs';
import path from 'node:path';

type Font = { unitsPerEm: number; advance: (codePoint: number) => number };

const cache = new Map<string, Font>();

/** The .ttf a loaded family name (Inter_500Medium, Lexend_700Bold) comes from. */
export function fontFile(family: string): string {
  const [name, weight] = family.split('_');
  const pkg = path.dirname(require.resolve(`@expo-google-fonts/${name.toLowerCase()}/package.json`));
  return path.join(pkg, weight, `${family}.ttf`);
}

function load(family: string): Font {
  const hit = cache.get(family);
  if (hit) return hit;
  const b = fs.readFileSync(fontFile(family));
  const tables: Record<string, number> = {};
  for (let i = 0; i < b.readUInt16BE(4); i++) {
    const o = 12 + i * 16;
    tables[b.toString('ascii', o, o + 4)] = b.readUInt32BE(o + 8);
  }
  const unitsPerEm = b.readUInt16BE(tables.head + 18);
  const metrics = b.readUInt16BE(tables.hhea + 34);
  // The Unicode BMP character map (format 4).
  const cmap = tables.cmap;
  let sub = -1;
  for (let i = 0; i < b.readUInt16BE(cmap + 2); i++) {
    const at = cmap + b.readUInt32BE(cmap + 8 + i * 8);
    if (b.readUInt16BE(at) === 4 && (sub < 0 || b.readUInt16BE(cmap + 4 + i * 8) === 3)) sub = at;
  }
  if (sub < 0) throw new Error(`${family}: no format 4 character map`);
  const segX2 = b.readUInt16BE(sub + 6);
  const ends = sub + 14;
  const starts = ends + segX2 + 2;
  const deltas = starts + segX2;
  const offsets = deltas + segX2;
  const glyph = (c: number) => {
    for (let i = 0; i < segX2 / 2; i++) {
      if (c > b.readUInt16BE(ends + i * 2)) continue;
      const start = b.readUInt16BE(starts + i * 2);
      if (c < start) return 0;
      const delta = b.readInt16BE(deltas + i * 2);
      const offset = b.readUInt16BE(offsets + i * 2);
      if (!offset) return (c + delta) & 0xffff;
      const g = b.readUInt16BE(offsets + i * 2 + offset + (c - start) * 2);
      return g ? (g + delta) & 0xffff : 0;
    }
    return 0;
  };
  const advance = (c: number) => b.readUInt16BE(tables.hmtx + 4 * Math.min(glyph(c), metrics - 1));
  const font = { unitsPerEm, advance };
  cache.set(family, font);
  return font;
}

/** How wide `text` draws, in points, in `family` at `fontSize`. */
export function textWidth(text: string, family: string, fontSize: number): number {
  const font = load(family);
  let units = 0;
  for (const ch of text) units += font.advance(ch.codePointAt(0)!);
  return (units / font.unitsPerEm) * fontSize;
}
