// The release steps Panos runs before each App Store submission (P7,
// docs/release-checklist.md). No file or network access here (run.mjs does
// that), so all of it is tested.
//
//   demo-account      creates App Review's demo account, or resets its
//                     password; the password comes only from
//                     FUTTY_DEMO_PASSWORD, never from the repo
//   unlive-unsigned   switches is_live off for every venue without signed_at
//                     (public.release_unlive_unsigned)
//   check             public.release_check: no unsigned venue live, the demo
//                     account exists and gets checkout's quote at a signed
//                     venue. Exits 1 when anything is wrong.
//   demo-posts        S7b: a few posts on the demo account and a test report,
//                     so App Review can test posting, reporting and blocking.
//                     Only while posts are on; never deletes anything.

export const DEMO_EMAIL = 'review@futty.app';
export const DEMO_USERNAME = 'futty_review';
export const DEMO_FULL_NAME = 'App Review';

export const COMMANDS = ['demo-account', 'unlive-unsigned', 'check', 'demo-posts'] as const;
export type Command = (typeof COMMANDS)[number];

export function parseCommand(value: string | undefined): Command | null {
  return (COMMANDS as readonly string[]).includes(value ?? '') ? (value as Command) : null;
}

/** Supabase Auth's own minimum is 6; App Review's account gets a long one. */
export const DEMO_PASSWORD_MIN_LENGTH = 12;

/** The demo password from the environment, or why it can't be used. */
export function readDemoPassword(env: Record<string, string | undefined>): { password: string } | { error: string } {
  const password = env.FUTTY_DEMO_PASSWORD;
  if (!password) return { error: 'Set FUTTY_DEMO_PASSWORD to the demo account password (it is never stored in the repo).' };
  if (password.length < DEMO_PASSWORD_MIN_LENGTH) {
    return { error: `FUTTY_DEMO_PASSWORD must be at least ${DEMO_PASSWORD_MIN_LENGTH} characters.` };
  }
  return { password };
}

/** The local Supabase stack; anything else is production and needs --allow-remote. */
// (As in scripts/import-venues; Node can't run release.ts with an import of it
// that tsc also accepts, so it is repeated here.)
export function isLocalUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

/** The auth admin call that makes the demo account: confirmed email, a username so it skips choose-username. */
export function demoUserAttributes(password: string) {
  return {
    email: DEMO_EMAIL,
    password,
    email_confirm: true,
    user_metadata: { username: DEMO_USERNAME, full_name: DEMO_FULL_NAME },
  };
}

export type ReleaseProblem =
  | { problem: 'unsigned_venue_live'; venue_id: string; name: string }
  | { problem: 'no_signed_venue' }
  | { problem: 'demo_account_missing'; email: string }
  | { problem: 'demo_cannot_quote'; email: string }
  // Spec 13 "Demo venue" (1 December): the demo account and the demo venue.
  | { problem: 'demo_cannot_see_demo_venue'; venue_id: string; email: string }
  | { problem: 'demo_cannot_quote_demo_venue'; venue_id: string; email: string }
  | { problem: 'demo_venue_not_pay_at_venue'; venue_id: string; email: string };

/** release_check's demo venue: checked, with Pay at venue as its only way to pay. */
export type ReleaseDemoVenue = { venue_id: string; ways: string[] } | null;

export type ReleaseCheck = {
  ok: boolean;
  problems: ReleaseProblem[];
  quote: Record<string, unknown> | null;
  demo?: ReleaseDemoVenue;
};

function describeProblem(p: ReleaseProblem): string {
  switch (p.problem) {
    case 'unsigned_venue_live':
      return `Live but not signed: ${p.name} (${p.venue_id}). Run unlive-unsigned, or set its signed_at.`;
    case 'no_signed_venue':
      return 'No signed venue and no demo venue is live, so nothing can be booked. Run demo-venue.mjs.';
    case 'demo_account_missing':
      return `No demo account ${p.email}. Run demo-account.`;
    case 'demo_cannot_quote':
      return `${p.email} got no checkout quote at any signed venue in the next 7 days (no free slot or no price).`;
    case 'demo_cannot_see_demo_venue':
      return `${p.email} can't see the demo venue (${p.venue_id}). Set its app_review with demo-venue.mjs.`;
    case 'demo_cannot_quote_demo_venue':
      return `${p.email} got no checkout quote at the demo venue (${p.venue_id}) in the next 7 days (no free slot or no price).`;
    case 'demo_venue_not_pay_at_venue':
      return `The demo venue (${p.venue_id}) doesn't offer Pay at venue as the only way to pay.`;
  }
}

/** release_check's answer as lines for the terminal. */
export function describeCheck(check: ReleaseCheck): string[] {
  if (check.ok) {
    const q = check.quote ?? {};
    const ready = `Ready: the demo account gets a quote at venue ${q.venue_id} on ${q.day} at ${q.start_time}.`;
    return check.demo ? [ready, `The demo venue ${check.demo.venue_id} offers Pay at venue only.`] : [ready];
  }
  return check.problems.map(describeProblem);
}

// ---- demo-posts (S7b) -----------------------------------------------------------------

/** A second login whose post the demo account reports and can block. Its
 *  password is random and never stored: nobody signs in as it. */
export const DEMO_FRIEND_EMAIL = 'review-friend@futty.app';
export const DEMO_FRIEND_USERNAME = 'futty_review_friend';

/** Posting needs a known age; set only where none is set yet (an adult). */
export const DEMO_DATE_OF_BIRTH = '1990-01-01';

export type DemoPost = { author: 'demo' | 'friend'; body: string; audience: 'everyone' };

export const DEMO_POSTS: DemoPost[] = [
  { author: 'demo', body: 'Who is up for 5-a-side on Thursday evening?', audience: 'everyone' },
  { author: 'demo', body: 'Great game last night. Same time next week?', audience: 'everyone' },
  { author: 'friend', body: 'Looking for a keeper for Sunday morning.', audience: 'everyone' },
];

/** The test report the demo account files on the friend's post. */
export const DEMO_REPORT_REASON = 'Spam';

/** The demo posts not made yet (matched by their text). Nothing is ever deleted. */
export function demoPostsToCreate(existingBodies: string[]): DemoPost[] {
  const have = new Set(existingBodies);
  return DEMO_POSTS.filter((p) => !have.has(p.body));
}

export function demoFriendAttributes(password: string) {
  return {
    email: DEMO_FRIEND_EMAIL,
    password,
    email_confirm: true,
    user_metadata: { username: DEMO_FRIEND_USERNAME, full_name: 'Futty Team' },
  };
}

export function describeDemoPostsError(code: string): string {
  switch (code) {
    case 'posts_disabled':
      return 'Posts are off. Turn them on first: update public.app_rules set posts_enabled = true;';
    case 'daily_limit':
      return 'The daily post limit is reached for a demo account. Run it again tomorrow.';
    case 'demo_account_missing':
      return `No demo account ${DEMO_EMAIL}. Run demo-account first.`;
    default:
      return `demo-posts failed: ${code}`;
  }
}
