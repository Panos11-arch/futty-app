// P3a: Claude reads a venue's menu from a photo or PDF
// (docs/specs/13-payments-bookings.md, "In-app orders from the venue's menu").
//
// Staff upload the file to the private menu-uploads bucket
// (<venue id>/<uuid>.<jpg|jpeg|png|webp|pdf>; the storage policies let a
// venue's staff upload and read their own venue's files only). The database
// (start_menu_read, for the verified caller) checks he is staff of that
// venue, the file is in that venue's folder, and the venue has reads left
// today (app_rules.menu_read_daily_limit per Cyprus day, 10 by default; the
// 11th is refused with menu_read_limit), and counts the read. The file is
// sent to Claude, which answers the items as JSON; only drafts staff could
// save through save_menu_item are returned (a name of 1-60 characters, a
// category up to 40, a whole price above 0 in cents). Nothing is saved or
// shown to players: staff check each draft and publish it through the menu
// functions.
import { type Db, DbError, rpc } from '../_shared/db.ts';

/** The body sent to POST /v1/messages (without the model, added by index.ts). */
export type ModelRequest = {
  max_tokens: number;
  system: string;
  messages: Array<{ role: 'user'; content: unknown[] }>;
  output_config: Record<string, unknown>;
};

export type Deps = {
  db: Db;
  /** The file's bytes, read with the service role. */
  download: (path: string) => Promise<Uint8Array>;
  /** Claude's answer (the Messages API response body). */
  model: (request: ModelRequest) => Promise<unknown>;
};
export type Caller = { id: string };
export type Body = { venueId?: unknown; path?: unknown };
export type Result = { status: number; body: Record<string, unknown> };
export type Draft = { name: string; category: string; priceCents: number };

const ERROR_STATUS: Record<string, number> = { not_venue_staff: 403, not_your_file: 403, menu_read_limit: 429 };

const MEDIA: Record<string, { type: 'image' | 'document'; media_type: string }> = {
  jpg: { type: 'image', media_type: 'image/jpeg' },
  jpeg: { type: 'image', media_type: 'image/jpeg' },
  png: { type: 'image', media_type: 'image/png' },
  webp: { type: 'image', media_type: 'image/webp' },
  pdf: { type: 'document', media_type: 'application/pdf' },
};

const SYSTEM =
  'You read a sports venue\'s menu from a photo or PDF. List every item a customer can buy, as printed. ' +
  'For each: name (as written, at most 60 characters), category (the menu\'s own section heading, such as ' +
  'Drinks or Food, at most 40 characters, empty if none) and price_cents (the price in euro cents as a whole ' +
  'number: €3.50 is 350). Leave out anything without a price. Never invent an item or a price.';

const SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          category: { type: 'string' },
          price_cents: { type: 'integer' },
        },
        required: ['name', 'category', 'price_cents'],
        additionalProperties: false,
      },
    },
  },
  required: ['items'],
  additionalProperties: false,
};

class ReadFailed extends Error {}

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** A draft staff could save through save_menu_item, or null. */
function draft(item: unknown): Draft | null {
  if (typeof item !== 'object' || item === null) return null;
  const { name, category, price_cents: price } = item as Record<string, unknown>;
  if (typeof name !== 'string' || typeof category !== 'string') return null;
  const [n, c] = [name.trim(), category.trim()];
  if (n.length === 0 || n.length > 60 || c.length > 40) return null;
  if (typeof price !== 'number' || !Number.isInteger(price) || price <= 0 || price > 9_999_999) return null;
  return { name: n, category: c, priceCents: price };
}

function drafts(answer: unknown): Draft[] {
  const response = answer as { stop_reason?: string; content?: Array<{ type: string; text?: string }> };
  if (response?.stop_reason !== 'end_turn') throw new ReadFailed(`stop_reason ${response?.stop_reason}`);
  const text = response.content?.find((b) => b.type === 'text')?.text;
  if (!text) throw new ReadFailed('no text');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ReadFailed('not JSON');
  }
  const items = (parsed as { items?: unknown })?.items;
  if (!Array.isArray(items)) throw new ReadFailed('no items');
  return items.map(draft).filter((d): d is Draft => d !== null);
}

export async function readMenu(deps: Deps, caller: Caller, body: Body): Promise<Result> {
  if (typeof body.venueId !== 'string' || !body.venueId || typeof body.path !== 'string' || !body.path) {
    return { status: 400, body: { error: 'invalid_request' } };
  }
  let started: { reads_today: number; limit: number };
  try {
    started = await rpc(deps.db, 'start_menu_read', { p_profile_id: caller.id, p_venue_id: body.venueId, p_path: body.path });
  } catch (err) {
    if (!(err instanceof DbError)) throw err;
    return { status: ERROR_STATUS[err.message] ?? 409, body: { error: err.message } };
  }
  // The database accepted the path, so its extension is one of these.
  const media = MEDIA[body.path.slice(body.path.lastIndexOf('.') + 1).toLowerCase()];

  try {
    const data = base64(await deps.download(body.path));
    const answer = await deps.model({
      max_tokens: 16000,
      system: SYSTEM,
      messages: [{
        role: 'user',
        content: [
          { type: media.type, source: { type: 'base64', media_type: media.media_type, data } },
          { type: 'text', text: 'List the items on this menu.' },
        ],
      }],
      output_config: { format: { type: 'json_schema', schema: SCHEMA } },
    });
    return { status: 200, body: { drafts: drafts(answer), readsToday: started.reads_today, limit: started.limit } };
  } catch (err) {
    console.error('read-menu: reading the menu failed:', err);
    return { status: 502, body: { error: 'menu_read_failed' } };
  }
}
