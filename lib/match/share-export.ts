// A6: exports a share card (a react-native-svg <Svg>) as a 1080 x 1920 PNG
// (Instagram story size, 05-product section 6), writes it to the cache with
// expo-file-system and opens the share sheet with expo-sharing. Same shape
// as lib/revenue-export.ts.
// A6b: in two steps, so a card in a sheet is written while the sheet is up
// and shared once it has closed (iOS can't show the share sheet over our
// Modal): writeCardPng, then shareCardFile. shareCardPng does both at once.
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { t } from '@/lib/i18n';

export const STORY_SIZE = { width: 1080, height: 1920 } as const;

/** The part of a react-native-svg <Svg> ref the export needs. */
export type CardSvg = { toDataURL: (callback: (base64: string) => void, options?: object) => void };

export type ShareCardResult = { status: 'shared' } | { status: 'error'; message: string };
export type CardFileResult = { status: 'ready'; uri: string } | { status: 'error'; message: string };

/** N4b-5a: read when shown, in the language shown then. */
export const shareCardFailed = (): string => t('match.share.failed');
export const sharingUnavailable = (): string => t('match.share.unavailable');

function pngBase64(svg: CardSvg): Promise<string> {
  return new Promise((resolve, reject) => {
    try {
      svg.toDataURL((base64) => (base64 ? resolve(base64) : reject(new Error('empty'))), { ...STORY_SIZE });
    } catch (e) {
      reject(e);
    }
  });
}

/** Draws the card at story size and writes it to the cache. */
export async function writeCardPng(svg: CardSvg, fileName: string): Promise<CardFileResult> {
  try {
    if (!(await Sharing.isAvailableAsync())) return { status: 'error', message: sharingUnavailable() };
    const base64 = await pngBase64(svg);
    const file = new File(Paths.cache, fileName);
    file.create({ overwrite: true });
    file.write(base64, { encoding: 'base64' });
    return { status: 'ready', uri: file.uri };
  } catch {
    return { status: 'error', message: shareCardFailed() };
  }
}

/** Opens the phone's share sheet (Instagram, WhatsApp, save…) with a written card. */
export async function shareCardFile(uri: string, dialogTitle: string): Promise<ShareCardResult> {
  try {
    await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle });
    return { status: 'shared' };
  } catch {
    return { status: 'error', message: shareCardFailed() };
  }
}

export async function shareCardPng(svg: CardSvg, fileName: string, dialogTitle: string): Promise<ShareCardResult> {
  const file = await writeCardPng(svg, fileName);
  if (file.status === 'error') return file;
  return shareCardFile(file.uri, dialogTitle);
}
