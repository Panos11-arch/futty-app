// A6: exports a share card as a 1080 x 1920 PNG (Instagram story size,
// 05-product section 6), writes it to the cache with expo-file-system and
// opens the share sheet with expo-sharing. Same shape as lib/revenue-export.ts.
// A6b: in two steps, so a card in a sheet is written while the sheet is up:
// writeCardPng, then shareCardFile. shareCardPng does both at once.
//
// Share cards (Panos, 11 December): the PNG is captured with
// react-native-view-shot (as lib/dream-team-share.ts does) from the card's
// hidden full-size copy, never from the preview. The old <Svg>.toDataURL
// with 1080 x 1920 made the canvas that big on iPhone but drew the 128-point
// preview at its own size, in the top-left corner of an empty story.
//
// The full-size copy is storyPoints() wide and tall: exactly 1080 x 1920
// pixels on this phone. view-shot takes its size in points on iOS (it draws at
// the phone's scale) and in pixels on Android, so captureSize() gives each
// what makes 1080 x 1920.
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { PixelRatio, Platform, type View } from 'react-native';
import { captureRef } from 'react-native-view-shot';

import { t } from '@/lib/i18n';

export const STORY_SIZE = { width: 1080, height: 1920 } as const;

/** The full-size copy's size in points: 1080 x 1920 pixels on this phone. */
export function storyPoints(): { width: number; height: number } {
  const ratio = PixelRatio.get();
  return { width: STORY_SIZE.width / ratio, height: STORY_SIZE.height / ratio };
}

/** The size to ask view-shot for: points on iOS, pixels on Android. */
export function captureSize(): { width: number; height: number } {
  return Platform.OS === 'ios' ? storyPoints() : { ...STORY_SIZE };
}

/** The view a card is captured from: its hidden full-size copy. */
export type CardView = View;

export type ShareCardResult = { status: 'shared' } | { status: 'error'; message: string };
export type CardFileResult = { status: 'ready'; uri: string } | { status: 'error'; message: string };

/** N4b-5a: read when shown, in the language shown then. */
export const shareCardFailed = (): string => t('match.share.failed');
export const sharingUnavailable = (): string => t('match.share.unavailable');

async function pngBase64(card: CardView): Promise<string> {
  const base64 = await captureRef(card, { format: 'png', quality: 1, result: 'base64', ...captureSize() });
  if (!base64) throw new Error('empty');
  return base64;
}

/** Captures the card's full-size copy at story size and writes it to the cache. */
export async function writeCardPng(card: CardView | null, fileName: string): Promise<CardFileResult> {
  try {
    if (!(await Sharing.isAvailableAsync())) return { status: 'error', message: sharingUnavailable() };
    if (!card) return { status: 'error', message: shareCardFailed() };
    const base64 = await pngBase64(card);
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

export async function shareCardPng(card: CardView | null, fileName: string, dialogTitle: string): Promise<ShareCardResult> {
  const file = await writeCardPng(card, fileName);
  if (file.status === 'error') return file;
  return shareCardFile(file.uri, dialogTitle);
}
