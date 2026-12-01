// scripts/release/demo-venue.mjs (spec 13 "Demo venue"): creates or updates
// the one demo venue from Panos's arguments, with no defaults, and never
// prints the service role key.
import fs from 'node:fs';
import path from 'node:path';

import {
  DEMO_VENUE_USAGE,
  demoVenueRows,
  describeDemoVenue,
  euroCents,
  parseDemoVenueArgs,
  prepareDemoVenue,
  type DemoVenueArgs,
} from './demo-venue-args';

const KEY = 'sb_secret_THIS-MUST-NEVER-BE-PRINTED';

const full: DemoVenueArgs = {
  name: 'Futty Demo Ground',
  city: 'Nicosia',
  pitch: 'Pitch 1',
  size: '5-a-side',
  opens: '08:00',
  closes: '24:00',
  price: '40.00',
  'review-email': 'review@futty.app',
};

describe('parseDemoVenueArgs', () => {
  it('takes every argument as given, the price in cents', () => {
    expect(parseDemoVenueArgs(full)).toEqual({
      input: {
        name: 'Futty Demo Ground',
        city: 'Nicosia',
        pitch: 'Pitch 1',
        size: '5-a-side',
        opens: '08:00',
        closes: '24:00',
        priceCents: 4000,
        reviewEmail: 'review@futty.app',
      },
    });
  });

  it.each(Object.keys(full))('refuses a missing --%s: there are no defaults', (key) => {
    const args = { ...full, [key]: undefined };
    const result = parseDemoVenueArgs(args);
    expect(result).toEqual({ error: expect.stringContaining(`--${key}`) });
  });

  it('refuses blank arguments and lists every missing one', () => {
    const result = parseDemoVenueArgs({ name: '  ' });
    expect('error' in result && result.error).toContain('Missing --name, --city, --pitch, --size, --opens, --closes, --price, --review-email.');
    expect('error' in result && result.error).toContain(DEMO_VENUE_USAGE);
  });

  it.each([
    [{ size: '8-a-side' }, '--size'],
    [{ opens: '8:00' }, '--opens'],
    [{ opens: '08:15' }, 'half hour'],
    [{ closes: '24:30' }, 'HH:MM'],
    [{ opens: '20:00', closes: '20:00' }, 'after --opens'],
    [{ price: '0' }, '--price'],
    [{ price: '40,00' }, '--price'],
    [{ price: '40.005' }, '--price'],
    [{ price: '-5' }, '--price'],
    [{ 'review-email': 'review' }, '--review-email'],
  ])('refuses %j', (bad, says) => {
    const result = parseDemoVenueArgs({ ...full, ...bad });
    expect('error' in result && result.error).toContain(says);
  });
});

describe('euroCents', () => {
  it('reads euros to cents exactly, with no floating point', () => {
    expect(euroCents('40')).toBe(4000);
    expect(euroCents('40.5')).toBe(4050);
    expect(euroCents('0.10')).toBe(10);
    expect(euroCents('60.07')).toBe(6007);
    expect(euroCents('1.1.1')).toBeNull();
  });
});

describe('demoVenueRows', () => {
  it('a live demo venue with no owner, its one pitch, its hours every day and its price', () => {
    const input = (parseDemoVenueArgs(full) as { input: never }).input;
    const rows = demoVenueRows(input, 'v1');
    expect(rows.venue).toEqual({ name: 'Futty Demo Ground', city: 'Nicosia', is_live: true, is_demo: true, owner_profile_id: null });
    expect(rows.pitch).toEqual({ venue_id: 'v1', name: 'Pitch 1', size: '5-a-side', formats: ['5-a-side'], is_open: true, sort_order: 1 });
    expect(rows.hours).toHaveLength(7);
    expect(rows.hours[0]).toEqual({ venue_id: 'v1', weekday: 1, opens: '08:00', closes: '24:00' });
    expect(rows.price).toEqual({ venue_id: 'v1', format: '5-a-side', price_cents: 4000 });
  });
});

describe('describeDemoVenue', () => {
  it('says what it did and gives the App Review notes, with the venue name', () => {
    const input = (parseDemoVenueArgs(full) as { input: never }).input;
    const lines = describeDemoVenue(input, 'v1', true);
    expect(lines[0]).toBe('Created the demo venue Futty Demo Ground (v1), Nicosia: Pitch 1, 5-a-side, 08:00-24:00 every day, €40.00.');
    expect(lines[2]).toBe(
      'App Review notes: "Sign in with the demo account. The venue named Futty Demo Ground is a demo venue: ' +
        'you can complete a booking with Pay at venue; no payment is taken."',
    );
  });
});

describe('prepareDemoVenue: the key is never printed', () => {
  const env = { SUPABASE_SERVICE_ROLE_KEY: KEY };

  it('needs the key from the environment', () => {
    expect(prepareDemoVenue(full, {})).toEqual({ error: 'Set SUPABASE_SERVICE_ROLE_KEY.', exitCode: 2 });
  });

  it('refuses a remote URL without --allow-remote', () => {
    const result = prepareDemoVenue(full, { ...env, SUPABASE_URL: 'https://abc.supabase.co' });
    expect(result).toEqual({ error: expect.stringContaining('Pass --allow-remote'), exitCode: 2 });
    expect(prepareDemoVenue({ ...full, 'allow-remote': true }, { ...env, SUPABASE_URL: 'https://abc.supabase.co' })).toMatchObject({
      url: 'https://abc.supabase.co',
    });
  });

  it('refuses missing arguments, exit code 2', () => {
    expect(prepareDemoVenue({ name: 'X' }, env)).toEqual({ error: expect.stringContaining('Missing --city'), exitCode: 2 });
  });

  it('no message the script prints holds the key', () => {
    const messages = [
      prepareDemoVenue({}, env),
      prepareDemoVenue(full, { ...env, SUPABASE_URL: 'https://abc.supabase.co' }),
      prepareDemoVenue({ ...full, size: 'x' }, env),
    ].map((r) => ('error' in r ? r.error : ''));
    const input = (parseDemoVenueArgs(full) as { input: never }).input;
    messages.push(...describeDemoVenue(input, 'v1', false));
    for (const m of messages) expect(m).not.toContain(KEY);
  });

  it('the script passes the key only to the Supabase client, never to console', () => {
    const source = fs.readFileSync(path.join(__dirname, 'demo-venue.mjs'), 'utf8');
    const printed = [...source.matchAll(/console\.\w+\(([^;]*)\);/g)].map((m) => m[1]);
    expect(printed.length).toBeGreaterThan(0);
    for (const call of printed) {
      expect(call).not.toMatch(/\bkey\b|SERVICE_ROLE|prepared\b(?!\.error)/);
    }
  });
});
