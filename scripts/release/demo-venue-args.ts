// The one demo venue (decided by Panos, 1 December; spec 13 "Demo venue";
// docs/release-checklist.md). demo-venue.mjs creates or updates it from the
// arguments Panos passes, and marks the App Review account (profiles.app_review)
// for an email he passes. There are no default names, hours or amounts: a
// missing argument is refused. No file or network access here (demo-venue.mjs
// does that), so all of it is tested. The service role key comes only from
// the environment and is never printed.

export const DEMO_VENUE_FORMATS = ['5-a-side', '6-a-side', '7-a-side', '9-a-side', '11-a-side'] as const;
export type DemoVenueFormat = (typeof DEMO_VENUE_FORMATS)[number];

export type DemoVenueInput = {
  name: string;
  city: string;
  pitch: string;
  size: DemoVenueFormat;
  /** Every day, Cyprus time: 'HH:MM', on the hour or half hour; closes may be 24:00. */
  opens: string;
  closes: string;
  /** The price shown for the pitch, in cents (from --price in euros, e.g. 40.00). */
  priceCents: number;
  reviewEmail: string;
};

export const DEMO_VENUE_USAGE =
  'Usage: node scripts/release/demo-venue.mjs --name <name> --city <city> --pitch <pitch name> ' +
  '--size <5-a-side|6-a-side|7-a-side|9-a-side|11-a-side> --opens <HH:MM> --closes <HH:MM> ' +
  '--price <euros, e.g. 40.00> --review-email <email> [--allow-remote]';

const REQUIRED = ['name', 'city', 'pitch', 'size', 'opens', 'closes', 'price', 'review-email'] as const;
export type DemoVenueArgs = Partial<Record<(typeof REQUIRED)[number], string>>;

/** 'HH:MM' in minutes after midnight, on the hour or half hour; null otherwise. */
function minutesOf(time: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(time);
  if (!m) return null;
  const minutes = Number(m[1]) * 60 + Number(m[2]);
  if (Number(m[2]) % 30 !== 0 || minutes > 24 * 60) return null;
  return minutes;
}

/** "40", "40.5" or "40.00" euros in cents, with no floating point; null otherwise. */
export function euroCents(value: string): number | null {
  const m = /^(\d{1,5})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
}

/** The arguments, checked: every one required, no defaults. */
export function parseDemoVenueArgs(args: DemoVenueArgs): { input: DemoVenueInput } | { error: string } {
  const missing = REQUIRED.filter((k) => !args[k]?.trim());
  if (missing.length > 0) return { error: `Missing ${missing.map((k) => `--${k}`).join(', ')}. ${DEMO_VENUE_USAGE}` };
  const a = Object.fromEntries(REQUIRED.map((k) => [k, args[k]!.trim()])) as Record<(typeof REQUIRED)[number], string>;

  if (!(DEMO_VENUE_FORMATS as readonly string[]).includes(a.size)) {
    return { error: `--size must be one of ${DEMO_VENUE_FORMATS.join(', ')}.` };
  }
  const opens = minutesOf(a.opens);
  const closes = minutesOf(a.closes);
  if (opens === null || closes === null) return { error: '--opens and --closes are HH:MM, on the hour or half hour.' };
  if (closes <= opens) return { error: '--closes must be after --opens.' };
  const priceCents = euroCents(a.price);
  if (priceCents === null || priceCents <= 0) return { error: '--price is the pitch price in euros, e.g. 40.00.' };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a['review-email'])) return { error: '--review-email must be an email address.' };

  return {
    input: {
      name: a.name,
      city: a.city,
      pitch: a.pitch,
      size: a.size as DemoVenueFormat,
      opens: a.opens,
      closes: a.closes,
      priceCents,
      reviewEmail: a['review-email'],
    },
  };
}

/** What to write: the venue (live, the demo, no owner), its one pitch, its
 *  hours every day and its price. */
export function demoVenueRows(input: DemoVenueInput, venueId: string) {
  return {
    venue: { name: input.name, city: input.city, is_live: true, is_demo: true, owner_profile_id: null },
    pitch: { venue_id: venueId, name: input.pitch, size: input.size, formats: [input.size], is_open: true, sort_order: 1 },
    hours: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ venue_id: venueId, weekday, opens: input.opens, closes: input.closes })),
    price: { venue_id: venueId, format: input.size, price_cents: input.priceCents },
  };
}

/** What the script says when it's done. Never the key. */
export function describeDemoVenue(input: DemoVenueInput, venueId: string, created: boolean): string[] {
  const euros = `€${Math.floor(input.priceCents / 100)}.${String(input.priceCents % 100).padStart(2, '0')}`;
  return [
    `${created ? 'Created' : 'Updated'} the demo venue ${input.name} (${venueId}), ${input.city}: ` +
      `${input.pitch}, ${input.size}, ${input.opens}-${input.closes} every day, ${euros}.`,
    `${input.reviewEmail} is the App Review account (profiles.app_review).`,
    'App Review notes: "Sign in with the demo account. The venue named ' +
      `${input.name} is a demo venue: you can complete a booking with Pay at venue; no payment is taken."`,
  ];
}

/** The local Supabase stack; anything else needs --allow-remote. */
export function isLocalUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

/** Before any network call: the environment and arguments, or the one line to
 *  print and the exit code. The key is read here and never put in a message. */
export function prepareDemoVenue(
  args: DemoVenueArgs & { 'allow-remote'?: boolean },
  env: Record<string, string | undefined>,
): { url: string; key: string; input: DemoVenueInput } | { error: string; exitCode: 2 } {
  const url = env.SUPABASE_URL ?? 'http://127.0.0.1:54321';
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return { error: 'Set SUPABASE_SERVICE_ROLE_KEY.', exitCode: 2 };
  if (!isLocalUrl(url) && !args['allow-remote']) {
    return { error: `Refusing to use ${url}: not local. Pass --allow-remote to run against it.`, exitCode: 2 };
  }
  const parsed = parseDemoVenueArgs(args);
  if ('error' in parsed) return { error: parsed.error, exitCode: 2 };
  return { url, key, input: parsed.input };
}
