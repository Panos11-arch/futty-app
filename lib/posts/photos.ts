// S7b: photos on a post. Take photo or Choose photo, then each one is
// resized on the phone (1600 px on the long edge at most, JPEG), stripped of
// any metadata (lib/posts/jpeg.ts), and uploaded to the private post-photos
// bucket at pending/<own id>/. community-post checks each one and moves it
// to the post; the server refuses uploads from under-18s and anyone who may
// not post. Photos are shown only through signed links, which the storage
// policy grants to people who may see the post.
import * as Crypto from 'expo-crypto';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import {
  launchCameraAsync,
  launchImageLibraryAsync,
  requestCameraPermissionsAsync,
  requestMediaLibraryPermissionsAsync,
} from 'expo-image-picker';

import { stripJpegMetadata } from '@/lib/posts/jpeg';
import { supabase } from '@/lib/supabase';

export const POST_PHOTOS_BUCKET = 'post-photos';
export const PHOTO_LONG_EDGE = 1600;
const JPEG_QUALITY = 0.8;
const SIGNED_URL_SECONDS = 60 * 60;

export type PickedPhoto = { uri: string; width?: number; height?: number };
export type PickResult = { status: 'picked'; assets: PickedPhoto[] } | { status: 'denied' } | { status: 'cancelled' };

/** Opens the camera or the library. `remaining` is how many more the post can take. */
export async function pickPhotos(source: 'camera' | 'library', remaining: number): Promise<PickResult> {
  if (remaining <= 0) return { status: 'cancelled' };
  try {
    const permission =
      source === 'camera' ? await requestCameraPermissionsAsync() : await requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return { status: 'denied' };
    // exif: false, so the picker doesn't even hand the location to the app.
    const options = { mediaTypes: ['images' as const], quality: 1, exif: false };
    const result =
      source === 'camera'
        ? await launchCameraAsync(options)
        : await launchImageLibraryAsync({ ...options, allowsMultipleSelection: remaining > 1, selectionLimit: remaining });
    if (result.canceled || !result.assets?.length) return { status: 'cancelled' };
    return {
      status: 'picked',
      assets: result.assets.slice(0, remaining).map((a) => ({ uri: a.uri, width: a.width, height: a.height })),
    };
  } catch {
    return { status: 'cancelled' };
  }
}

/** How to resize so the long edge is 1600 px; null when it's already that small. */
export function resizeFor(width?: number, height?: number): { width: number } | { height: number } | null {
  if (!width || !height) return { width: PHOTO_LONG_EDGE };
  if (Math.max(width, height) <= PHOTO_LONG_EDGE) return null;
  return width >= height ? { width: PHOTO_LONG_EDGE } : { height: PHOTO_LONG_EDGE };
}

/** The photo as it will be uploaded: resized, a fresh JPEG, no metadata. */
export async function preparePhoto(photo: PickedPhoto): Promise<Uint8Array> {
  const context = ImageManipulator.manipulate(photo.uri);
  const size = resizeFor(photo.width, photo.height);
  if (size) context.resize(size);
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: JPEG_QUALITY });
  const bytes = new Uint8Array(await new File(saved.uri).arrayBuffer());
  return stripJpegMetadata(bytes);
}

export function pendingPhotoPath(userId: string): string {
  return `pending/${userId}/${Crypto.randomUUID().toLowerCase()}.jpg`;
}

export async function uploadPendingPhoto(
  userId: string,
  bytes: Uint8Array,
): Promise<{ path: string | null; error: string | null }> {
  try {
    // Stripped again here, so nothing reaches the server with metadata.
    const clean = stripJpegMetadata(bytes);
    const path = pendingPhotoPath(userId);
    const body = clean.buffer.slice(clean.byteOffset, clean.byteOffset + clean.byteLength) as ArrayBuffer;
    const { error } = await supabase.storage
      .from(POST_PHOTOS_BUCKET)
      .upload(path, body, { contentType: 'image/jpeg', upsert: false });
    return error ? { path: null, error: 'upload_failed' } : { path, error: null };
  } catch {
    return { path: null, error: 'upload_failed' };
  }
}

/** Signed links for a post's photos, in order; null where the server said no. */
export async function signedPhotoUrls(paths: string[]): Promise<(string | null)[]> {
  if (paths.length === 0) return [];
  try {
    const { data, error } = await supabase.storage.from(POST_PHOTOS_BUCKET).createSignedUrls(paths, SIGNED_URL_SECONDS);
    if (error || !data) return paths.map(() => null);
    const byPath = new Map(data.map((d) => [d.path, d.signedUrl ?? null]));
    return paths.map((p) => byPath.get(p) ?? null);
  } catch {
    return paths.map(() => null);
  }
}
