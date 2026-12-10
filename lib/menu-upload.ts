// Reading a menu from a photo or PDF (P3b; spec 13 "In-app orders from the
// venue's menu": "staff upload a photo or PDF of their menu; the app reads the
// items and prices and staff check every one before it is published").
//
// Staff pick a photo or a PDF. A photo is shrunk like every venue photo and
// uploaded to the private menu-uploads bucket as <venue id>/<uuid>.jpg; a PDF
// goes up as it is, as <venue id>/<uuid>.pdf (Panos, 10 December). Those are
// names the bucket's insert policy accepts (menu_upload_own_file, in
// supabase/migrations/20261209140600_pay_menu_reads.sql). The bucket's own
// size limit decides what is too big: the app knows no size, and shows the
// server's refusal (a 413) as "That file is too big". read-menu returns
// draft items and saves nothing. The drafts live only on the screen until
// staff publish them, one by one, through save_menu_item; nothing shows to
// players before that. Prices are what read-menu read or staff typed, whole
// cents (parseEurosInput); the server decides whether they are allowed.
import * as Crypto from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';

import { describeFunctionError } from '@/lib/edge-functions';
import { t } from '@/lib/i18n';
import { formatEurosPlain, parseEurosInput } from '@/lib/money/format';
import { supabase } from '@/lib/supabase';
import { describeMediaError, saveMenuItem } from '@/lib/venue-media';

export const MENU_UPLOADS_BUCKET = 'menu-uploads';

/** A photo or a PDF. */
export type MenuFileKind = 'photo' | 'pdf';

/** A new upload's name: <venue id>/<uuid>.jpg (or .pdf), both lower case as the policy wants. */
export function menuUploadPath(venueId: string, ext: 'jpg' | 'pdf' = 'jpg'): string {
  return `${venueId.toLowerCase()}/${Crypto.randomUUID().toLowerCase()}.${ext}`;
}

/** A picked PDF: its address in the cache and its own name ("Bar menu.pdf"). */
export type PickedPdf = { uri: string; name: string };

/** Opens the system's file picker for one PDF, copied to the cache so it
 *  can be read straight away. A cancelled pick is null. */
export async function pickMenuPdf(): Promise<PickedPdf | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
  if (result.canceled || !result.assets?.[0]) return null;
  const { uri, name } = result.assets[0];
  return { uri, name };
}

/** One item read from the menu, as staff edit it on the screen. */
export type MenuDraft = {
  /** On the screen only. */
  key: string;
  name: string;
  category: string;
  /** What staff see and type, in euros: "3.50". */
  priceText: string;
  isAlcohol: boolean;
};

/** What read-menu answers. */
type ReadMenuAnswer = {
  drafts: { name: string; category: string; priceCents: number }[];
  readsToday: number;
  limit: number;
};

export type ReadOutcome = { drafts: MenuDraft[]; error: null } | { drafts: null; error: string };

let draftCount = 0;
function nextKey(): string {
  draftCount += 1;
  return String(draftCount);
}

/** An empty draft: Add an item. */
export function emptyDraft(): MenuDraft {
  return { key: nextKey(), name: '', category: '', priceText: '', isAlcohol: false };
}

/** Uploads the photo, asks read-menu for its items and returns them as drafts. */
export function readMenuPhoto(venueId: string, uri: string): Promise<ReadOutcome> {
  return readMenu(venueId, uri, 'photo');
}

/** Uploads the PDF, asks read-menu for its items and returns them as drafts. */
export function readMenuPdf(venueId: string, uri: string): Promise<ReadOutcome> {
  return readMenu(venueId, uri, 'pdf');
}

/** Whether storage refused the upload as bigger than the bucket allows. */
function isTooBig(error: { status?: unknown; statusCode?: unknown }): boolean {
  return error.statusCode === '413' || error.status === 413;
}

