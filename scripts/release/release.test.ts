import {
  DEMO_DATE_OF_BIRTH,
  DEMO_EMAIL,
  DEMO_FRIEND_EMAIL,
  DEMO_FRIEND_USERNAME,
  DEMO_POSTS,
  DEMO_REPORT_REASON,
  DEMO_USERNAME,
  demoFriendAttributes,
  demoPostsToCreate,
  describeDemoPostsError,
  demoUserAttributes,
  describeCheck,
  isLocalUrl,
  parseCommand,
  readDemoPassword,
} from './release';
import { USERNAME_PATTERN } from '@/lib/username';

describe('release steps', () => {
  it('knows its four commands and nothing else', () => {
    expect(parseCommand('demo-account')).toBe('demo-account');
    expect(parseCommand('demo-posts')).toBe('demo-posts');
    expect(parseCommand('unlive-unsigned')).toBe('unlive-unsigned');
    expect(parseCommand('check')).toBe('check');
    expect(parseCommand('setup_app_review')).toBeNull();
    expect(parseCommand(undefined)).toBeNull();
  });

  it('takes the demo password only from FUTTY_DEMO_PASSWORD', () => {
    expect(readDemoPassword({})).toEqual({ error: expect.stringContaining('FUTTY_DEMO_PASSWORD') });
    expect(readDemoPassword({ FUTTY_DEMO_PASSWORD: '' })).toHaveProperty('error');
    expect(readDemoPassword({ FUTTY_DEMO_PASSWORD: 'short-pass1' })).toEqual({
      error: 'FUTTY_DEMO_PASSWORD must be at least 12 characters.',
    });
    expect(readDemoPassword({ FUTTY_DEMO_PASSWORD: 'a-long-enough-one' })).toEqual({ password: 'a-long-enough-one' });
  });

  it('makes review@futty.app confirmed, with a valid username so it skips choose-username', () => {
    const attributes = demoUserAttributes('a-long-enough-one');
    expect(attributes).toEqual({
      email: 'review@futty.app',
      password: 'a-long-enough-one',
      email_confirm: true,
      user_metadata: { username: DEMO_USERNAME, full_name: 'App Review' },
    });
    expect(DEMO_EMAIL).toBe('review@futty.app');
    expect(USERNAME_PATTERN.test(DEMO_USERNAME)).toBe(true);
  });

  it('runs against production only when told to', () => {
    expect(isLocalUrl('http://127.0.0.1:54321')).toBe(true);
    expect(isLocalUrl('https://abcd.supabase.co')).toBe(false);
  });

  it('describes release_check: ready, or every problem', () => {
    expect(
      describeCheck({
        ok: true,
        problems: [],
        quote: { venue_id: 'v1', day: '2026-11-20', start_time: '18:00:00' },
      }),
    ).toEqual(['Ready: the demo account gets a quote at venue v1 on 2026-11-20 at 18:00:00.']);

    expect(
      describeCheck({
        ok: false,
        quote: null,
        problems: [
          { problem: 'unsigned_venue_live', venue_id: 'v2', name: 'Nuevo Campo' },
          { problem: 'no_signed_venue' },
          { problem: 'demo_account_missing', email: DEMO_EMAIL },
          { problem: 'demo_cannot_quote', email: DEMO_EMAIL },
        ],
      }),
    ).toEqual([
      'Live but not signed: Nuevo Campo (v2). Run unlive-unsigned, or set its signed_at.',
      'No signed venue and no demo venue is live, so nothing can be booked. Run demo-venue.mjs.',
      'No demo account review@futty.app. Run demo-account.',
      'review@futty.app got no checkout quote at any signed venue in the next 7 days (no free slot or no price).',
    ]);
  });
});

describe('demo-posts (S7b: App Review tests posting, reporting and blocking)', () => {
  it('three posts: two by the demo account, one by the review friend for it to report', () => {
    expect(DEMO_POSTS.map((p) => p.author)).toEqual(['demo', 'demo', 'friend']);
    for (const p of DEMO_POSTS) {
      expect(p.body.length).toBeGreaterThan(0);
      expect(p.body.length).toBeLessThanOrEqual(1000);
      expect(p.audience).toBe('everyone');
    }
    expect(DEMO_REPORT_REASON).toBe('Spam');
  });

  it('never deletes: only the posts not made yet are made', () => {
    expect(demoPostsToCreate([])).toEqual(DEMO_POSTS);
    expect(demoPostsToCreate([DEMO_POSTS[0].body])).toEqual(DEMO_POSTS.slice(1));
    expect(demoPostsToCreate(DEMO_POSTS.map((p) => p.body))).toEqual([]);
  });

  it('the review friend: an e2e-free futty.app login with a valid username and no usable password from the repo', () => {
    expect(DEMO_FRIEND_EMAIL).toBe('review-friend@futty.app');
    expect(DEMO_FRIEND_USERNAME).toMatch(USERNAME_PATTERN);
    const a = demoFriendAttributes('x'.repeat(40));
    expect(a).toEqual({
      email: DEMO_FRIEND_EMAIL,
      password: 'x'.repeat(40),
      email_confirm: true,
      user_metadata: { username: DEMO_FRIEND_USERNAME, full_name: 'Futty Team' },
    });
  });

  it('an adult date of birth, set only where none is set yet', () => {
    expect(DEMO_DATE_OF_BIRTH).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Number(DEMO_DATE_OF_BIRTH.slice(0, 4))).toBeLessThan(2000);
  });

  it('says what to do when the server refuses', () => {
    expect(describeDemoPostsError('posts_disabled')).toBe('Posts are off. Turn them on first: update public.app_rules set posts_enabled = true;');
    expect(describeDemoPostsError('daily_limit')).toBe('The daily post limit is reached for a demo account. Run it again tomorrow.');
    expect(describeDemoPostsError('demo_account_missing')).toBe(`No demo account ${DEMO_EMAIL}. Run demo-account first.`);
    expect(describeDemoPostsError('other')).toBe('demo-posts failed: other');
  });
});

// Spec 13 "Demo venue" (1 December): release_check with the demo venue.
describe('release check with the demo venue', () => {
  it('says the demo venue was checked with Pay at venue only', () => {
    expect(
      describeCheck({
        ok: true,
        problems: [],
        quote: { venue_id: 'd1', day: '2026-12-02', start_time: '18:00:00' },
        demo: { venue_id: 'd1', ways: ['pay_at_venue'] },
      }),
    ).toEqual([
      'Ready: the demo account gets a quote at venue d1 on 2026-12-02 at 18:00:00.',
      'The demo venue d1 offers Pay at venue only.',
    ]);
  });

  it('names each demo venue problem and what to do', () => {
    expect(
      describeCheck({
        ok: false,
        quote: null,
        problems: [
          { problem: 'no_signed_venue' },
          { problem: 'demo_cannot_see_demo_venue', venue_id: 'd1', email: 'review@futty.app' },
          { problem: 'demo_cannot_quote_demo_venue', venue_id: 'd1', email: 'review@futty.app' },
          { problem: 'demo_venue_not_pay_at_venue', venue_id: 'd1', email: 'review@futty.app' },
        ],
      }),
    ).toEqual([
      'No signed venue and no demo venue is live, so nothing can be booked. Run demo-venue.mjs.',
      "review@futty.app can't see the demo venue (d1). Set its app_review with demo-venue.mjs.",
      'review@futty.app got no checkout quote at the demo venue (d1) in the next 7 days (no free slot or no price).',
      "The demo venue (d1) doesn't offer Pay at venue as the only way to pay.",
    ]);
  });
});
