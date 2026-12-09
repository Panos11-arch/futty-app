// read-menu (P3a; spec 13 "In-app orders from the venue's menu"): venue
// staff upload a menu photo or PDF to the private menu-uploads bucket; Claude
// reads it into draft items (name, category, price in cents) that are
// returned and never saved. The database checks the caller is that venue's
// staff, the file is in that venue's folder, and the day's limit
// (app_rules.menu_read_daily_limit, 10 by default).
import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import { createDbFake } from '../_shared/db-fake.ts';
import { type ModelRequest, readMenu } from './handler.ts';

const caller = { id: 's1' };
const path = 'v1/0b0f8c9e-8f5a-4b37-9a39-2f3c3f7b7a11.jpg';

function claudeSays(items: unknown, extra: Record<string, unknown> = {}) {
  return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ items }) }], ...extra };
}

function setup(answer: unknown = claudeSays([{ name: 'Toast', category: 'Food', price_cents: 350 }])) {
  const db = createDbFake();
  db.respond('start_menu_read', { reads_today: 3, limit: 10 });
  const requests: ModelRequest[] = [];
  const downloads: string[] = [];
  const deps = {
    db: db.db,
    download: (p: string) => {
      downloads.push(p);
      return Promise.resolve(new Uint8Array([1, 2, 3]));
    },
    model: (request: ModelRequest) => {
      requests.push(request);
      return Promise.resolve(answer);
    },
  };
  return { db, deps, requests, downloads };
}

Deno.test('staff: the photo goes to Claude, the drafts come back, nothing is saved', async () => {
  const { db, deps, requests, downloads } = setup();
  const result = await readMenu(deps, caller, { venueId: 'v1', path });
  deepStrictEqual(result, {
    status: 200,
    body: { drafts: [{ name: 'Toast', category: 'Food', priceCents: 350 }], readsToday: 3, limit: 10 },
  });
  deepStrictEqual(db.callsTo('start_menu_read')[0].args, { p_profile_id: 's1', p_venue_id: 'v1', p_path: path });
  deepStrictEqual(db.calls.map((c) => c.fn), ['start_menu_read'], 'the only database call: nothing saved');
  deepStrictEqual(downloads, [path]);
  const [image] = requests[0].messages[0].content as Array<Record<string, unknown>>;
  deepStrictEqual(image, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AQID' } });
  strictEqual((requests[0].output_config as { format: { type: string } }).format.type, 'json_schema', 'JSON as asked');
});

Deno.test('a PDF goes as a document; png and webp as their image types', async () => {
  for (const [ext, block] of [
    ['pdf', { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'AQID' } }],
    ['png', { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AQID' } }],
    ['webp', { type: 'image', source: { type: 'base64', media_type: 'image/webp', data: 'AQID' } }],
    ['jpeg', { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AQID' } }],
  ] as const) {
    const { deps, requests } = setup();
    await readMenu(deps, caller, { venueId: 'v1', path: path.replace('.jpg', `.${ext}`) });
    deepStrictEqual((requests[0].messages[0].content as unknown[])[0], block, ext);
  }
});

Deno.test('only drafts staff could save: a name of 1-60, a category up to 40, a whole price above 0', async () => {
  const { deps } = setup(claudeSays([
    { name: '  Freddo espresso ', category: ' Drinks ', price_cents: 300 },
    { name: '', category: 'Food', price_cents: 100 },
    { name: 'x'.repeat(61), category: 'Food', price_cents: 100 },
    { name: 'Long category', category: 'c'.repeat(41), price_cents: 100 },
    { name: 'Free', category: 'Food', price_cents: 0 },
    { name: 'Half cent', category: 'Food', price_cents: 1.5 },
    { name: 'Huge', category: 'Food', price_cents: 10_000_000 },
    { name: 'No category', category: '', price_cents: 250 },
    { name: 7, category: 'Food', price_cents: 100 },
    null,
  ]));
  const result = await readMenu(deps, caller, { venueId: 'v1', path });
  deepStrictEqual(result.body.drafts, [
    { name: 'Freddo espresso', category: 'Drinks', priceCents: 300 },
    { name: 'No category', category: '', priceCents: 250 },
  ]);
});

Deno.test('refused by the database: not staff, another venue\'s file, the 11th read of the day; Claude never asked', async () => {
  for (const [reason, status] of [['not_venue_staff', 403], ['not_your_file', 403], ['menu_read_limit', 429]] as const) {
    const { db, deps, requests, downloads } = setup();
    db.fail('start_menu_read', reason);
    deepStrictEqual(await readMenu(deps, caller, { venueId: 'v1', path }), { status, body: { error: reason } });
    strictEqual(requests.length, 0);
    strictEqual(downloads.length, 0);
  }
});

Deno.test('a bad body is refused before anything', async () => {
  for (const body of [{ path }, { venueId: 'v1' }, { venueId: 'v1', path: 7 }]) {
    const { db, deps } = setup();
    deepStrictEqual(await readMenu(deps, caller, body as never), { status: 400, body: { error: 'invalid_request' } });
    strictEqual(db.calls.length, 0);
  }
});

Deno.test('Claude declining, cut short or not answering JSON: menu_read_failed, nothing saved', async () => {
  for (const answer of [
    claudeSays([], { stop_reason: 'refusal' }),
    claudeSays([], { stop_reason: 'max_tokens' }),
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'not json' }] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: '{"menu": []}' }] },
    { stop_reason: 'end_turn', content: [] },
  ]) {
    const { db, deps } = setup(answer);
    deepStrictEqual(await readMenu(deps, caller, { venueId: 'v1', path }), { status: 502, body: { error: 'menu_read_failed' } });
    strictEqual(db.calls.length, 1);
  }
});

Deno.test('the file or Claude failing: menu_read_failed', async () => {
  const failingDownload = setup();
  failingDownload.deps.download = () => Promise.reject(new Error('gone'));
  deepStrictEqual(await readMenu(failingDownload.deps, caller, { venueId: 'v1', path }), {
    status: 502, body: { error: 'menu_read_failed' },
  });
  const failingModel = setup();
  failingModel.deps.model = () => Promise.reject(new Error('down'));
  deepStrictEqual(await readMenu(failingModel.deps, caller, { venueId: 'v1', path }), {
    status: 502, body: { error: 'menu_read_failed' },
  });
});

Deno.test('a database error that isn\'t a refusal is thrown', async () => {
  const { deps } = setup();
  const failing = { ...deps, db: { rpc: () => Promise.reject(new Error('network')) } };
  let thrown = false;
  try {
    await readMenu(failing, caller, { venueId: 'v1', path });
  } catch {
    thrown = true;
  }
  strictEqual(thrown, true);
});