async function readMenu(venueId: string, uri: string, kind: MenuFileKind): Promise<ReadOutcome> {
  const path = menuUploadPath(venueId, kind === 'pdf' ? 'pdf' : 'jpg');
  try {
    const bytes = await new File(uri).arrayBuffer();
    const { error } = await supabase.storage
      .from(MENU_UPLOADS_BUCKET)
      .upload(path, bytes, { contentType: kind === 'pdf' ? 'application/pdf' : 'image/jpeg', upsert: false });
    if (error) {
      // The photo path is unchanged (Panos, 10 December): only a PDF says "too big".
      const code = kind === 'pdf' && isTooBig(error) ? 'too_big' : 'upload_failed';
      return { drafts: null, error: describeReadError(code, kind) };
    }
  } catch {
    return { drafts: null, error: describeReadError('upload_failed', kind) };
  }
  try {
    const { data, error } = await supabase.functions.invoke<ReadMenuAnswer>('read-menu', { body: { venueId, path } });
    if (error || !data) return { drafts: null, error: describeReadError(error ? await describeFunctionError(error) : '', kind) };
    return {
      drafts: data.drafts.map((d) => ({
        key: nextKey(),
        name: d.name,
        category: d.category ?? '',
        priceText: formatEurosPlain(d.priceCents),
        isAlcohol: false,
      })),
      error: null,
    };
  } catch {
    return { drafts: null, error: describeReadError('menu_read_failed', kind) };
  }
}

/** read-menu's refusals in words (venueSetup.menuRead.errors). */
const READ_ERRORS: Record<string, string> = {
  menu_read_limit: 'limit',
  menu_read_failed: 'failed',
  upload_failed: 'upload',
  not_your_file: 'upload',
  invalid_request: 'upload',
};

/** The PDF's own words where a photo's would say "photo". */
const PDF_READ_ERRORS: Record<string, string> = {
  failed: 'failedPdf',
  upload: 'uploadPdf',
};

export function describeReadError(code: string, kind: MenuFileKind = 'photo'): string {
  if (code === 'too_big') return t('venueSetup.menuRead.errors.tooBig');
  const key = READ_ERRORS[code];
  if (!key) return describeMediaError(code);
  return t(`venueSetup.menuRead.errors.${kind === 'pdf' ? (PDF_READ_ERRORS[key] ?? key) : key}`);
}

export type PublishOutcome = {
  /** How many were saved in this run. */
  published: number;
  /** The drafts still on the screen: the refused one first, then the rest. */
  left: MenuDraft[];
  /** The server's refusal of left[0], in words; null when all were saved. */
  error: string | null;
};

/** Publishes the drafts one by one through save_menu_item, in order. Each
 *  saved draft leaves the list; the first refusal stops the run, so the
 *  saved ones stay saved and are never sent twice. A price that isn't an
 *  amount stops it too, before anything is sent for that draft. */
export async function publishDrafts(venueId: string, drafts: MenuDraft[]): Promise<PublishOutcome> {
  for (let i = 0; i < drafts.length; i++) {
    const draft = drafts[i];
    const priceCents = parseEurosInput(draft.priceText);
    if (priceCents === null) {
      return { published: i, left: drafts.slice(i), error: describeMediaError('invalid_price') };
    }
    let refusal: string | null;
    try {
      const { error } = await saveMenuItem(venueId, null, {
        name: draft.name,
        category: draft.category,
        description: '',
        priceCents,
        isPostMatchOffer: false,
        offerPriceCents: null,
        offerText: '',
        availableFrom: null,
        availableTo: null,
        availableWeekdays: null,
        dietaryTags: [],
        active: true,
        isAlcohol: draft.isAlcohol,
      });
      refusal = error ? error.message : null;
    } catch {
      refusal = 'unknown';
    }
    if (refusal) return { published: i, left: drafts.slice(i), error: describeMediaError(refusal) };
  }
  return { published: drafts.length, left: [], error: null };
}
