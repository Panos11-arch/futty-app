#!/usr/bin/env node
// Creates or updates the one demo venue (spec 13 "Demo venue";
// docs/release-checklist.md) and marks the App Review account. See
// demo-venue-args.ts. Needs Node 24 (it runs demo-venue-args.ts directly).
//
//   node scripts/release/demo-venue.mjs --name <name> --city <city> --pitch <pitch name> \
//     --size <5-a-side|...> --opens <HH:MM> --closes <HH:MM> --price <euros> \
//     --review-email <email> [--allow-remote]
//
// Every argument is required: there are no default names, hours or amounts.
// Uses SUPABASE_URL (default the local stack) and SUPABASE_SERVICE_ROLE_KEY
// from the environment; the key is never printed. A URL that isn't local is
// refused unless --allow-remote is given: only Panos runs this against
// production. Nothing is deleted: a pitch from an earlier run is closed.
import { parseArgs } from 'node:util';

import { createClient } from '@supabase/supabase-js';

import { demoVenueRows, describeDemoVenue, prepareDemoVenue } from './demo-venue-args.ts';

const text = { type: 'string' };
const { values: args } = parseArgs({
  options: {
    name: text,
    city: text,
    pitch: text,
    size: text,
    opens: text,
    closes: text,
    price: text,
    'review-email': text,
    'allow-remote': { type: 'boolean', default: false },
  },
});

const prepared = prepareDemoVenue(args, process.env);
if ('error' in prepared) {
  console.error(prepared.error);
  process.exit(prepared.exitCode);
}
const { input } = prepared;
const supabase = createClient(prepared.url, prepared.key, { auth: { persistSession: false, autoRefreshToken: false } });

function check(result, what) {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data;
}

// The App Review account must exist first (run.mjs demo-account).
const profile = check(
  await supabase.from('profiles').select('id').ilike('email', input.reviewEmail).maybeSingle(),
  `finding ${input.reviewEmail}`,
);
if (!profile) {
  console.error(`No account ${input.reviewEmail}. Create it first (node scripts/release/run.mjs demo-account).`);
  process.exit(1);
}

// The one demo venue: updated if there is one, made otherwise.
const existing = check(await supabase.from('venues').select('id').eq('is_demo', true).maybeSingle(), 'finding the demo venue');
let venueId = existing?.id;
const rowsFor = (id) => demoVenueRows(input, id);
if (venueId) {
  check(await supabase.from('venues').update(rowsFor(venueId).venue).eq('id', venueId), 'updating the demo venue');
} else {
  const made = check(await supabase.from('venues').insert(rowsFor(null).venue).select('id').single(), 'making the demo venue');
  venueId = made.id;
}
const rows = rowsFor(venueId);

check(await supabase.from('pitches').upsert(rows.pitch, { onConflict: 'venue_id,name' }), 'writing its pitch');
check(
  await supabase.from('pitches').update({ is_open: false }).eq('venue_id', venueId).neq('name', rows.pitch.name),
  'closing its other pitches',
);
check(await supabase.from('opening_hours').upsert(rows.hours, { onConflict: 'venue_id,weekday' }), 'writing its hours');
check(await supabase.from('price_rules').upsert(rows.price, { onConflict: 'venue_id,format' }), 'writing its price');
check(await supabase.from('profiles').update({ app_review: true }).eq('id', profile.id), 'marking the App Review account');

for (const line of describeDemoVenue(input, venueId, !existing)) console.log(line);
