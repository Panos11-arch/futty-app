// Keeps the Maestro flows (.maestro, docs/testing/maestro.md) honest
// without a device:
// - every file is valid YAML with the app's id;
// - every id a flow taps or checks is a testID the app really has;
// - the words and amounts the flows expect are what the app shows for the
//   seeded booking (spec 13's €60 5-a-side, the booker paying for everyone).
import fs from 'node:fs';
import path from 'node:path';

import { loadAll } from 'js-yaml';

import { payLabel } from '@/components/booking/checkout-parts';
import { cancelledMessage, describeQuote, noticeUnderCancelledTitle } from '@/lib/booking-detail';
import type { CancellationQuote } from '@/lib/booking-actions';

import {
  E2E_ADMIN_EMAILS,
  E2E_LEAGUE,
  E2E_LEAGUE_RESULTS,
  E2E_INVITE_LINK_CODES,
  E2E_S20A_TEAM_NAMES,
  E2E_PRICE_CENTS,
  E2E_DEMO_VENUE,
  E2E_STAFF,
  E2E_STAFF_BOOKING,
  E2E_TEAMS,
  E2E_TOURNAMENTS,
  E2E_VENUE,
} from '../../scripts/e2e-seed/config';
import { e2eTournamentRows } from '../../scripts/e2e-seed/seed';
import { normaliseScope } from '@/lib/match/league-directory';
import { clashTime, clashTitle, counterClashSummary, type CounterClash } from '@/lib/venue-today';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/calendar', () => ({ addBookingToCalendar: jest.fn(), syncBookingInCalendar: jest.fn() }));
jest.mock('@/lib/auth-storage', () => ({ authStorage: undefined }));

const root = path.join(__dirname, '..', '..');
const maestroDir = path.join(root, '.maestro');

function filesUnder(dir: string, test: (f: string) => boolean): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? (e.name === 'node_modules' ? [] : filesUnder(p, test)) : test(p) ? [p] : [];
  });
}

const flowFiles = filesUnder(maestroDir, (f) => f.endsWith('.yaml') && path.basename(f) !== 'config.yaml');
const read = (f: string) => fs.readFileSync(f, 'utf8');

/** Every id: the flows use, as written (with ${VARS} and regex). */
function flowIds(): { file: string; id: string }[] {
  return flowFiles.flatMap((file) =>
    [...read(file).matchAll(/^\s*(?:-\s*)?id:\s*'?([^'\r\n]+?)'?\s*$/gm)].map((m) => ({ file: path.relative(root, file), id: m[1] })),
  );
}

/** One concrete id for a flow's id, with sample values for its variables. */
function sample(id: string): string {
  return id
    .replace('${DAY}', '2026-11-23')
    .replace('${TODAY}', '2026-11-21')
    .replace('${START}', '1900')
    .replace('${VENUE_ID}', E2E_VENUE.id)
    .replace('${PITCH}', E2E_STAFF[0].pitchId)
    .replace('${SOON_VENUE_ID}', E2E_STAFF[0].venue.id)
    .replace('${TAB}', 'profile')
    .replace('[0-9a-f-]{36}', 'b6c2c1b8-6f0d-4e8e-9a43-2a4d7c1f0b11')
    .replace('.*', 'confirmed');
}

/** Every testID in the app's source, as a regular expression. */
function appTestIds(): RegExp[] {
  const sources = [...filesUnder(path.join(root, 'app'), (f) => f.endsWith('.tsx')), ...filesUnder(path.join(root, 'components'), (f) => f.endsWith('.tsx'))]
    .filter((f) => !/\.test\.tsx$/.test(f))
    .map(read)
    .join('\n');
  // testID, or any prop or key named <something>TestID (actionTestID,
  // tabBarButtonTestID, G2's game screen ids: nextTestID: 'guess-next-clue').
  const literal = [...sources.matchAll(/(?:testID|[a-zA-Z]+TestID)[=:]\s*\{?\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
  const templates = [...sources.matchAll(/(?:testID|actionTestID)[=:]\s*\{?\s*`([^`]+)`/g)].map((m) => m[1]);
  // A choice of two: testID={mine ? 'standings-row-mine' : 'standings-row'}.
  const ternaries = [...sources.matchAll(/testID=\{[^{}?]+\?\s*'([^']+)'\s*:\s*'([^']+)'\s*\}/g)].flatMap((m) => [m[1], m[2]]);
  literal.push(...ternaries);
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // A component's `${testID}-search` gets its prefix from a caller's
  // testID="competition-teams" (OptionSheet): the prefix must be one of the
  // app's literal testIDs.
  const callers = `(?:${literal.map(escape).join('|')})`;
  const fromCaller = templates
    .filter((t) => t.startsWith('${testID}') && t !== '${testID}')
    .map((t) => new RegExp(`^${callers}${t.slice('${testID}'.length).split(/\$\{[^}]+\}/).map(escape).join('.+')}$`));
  return [
    ...fromCaller,
    ...literal.map((s) => new RegExp(`^${escape(s)}$`)),
    // A template that starts with a variable (`${testPrefix}-${t}`) gets its
    // prefix from its caller, so on its own it would match almost anything.
    ...templates
      .filter((t) => !t.startsWith('${'))
      .map((t) => new RegExp(`^${t.split(/\$\{[^}]+\}/).map(escape).join('.+')}$`)),
  ];
}

describe('.maestro', () => {
  it('has the thirty-seven journeys, the local posts and opponent journeys and their subflows', () => {
    const names = flowFiles.map((f) => path.relative(maestroDir, f).replace(/\\/g, '/')).sort();
    expect(names).toEqual([
      'flows/appearance.yaml',
      'flows/around-me.yaml',
      'flows/block-clashes.yaml',
      'flows/book-and-pay.yaml',
      'flows/book-coming-soon.yaml',
      'flows/book-demo-venue.yaml',
      'flows/book-missing-venue.yaml',
      'flows/cancel.yaml',
      'flows/career-path.yaml',
      'flows/community.yaml',
      'flows/competition.yaml',
      'flows/dream-team.yaml',
      'flows/edit-avatar.yaml',
      'flows/efek-sign-up.yaml',
      'flows/find-match.yaml',
      'flows/friends.yaml',
      'flows/futty-ai.yaml',
      'flows/futty-games.yaml',
      'flows/games-leaderboard.yaml',
      'flows/grid-duo.yaml',
      'flows/grid.yaml',
      'flows/home.yaml',
      'flows/invite-link.yaml',
      'flows/keyboard-sheet-search.yaml',
      'flows/language.yaml',
      'flows/leagues.yaml',
      'flows/log-score.yaml',
      'flows/messages.yaml',
      'flows/navigation.yaml',
      'flows/next-game.yaml',
      'flows/notifications.yaml',
      'flows/player-card.yaml',
      'flows/profile.yaml',
      'flows/quiz.yaml',
      'flows/rankings.yaml',
      'flows/reward-video.yaml',
      'flows/sign-in.yaml',
      'flows/tap-through.yaml',
      'flows/teams.yaml',
      'flows/tournament-admin.yaml',
      'flows/tournaments.yaml',
      'flows/venue-book-and-pay.yaml',
      'flows/venue-insights.yaml',
      'flows/venue-player-request.yaml',
      'flows/venue-reviews.yaml',
      'local/browse-teams.yaml',
      'local/find-opponent.yaml',
      'local/post-invite.yaml',
      'local/posts-report.yaml',
      'local/posts.yaml',
      'subflows/accept-open-link.yaml',
      'subflows/close-apple-account-alert.yaml',
      'subflows/go-back.yaml',
      'subflows/open-my-booking.yaml',
      'subflows/open-tab.yaml',
      'subflows/sign-in.yaml',
      'subflows/stripe-test-card.yaml',
      'subflows/weather-settled.yaml',
    ]);
  });

  // S7b: the posts journeys run on the local stack only. Turning posts on in
  // staging for the e2e workflow waits for Panos, so they stay out of flows/
  // and the workspace (config.yaml) runs flows/* only.
  it('the posts journeys are local only: outside flows/ and never on staging', () => {
    const config = loadAll(read(path.join(maestroDir, 'config.yaml')))[0] as { flows: string[] };
    expect(config.flows).toEqual(['flows/*']);
    for (const name of ['posts', 'posts-report', 'post-invite']) {
      const file = path.join(maestroDir, 'local', `${name}.yaml`);
      const [head, steps] = loadAll(read(file)) as [{ tags: string[]; env: Record<string, string> }, unknown[]];
      expect(head.tags).toContain('local');
      expect(head.env.EMAIL).toMatch(/@futty\.test$/);
      expect(steps[steps.length - 1]).toEqual({ takeScreenshot: `${name}-\${PLATFORM}` });
    }
    const setup = read(path.join(maestroDir, 'local', 'setup.sql'));
    expect(setup).toContain('LOCAL STACK ONLY');
    expect(setup).toContain('update public.app_rules set posts_enabled = true;');
  });

  // Invite friends to a post (Panos, 1 December): local only, like the other
  // posts journeys. The setup makes the two local players friends; the flow
  // picks the friend on a new post, posts, and finds them Invited on its page.
  it('post-invite: picks the seeded friend, posts, and finds them Invited', () => {
    const flow = read(path.join(maestroDir, 'local', 'post-invite.yaml')).replace(/\r\n/g, '\n');
    const setup = read(path.join(maestroDir, 'local', 'setup.sql')).replace(/\r\n/g, '\n');
    const friend = 'a0000000-0000-4000-8000-000000000003';
    expect(flow).toContain(`FRIEND_ID: ${friend}`);
    expect(setup).toContain(`values ('a0000000-0000-4000-8000-000000000002', '${friend}', 'accepted')`);
    for (const id of ['post-composer-invite-friends', 'post-invite-friends', 'post-invite-share-link', 'post-submit']) {
      expect(flow).toContain(`id: ${id}`);
    }
    expect(flow).toContain('id: post-invite-${FRIEND_ID}\n    text: Invited');
    expect(flow).toContain('id: post-invite-${FRIEND_ID}\n    enabled: false');
  });

  // S20C: opponent matching needs two captains, a half pitch with Play as set
  // and a team Looking for games; the staging seed has none yet (listed for
  // Panos), so these run on the local stack only.
  it('the opponent journeys are local only, after their own setup', () => {
    for (const name of ['find-opponent', 'browse-teams']) {
      const file = path.join(maestroDir, 'local', `${name}.yaml`);
      const [head, steps] = loadAll(read(file)) as [{ tags: string[]; env: Record<string, string> }, unknown[]];
      expect(head.tags).toEqual(expect.arrayContaining(['local', 'opponent']));
      expect(head.env.EMAIL).toBe('player1@futty.test');
      expect(steps.length).toBeGreaterThan(5);
    }
    const setup = read(path.join(maestroDir, 'local', 'opponent-setup.sql'));
    expect(setup).toContain('LOCAL STACK ONLY');
    expect(setup).toContain("raise exception 'local stack only");
  });

  it.each(flowFiles.map((f) => [path.relative(root, f), f]))('%s is valid YAML for the app', (_name, file) => {
    // Throws on invalid YAML.
    const docs = loadAll(read(file)) as [{ appId?: string }, unknown];
    expect(docs).toHaveLength(2);
    expect(docs[0].appId).toBe('com.panosalepis.futtyapp');
    expect(Array.isArray(docs[1])).toBe(true);
  });

  it('each journey ends with a screenshot', () => {
    for (const name of ['sign-in', 'book-and-pay', 'cancel', 'appearance', 'navigation', 'home', 'messages', 'book-missing-venue', 'book-coming-soon', 'book-demo-venue', 'around-me', 'find-match', 'log-score', 'edit-avatar', 'player-card', 'block-clashes', 'community', 'teams', 'dream-team', 'career-path', 'grid', 'quiz', 'games-leaderboard', 'invite-link', 'next-game', 'notifications', 'venue-insights', 'language']) {
      const steps = loadAll(read(path.join(maestroDir, 'flows', `${name}.yaml`)))[1] as unknown[];
      expect(steps[steps.length - 1]).toEqual({ takeScreenshot: `${name}-\${PLATFORM}` });
    }
  });

  // S4: a card opens the venue page, so checkout is reached from the card's
  // seeded start time, on the seeded day only.
  it('book-and-pay books from the seeded time on the card, with only the seeded day searched', () => {
    const text = read(path.join(maestroDir, 'flows', 'book-and-pay.yaml')).replace(/\r\n/g, '\n');
    expect(text).toContain('tapOn:\n    id: book-venue-${VENUE_ID}-time-${DAY}-${START}');
    expect(text).not.toMatch(/tapOn:\n {4}id: free-venue-\$\{VENUE_ID\}\n/);
    // Today (picked, at the top) comes off first; then the seeded day, which
    // near the end of a month sits in the next month under the See results
    // bar, is scrolled to the middle and picked (29 November run).
    for (const name of ['book-and-pay', 'around-me']) {
      const flow = read(path.join(maestroDir, 'flows', `${name}.yaml`)).replace(/\r\n/g, '\n');
      const today = flow.indexOf('tapOn:\n    id: book-day-${TODAY}');
      const scroll = flow.indexOf('scrollUntilVisible:\n    element:\n      id: book-day-${DAY}\n    direction: DOWN\n    centerElement: true');
      const day = flow.indexOf('tapOn:\n    id: book-day-${DAY}');
      expect(today).toBeGreaterThan(-1);
      expect(scroll).toBeGreaterThan(today);
      expect(day).toBeGreaterThan(scroll);
      expect(flow.indexOf('id: book-days-see-results')).toBeGreaterThan(day);
    }
  });

  // 29 November run: iOS asked "Open in “Futty”?" after an openLink, the link
  // never arrived, and the prompt sat over the next flows.
  it('every openLink is followed by accepting the iOS prompt', () => {
    let links = 0;
    for (const file of flowFiles.filter((f) => f.includes(`${path.sep}flows${path.sep}`))) {
      const lines = read(file).replace(/\r\n/g, '\n').split('\n');
      lines.forEach((line, i) => {
        if (line.startsWith('- openLink:')) {
          links += 1;
          expect([path.basename(file), lines[i + 1]]).toEqual([path.basename(file), '- runFlow: ../subflows/accept-open-link.yaml']);
        }
      });
    }
    expect(links).toBeGreaterThanOrEqual(7);
    const sub = read(path.join(maestroDir, 'subflows', 'accept-open-link.yaml'));
    expect(sub).toContain("visible: 'Open in .*Futty.*'");
    expect(sub).toContain("- tapOn: 'Open'");
  });

  // The seed hides a team a failed teams run left behind (step 6d), by these names.
  it('teams makes the team the seed knows to clear', () => {
    const flow = read(path.join(maestroDir, 'flows', 'teams.yaml'));
    expect(flow).toContain("TEAM: ${'E2E S20A ' + MAESTRO_E2E_PLATFORM}");
    expect(E2E_S20A_TEAM_NAMES).toEqual({ ios: 'E2E S20A ios', android: 'E2E S20A android' });
  });

  // 29 November run (Android): these sat below a small screen.
  it.each([
    ['friends', 'profile-sheet-message'],
    ['games-leaderboard', 'games-leaderboard-row'],
    ['player-card', 'edit-profile-favourite-player'],
    ['teams', 'team-delete'],
    ['book-and-pay', 'venue-book-pitch-1'],
    ['player-card', 'my-card-share'],
    ['tap-through', 'profile-sheet-full-profile'],
  ])('%s scrolls to %s before using it', (name, id) => {
    const flow = read(path.join(maestroDir, 'flows', `${name}.yaml`)).replace(/\r\n/g, '\n');
    const scroll = flow.indexOf(`scrollUntilVisible:\n    element:\n      id: ${id}\n`);
    expect(scroll).toBeGreaterThan(-1);
    expect(flow.indexOf(`id: ${id}`)).toBe(scroll + 'scrollUntilVisible:\n    element:\n      '.length);
  });

  it('friends closes the player sheet by tapping above it on iOS and Back on Android', () => {
    const flow = read(path.join(maestroDir, 'flows', 'friends.yaml')).replace(/\r\n/g, '\n');
    expect(flow).toContain("platform: iOS\n    commands:\n      - tapOn:\n          point: '50%,10%'");
    expect(flow).toContain('platform: Android\n    commands:\n      - back');
    expect(flow).not.toContain('id: profile-sheet-backdrop');
  });

  // S10: competition.yaml opens the league the seed makes (step 8) and
  // walks every tab, never the Coming soon screen.
  it('competition opens the seeded e2e league and expects the full page', () => {
    const text = read(path.join(maestroDir, 'flows', 'competition.yaml'));
    const scope = normaliseScope(E2E_LEAGUE.scope);
    expect(text).toContain(`id: leagues-group-${scope}`);
    expect(text).toContain(`id: leagues-row-child-${scope}-${E2E_LEAGUE.format}`);
    expect(text).not.toContain('coming-soon');
    for (const tab of ['overview', 'matches', 'standings', 'player-stats', 'stats', 'power']) {
      expect(text).toContain(`id: competition-tab-${tab}`);
    }
    // TOP_TEAM_ID is the team the seeded results put first.
    const points = E2E_TEAMS.map(() => 0);
    for (const r of E2E_LEAGUE_RESULTS) {
      const d = Math.sign(r.homeGoals - r.awayGoals);
      points[r.home] += d > 0 ? 3 : d === 0 ? 1 : 0;
      points[r.away] += d < 0 ? 3 : d === 0 ? 1 : 0;
    }
    const top = points.indexOf(Math.max(...points));
    expect(points.filter((p) => p === points[top])).toHaveLength(1);
    expect(text).toContain(`TOP_TEAM_ID: ${E2E_TEAMS[top].id}`);
    // The power ranking fills from match_jobs_tick, so its rows are optional.
    expect(text.replace(/\r\n/g, '\n')).toContain('id: power-ranking-row-${TOP_TEAM_ID}\n    optional: true');
  });

  // S10A: tournaments.yaml and tournament-admin.yaml use the seed's two
  // tournaments (step 9) and change nothing.
  it('the tournament flows use the seeded tournaments and only look', () => {
    const flow = read(path.join(maestroDir, 'flows', 'tournaments.yaml'));
    const admin = read(path.join(maestroDir, 'flows', 'tournament-admin.yaml'));
    expect(flow).toContain(`SOON_ID: ${E2E_TOURNAMENTS.comingSoon.id}`);
    expect(flow).toContain(`OPEN_ID: ${E2E_TOURNAMENTS.open.id}`);
    expect(admin).toContain(`OPEN_ID: ${E2E_TOURNAMENTS.open.id}`);
    expect(flow).toContain('id: competition-tab-knockout');
    expect(flow).toContain('id: coming-soon-screen');
    // Register stays off and nothing is sent; no admin action is tapped.
    expect(flow.replace(/\r\n/g, '\n')).not.toMatch(/tapOn:\n {4}id: tournament-register-submit/);
    for (const id of ['admin-draw-groups', 'admin-set-groups', 'admin-open-registration', 'admin-close']) {
      expect(admin.replace(/\r\n/g, '\n')).not.toContain(`tapOn:\n    id: ${id}`);
    }
    // The admin login is one the seed makes an admin (staging only).
    expect(admin).toContain("EMAIL: ${'e2e-' + MAESTRO_E2E_PLATFORM + '-1@e2e.futty.app'}");
    expect(E2E_ADMIN_EMAILS).toEqual(['e2e-ios-1@e2e.futty.app', 'e2e-android-1@e2e.futty.app']);
  });

  // One sign-up status (Panos, 1 December): the seeded sign-up tournament has
  // no dates or venue, so its page has no dates line and never says Coming
  // soon; the sign-up card says Sign-up open. Closing Register team leaves a
  // working page: the flow opens it a second time.
  it('tournaments: one sign-up status, and Register team opens again after Close', () => {
    const flow = read(path.join(maestroDir, 'flows', 'tournaments.yaml')).replace(/\r\n/g, '\n');
    const rows = e2eTournamentRows('admin');
    const open = rows.find((r) => r.id === E2E_TOURNAMENTS.open.id)!;
    expect(open.status).toBe('registration');
    expect(open.start_date).toBeNull();
    expect(flow).toContain('id: tournament-sign-up-status\n    text: Sign-up open');
    expect(flow).toContain("assertNotVisible: '.*Coming soon.*'");
    expect(flow).not.toContain('id: tournament-dates');
    expect(flow.match(/tapOn:\n {4}id: tournament-register\n/g)).toHaveLength(2);
    const app = read(path.join(__dirname, '..', '..', 'components', 'competition', 'tournament', 'tournament-overview.tsx'));
    expect(app).toContain('testID="tournament-sign-up-status"');
  });

  // S20A (c): invite-link.yaml opens the staff login's link the seed makes
  // (step 6c), one fixed code per platform.
  it('invite-link opens the seeded code for its platform', () => {
    const flow = read(path.join(maestroDir, 'flows', 'invite-link.yaml'));
    expect(flow).toContain(
      `CODE: "\${MAESTRO_E2E_PLATFORM == 'ios' ? '${E2E_INVITE_LINK_CODES.ios}' : '${E2E_INVITE_LINK_CODES.android}'}"`,
    );
    expect(flow).toContain('- openLink: futtyapp://i/${CODE}');
    // I1: the card shows first; Accept makes the two players friends.
    expect(flow).toMatch(/- tapOn:\r?\n {4}id: invite-link-accept/);
  });

  it('every id a flow uses is a testID the app has', () => {
    const ids = appTestIds();
    // The starting-level skip is Anghelo's (components/match), already there.
    // BackButton is UIKit's own id for the navigation bar's back button (subflows/go-back.yaml).
    const missing = flowIds().filter(({ id }) => id !== 'BackButton' && !ids.some((re) => re.test(sample(id))));
    expect(missing).toEqual([]);
  });

  // 29 November run 2: Maestro's back did nothing on iOS.
  it('goes back through go-back (Back on Android, the back button on iOS)', () => {
    for (const file of flowFiles.filter((f) => f.includes(`${path.sep}flows${path.sep}`))) {
      expect([path.basename(file), /^- back$/m.test(read(file))]).toEqual([path.basename(file), false]);
    }
    const sub = read(path.join(maestroDir, 'subflows', 'go-back.yaml')).replace(/\r\n/g, '\n');
    expect(sub).toContain('platform: Android\n    commands:\n      - back');
    expect(sub).toContain('platform: iOS\n    commands:\n      - tapOn:\n          id: BackButton');
  });

  // S9 gave Leagues its own screen (29 November run 3 still expected Play).
  it('home: Leagues opens the Leagues screen', () => {
    const flow = read(path.join(maestroDir, 'flows', 'home.yaml')).replace(/\r\n/g, '\n');
    expect(flow).toContain('tapOn:\n    id: home-action-leagues\n- extendedWaitUntil:\n    visible:\n      id: leagues-screen');
  });

  it('teams waits for the New team sheet and checks the name was typed', () => {
    const flow = read(path.join(maestroDir, 'flows', 'teams.yaml')).replace(/\r\n/g, '\n');
    const wait = flow.indexOf('- waitForAnimationToEnd');
    expect(wait).toBeGreaterThan(flow.indexOf('id: community-new-team'));
    expect(wait).toBeLessThan(flow.indexOf('tapOn:\n    id: new-team-name'));
    expect(flow).toContain('- inputText: ${TEAM}\n- hideKeyboard\n- assertVisible: ${TEAM}');
  });

  it('player-card picks Forward before scrolling on to the favourite player', () => {
    const flow = read(path.join(maestroDir, 'flows', 'player-card.yaml')).replace(/\r\n/g, '\n');
    expect(flow.indexOf("- tapOn: 'Forward'")).toBeLessThan(flow.indexOf('scrollUntilVisible:\n    element:\n      id: edit-profile-favourite-player'));
  });
});

describe('the sign-in subflow gets past iOS', () => {
  // After a password sign-in, iOS asks "Save Password?" over Home, and Maestro
  // can't see home-screen under it (preview run, 23 November).
  it('dismisses "Save Password?" before it looks for Home', () => {
    const subflow = read(path.join(maestroDir, 'subflows', 'sign-in.yaml'));
    const dismiss = subflow.indexOf("text: 'Not Now'");
    const submit = subflow.indexOf('id: sign-in-submit');
    const home = subflow.indexOf('id: home-screen');
    expect(dismiss).toBeGreaterThan(submit);
    expect(dismiss).toBeLessThan(home);
  });

  // An "Open in “Futty”?" prompt left by an earlier flow hid the sign-in
  // screen (29 November run): it's cancelled before the email field.
  it('cancels a leftover "Open in Futty?" prompt before the email field', () => {
    const subflow = read(path.join(maestroDir, 'subflows', 'sign-in.yaml'));
    const cancel = subflow.indexOf("- tapOn: 'Cancel'");
    expect(subflow.indexOf('launchApp')).toBeLessThan(cancel);
    expect(cancel).toBeGreaterThan(-1);
    expect(cancel).toBeLessThan(subflow.indexOf('id: sign-in-email'));
  });
});

describe('taps wait for the weather strip', () => {
  // Checkout and the booking detail show a two-line placeholder while the
  // forecast loads, then the strip (or nothing), and everything under it
  // moves. A tap aimed before that lands where the button used to be: the
  // preview run's "Pay for everyone" tap chose nothing (23 November).
  const order = (file: string, ...needles: string[]) => {
    // A Windows checkout (core.autocrlf=true) has CRLF line endings.
    const text = read(path.join(maestroDir, file)).replace(/\r\n/g, '\n');
    return needles.map((n) => text.indexOf(n));
  };

  it('weather-settled waits until the placeholder has gone', () => {
    const steps = loadAll(read(path.join(maestroDir, 'subflows', 'weather-settled.yaml')))[1];
    expect(steps).toEqual([{ extendedWaitUntil: { notVisible: { id: 'weather-strip-loading' }, timeout: 30000 } }]);
  });

  // S5: the strip sits under the venue page's pitches (Book tab); the
  // payment sheet has none.
  it.each(['flows/book-and-pay.yaml', 'flows/venue-book-and-pay.yaml'])(
    '%s: before the first tap on the pitches (the pitch, Continue, whole pitch, who pays)',
    (file) => {
      const [seen, settled, pitch, next, whole, payAll] = order(
        file,
        'id: venue-book-pitch-1',
        'weather-settled.yaml',
        'tapOn:\n    id: venue-book-pitch-1',
        'tapOn:\n    id: venue-book\n',
        'tapOn:\n    id: checkout-kind-whole',
        'tapOn:\n    id: checkout-who-pay-all',
      );
      expect(seen).toBeGreaterThan(-1);
      expect(settled).toBeGreaterThan(seen);
      expect(pitch).toBeGreaterThan(settled);
      expect(next).toBeGreaterThan(pitch);
      expect(whole).toBeGreaterThan(next);
      expect(payAll).toBeGreaterThan(whole);
    },
  );

  it('cancel: before scrolling to Cancel', () => {
    const [settled, scroll] = order('flows/cancel.yaml', 'weather-settled.yaml', 'id: booking-detail-cancel-whole-team');
    expect(settled).toBeGreaterThan(-1);
    expect(scroll).toBeGreaterThan(settled);
  });
});

describe("Stripe's payment sheet", () => {
  type Flow = { when?: { platform?: string; visible?: string; notVisible?: string }; commands?: Record<string, unknown>[] };
  const steps = () => loadAll(read(path.join(maestroDir, 'subflows', 'stripe-test-card.yaml')))[1] as Record<string, unknown>[];
  const branch = (platform: string) =>
    steps()
      .map((s) => s.runFlow as Flow | undefined)
      .find((f) => f?.when?.platform === platform && !f.when.visible && !f.when.notVisible)!.commands!;
  const inner = (commands: Record<string, unknown>[], key: 'visible' | 'notVisible') =>
    commands.map((c) => c.runFlow as Flow | undefined).find((f) => f?.when?.[key])!;

  // On Android the sheet lists the ways to pay (Card, Amazon Pay, Satispay)
  // and opens the card form only after "Card" (preview run, 23 November).
  it('opens the card form from the list of ways to pay, when the sheet shows one', () => {
    const list = steps()
      .map((s) => s.runFlow as Flow | undefined)
      .find((f) => f?.when?.visible === 'Card');
    expect(list?.commands).toEqual([{ tapOn: 'Card' }]);
    const names = steps().map((s) => JSON.stringify(s));
    const openCard = names.findIndex((n) => n.includes('"tapOn":"Card"'));
    const typed = names.findIndex((n) => n.includes('inputText'));
    expect(openCard).toBeGreaterThan(-1);
    expect(openCard).toBeLessThan(typed);
  });

  it('pays in a branch per platform, with no bare hideKeyboard or Pay tap outside them', () => {
    const top = steps().map((s) => Object.keys(s)[0]);
    expect(top).not.toContain('hideKeyboard');
    expect(top).not.toContain('scrollUntilVisible');
    expect(JSON.stringify(steps().filter((s) => 'tapOn' in s))).not.toContain('PAY');
  });

  // iOS's number pad has no key that closes it, so hideKeyboard fails, and
  // Maestro can't find iOS's Done over the pad. Stripe's sheet ends editing
  // on a tap anywhere that isn't a control (BottomSheetViewController.
  // didTapAnywhere), so tap its heading, then scroll to Pay (half visible is
  // enough) and tap it. This path paid on the iPhone (preview run, 23 November).
  it('iOS: taps the heading, scrolls to Pay and taps it', () => {
    const ios = branch('iOS');
    expect(ios[0]).toEqual({ tapOn: 'Card information' });
    expect(ios[1]).toEqual({
      scrollUntilVisible: { element: { text: '${PAY_LABEL}' }, direction: 'DOWN', visibilityPercentage: 50, timeout: 15000 },
    });
    expect(ios[2]).toEqual({ tapOn: { text: '${PAY_LABEL}', retryTapIfNoChange: true } });
  });

  // Android: Stripe's Pay was on screen but Maestro never matched
  // "Pay €64\.50" (preview runs, 23 November). Scroll to the end of the
  // sheet, tap a looser match on the amount, and if even that isn't found,
  // tap the button under the card-use notice that sits right above it.
  it('Android: hides the keyboard, scrolls to the end and taps Pay by its amount, else under the notice', () => {
    const android = branch('Android');
    expect(android[0]).toBe('hideKeyboard');
    const pay = '.*Pay.*${PAY_AMOUNT}.*';
    expect(inner(android, 'visible')).toEqual({
      when: { visible: pay },
      commands: [{ tapOn: { text: pay, retryTapIfNoChange: true } }],
    });
    expect(inner(android, 'notVisible')).toEqual({
      when: { notVisible: pay },
      commands: [{ tapOn: { below: '.*By providing your card information.*', retryTapIfNoChange: true } }],
    });
    const order = android.map((c) => JSON.stringify(c));
    expect(order.findIndex((c) => c.includes('scroll'))).toBeLessThan(order.findIndex((c) => c.includes('visible')));
  });

  it('book-and-pay passes the same amount as the label', () => {
    const text = read(path.join(maestroDir, 'flows', 'book-and-pay.yaml'));
    expect(text).toContain("PAY_LABEL: 'Pay €64\\.50'");
    expect(text).toContain("PAY_AMOUNT: '64\\.50'");
  });
});

describe('book-and-pay ends on the confirmed booking', () => {
  // "Cancel" sits under the players and the invite, below the first screen;
  // assertVisible doesn't scroll, so the iPhone run failed on a confirmed
  // booking (preview run, 23 November).
  it('scrolls to Cancel after the weather strip settles, instead of only asserting it', () => {
    const steps = loadAll(read(path.join(maestroDir, 'flows', 'book-and-pay.yaml')))[1] as Record<string, unknown>[];
    const confirmed = steps.findIndex((s) => 'retry' in s);
    const after = steps.slice(confirmed + 1).map((s) => JSON.stringify(s));
    expect(after.some((s) => s.includes('assertVisible') && s.includes('booking-detail-cancel-whole-team'))).toBe(false);
    const settled = after.findIndex((s) => s.includes('weather-settled.yaml'));
    const scroll = after.findIndex((s) => s.includes('scrollUntilVisible') && s.includes('booking-detail-cancel-whole-team'));
    expect(settled).toBeGreaterThan(-1);
    expect(scroll).toBeGreaterThan(settled);
  });
});

describe('cancel checks the words on screen', () => {
  // On the iPhone the cancelled booking showed "The booking is cancelled."
  // inside booking-detail-notice, yet containsDescendants didn't find it:
  // the text isn't a child of that view in iOS's tree (preview run,
  // 23 November). The flow checks the words themselves instead.
  const steps = () => loadAll(read(path.join(maestroDir, 'flows', 'cancel.yaml')))[1] as Record<string, unknown>[];

  it('uses no containsDescendants', () => {
    expect(JSON.stringify(steps())).not.toContain('containsDescendants');
  });

  // QA 27 November (Panos): the cancelled screen said it twice. The flow
  // checks the title by its text and that the repeat is gone.
  it('asserts the cancelled title by its text, and never the repeat', () => {
    const shown = steps()
      .filter((s) => 'assertVisible' in s)
      .map((s) => (s.assertVisible as { text?: string }).text);
    const hidden = steps()
      .filter((s) => 'assertNotVisible' in s)
      .map((s) => (s.assertNotVisible as { text?: string }).text);
    expect(shown).toContain('Booking cancelled\\.?');
    expect(shown).not.toContain('The booking is cancelled\\.');
    expect(hidden).toContain('The booking is cancelled\\.');
  });
});

describe('what the flows expect is what the app shows', () => {
  const unescape = (s: string) => s.replace(/\\(.)/g, '$1');
  const expected = (file: string, pattern: RegExp) =>
    [...read(path.join(maestroDir, file)).matchAll(pattern)].map((m) => unescape(m[1]));

  it('book-and-pay: Pay €64.50, spec 13’s €60 5-a-side with the booker paying for everyone', () => {
    expect(E2E_PRICE_CENTS).toBe(6000);
    // Spec 13 "Prices and fees": 5 v 5, booker pays all, €64.50 in one payment.
    expect(payLabel(6450)).toBe('Pay €64.50');
    expect(expected('flows/book-and-pay.yaml', /text: '(Pay [^']+)'/g)).toEqual(['Pay €64.50']);
    expect(expected('flows/book-and-pay.yaml', /PAY_LABEL: '([^']+)'/g)).toEqual(['Pay €64.50']);
  });

  it('cancel: the free-hour quote for a booker who paid for everyone, as the server sends it', () => {
    // cancellation_quote(booking, 'whole_team') on the local database for a
    // €60 pay-all booking paid 2 minutes before (ids shortened).
    const quote = {
      lines: [
        {
          action: 'release',
          window: 'free',
          share_id: 's1',
          fee_cents: 550,
          is_booker: true,
          cash_cents: 0,
          kept_cents: 0,
          paid_cents: 6450,
          profile_id: 'p1',
          value_cents: 6450,
          credit_cents: 0,
          guarantee_id: null,
          refund_cents: 6450,
          needs_capture: false,
          cash_back_cents: 0,
          stripe_intent_id: 'pi_1',
          cash_credit_cents: 0,
          credit_used_cents: 0,
        },
      ],
      quote: 'q',
      scope: 'whole_team',
      booker_fee: null,
      booking_id: 'b1',
      kickoff_at: '2026-11-23T19:00:00+02:00',
      payment_mode: 'pay_all',
      cancels_booking: true,
      refunds_stop_at: '2026-11-23T13:00:00+02:00',
    } as unknown as CancellationQuote;

    const lines = describeQuote(quote, E2E_VENUE.name);
    expect(lines).toEqual(['The booking is cancelled and the pitch is released.', 'You get €64.50 back. The hold on your card is released.']);
    // \r?\n: a Windows checkout (core.autocrlf=true) has CRLF line endings.
    expect(expected('flows/cancel.yaml', /id: cancel-quote-line-\d+\r?\n\s+text: '([^']+)'/g)).toEqual(lines);
    expect(read(path.join(maestroDir, 'flows/cancel.yaml'))).toContain(`id: cancel-quote-line-${lines.length}`);

    // No charge in the free hour: under the title nothing is left, so the
    // screen shows "Booking cancelled." alone (QA 27 November; S23a words), and
    // the flow checks the server's notice is not shown as well.
    const notice = cancelledMessage('whole_team', { cancelled: true, fee: null });
    expect(notice).toBe('The booking is cancelled.');
    expect(noticeUnderCancelledTitle(notice)).toBeNull();
    const flow = read(path.join(maestroDir, 'flows/cancel.yaml'));
    expect(flow).toMatch(/assertNotVisible:\r?\n\s+text: 'The booking is cancelled\\\.'/);
    expect(flow).toMatch(/assertVisible:\r?\n\s+text: 'Booking cancelled\\\.\?'/);
  });
});

// Doc 28 prompt 1: block-clashes.yaml expects the clash sheet's words for the
// phone booking the seed makes, on the staff venue's own pitch.
describe('block-clashes', () => {
  const text = () => read(path.join(maestroDir, 'flows', 'block-clashes.yaml')).replace(/\r\n/g, '\n');
  const seeded: CounterClash = {
    id: 'seeded',
    kind: 'counter',
    start_time: `${E2E_STAFF_BOOKING.start}:00`,
    end_time: `${E2E_STAFF_BOOKING.end}:00`,
    format: '5-a-side',
    started: false,
    pitch_ids: [E2E_STAFF[0].pitchId],
    pitch_names: ['Pitch 1'],
    source: 'phone',
    contact_name: E2E_STAFF_BOOKING.contactName,
    phone: E2E_STAFF_BOOKING.phone,
    paid: false,
    refund_cents: 0,
  };
  // Maestro reads assertVisible text as a regular expression.
  const asPattern = (s: string) => s.replace(/[+]/g, '\\+');

  it('looks for the seeded booking as the clash sheet words it', () => {
    expect(text()).toContain(`assertVisible: '${clashTime(seeded)} · ${clashTitle(seeded)}'`);
    expect(text()).toContain(`assertVisible: '${asPattern(counterClashSummary(seeded))}'`);
    expect(text()).toContain(`assertVisible: '${asPattern(E2E_STAFF_BOOKING.phone)}'`);
  });

  it('signs in as the staff login and blocks its own venue’s pitch, per platform', () => {
    expect(text()).toContain("EMAIL: ${'e2e-' + MAESTRO_E2E_PLATFORM + '-staff@e2e.futty.app'}");
    const [ios, android] = E2E_STAFF;
    expect(ios.email).toBe('e2e-ios-staff@e2e.futty.app');
    expect(android.email).toBe('e2e-android-staff@e2e.futty.app');
    expect(text()).toContain(`'ios' ? '${ios.pitchId}' : '${android.pitchId}'`);
    // The seeded booking is tomorrow, so the flow moves one day on first.
    expect(E2E_STAFF_BOOKING.daysAhead).toBe(1);
    expect(text().match(/id: venue-dashboard-next-day\n/g)?.length).toBe(2);
  });
});

// Venues that aren't live yet (decided by Panos, 1 December): the staging
// seed's staff venues are never live, so each platform finds its own as a
// greyed "Coming soon" card on Book, and a tap opens no venue page.
describe('book-coming-soon', () => {
  const text = () => read(path.join(maestroDir, 'flows', 'book-coming-soon.yaml')).replace(/\r\n/g, '\n');

  it("uses this platform's staff venue, which the seed keeps not live", () => {
    const [ios, android] = E2E_STAFF;
    expect(text()).toContain(`'ios' ? '${ios.venue.id}' : '${android.venue.id}'`);
    // seed.test.ts pins these venues as not live (e2eStaffVenue).
    expect(ios.venue.name).toBe('E2E Staff Arena iOS');
    expect(android.venue.name).toBe('E2E Staff Arena Android');
  });

  it('scrolls to the card, taps it, and stays on Book with no venue page', () => {
    expect(text()).toContain('scrollUntilVisible:\n    element:\n      id: book-soon-${SOON_VENUE_ID}');
    expect(text()).toContain('tapOn:\n    id: book-soon-${SOON_VENUE_ID}\n- assertNotVisible:\n    id: venue-page');
  });

  it('runs on staging after the other Book journeys', () => {
    const config = loadAll(read(path.join(maestroDir, 'config.yaml')))[0] as { executionOrder: { flowsOrder: string[] } };
    const order = config.executionOrder.flowsOrder;
    expect(order.indexOf('book-coming-soon')).toBe(order.indexOf('book-missing-venue') + 1);
  });
});

// Spec 13 "Demo venue" (1 December): book staging's demo venue with Pay at
// venue: no card sheet, confirmed at once.
describe('book-demo-venue', () => {
  const text = () => read(path.join(maestroDir, 'flows', 'book-demo-venue.yaml')).replace(/\r\n/g, '\n');

  it("books the seed's demo venue, two hours after book-and-pay's slot", () => {
    expect(text()).toContain(`VENUE_ID: ${E2E_DEMO_VENUE.id}`);
    expect(text()).toContain(
      "START: ${String(Number(MAESTRO_E2E_START.slice(0, 2)) + 2).padStart(2, '0') + MAESTRO_E2E_START.slice(3, 5)}",
    );
  });

  it('checks Pay at venue is the only way to pay, then books with no card sheet', () => {
    expect(text()).toContain('- assertNotVisible:\n    id: checkout-who-pay-all');
    expect(text()).toContain('- assertNotVisible:\n    id: checkout-kind-half');
    expect(text()).toContain("- assertVisible: 'You pay €6\\.00 in cash at the venue\\.'");
    expect(text()).toContain("    id: checkout-pay\n    text: 'Book'");
    expect(text()).not.toContain('stripe-test-card');
    expect(text()).toContain('id: booking-detail-status-confirmed');
  });

  it("the €6.00 is spec 13's €60 5-a-side for 10 players, at the venue", () => {
    expect(E2E_PRICE_CENTS / 10).toBe(600);
  });
});

// ---- The 1 December run --------------------------------------------------------

const flowText = (rel: string) => read(path.join(maestroDir, rel)).replace(/\r\n/g, '\n');
const steps = (rel: string) => loadAll(read(path.join(maestroDir, rel)))[1] as Record<string, unknown>[];

describe("iOS's Apple Account alert never blocks a run", () => {
  // Every iPhone flow stopped on the sign-in screen under "Sign in to your
  // Apple Account" (a simulator with no Apple Account). The app no longer
  // asks for it at launch (tests/config/apple-account-at-launch.test.ts);
  // the flows close it if it ever shows.
  it('the subflow taps Close only when the alert is there', () => {
    expect(steps('subflows/close-apple-account-alert.yaml')).toEqual([
      { runFlow: { when: { visible: 'Sign in to your Apple Account.*' }, commands: [{ tapOn: 'Close' }] } },
    ]);
  });

  it('sign-in closes it after launch, before the sign-in screen must show, and again before Home must show', () => {
    const subflow = flowText('subflows/sign-in.yaml');
    const close = '- runFlow: close-apple-account-alert.yaml';
    const first = subflow.indexOf(close);
    const second = subflow.indexOf(close, first + 1);
    expect(subflow.indexOf('launchApp')).toBeLessThan(first);
    // Waits for the screen (optional), closes the alert, then the screen must show.
    expect(subflow.slice(0, first)).toContain('      id: sign-in-email\n    timeout: 60000\n    optional: true');
    expect(subflow.indexOf('      id: sign-in-email\n    timeout: 30000\n- tapOn:')).toBeGreaterThan(first);
    expect(second).toBeGreaterThan(subflow.indexOf('id: sign-in-submit'));
    const lastHome = subflow.lastIndexOf('      id: home-screen\n    timeout: 10000');
    expect(lastHome).toBeGreaterThan(subflow.lastIndexOf(close));
    expect(subflow.slice(lastHome)).not.toContain('optional');
  });

  it('every other launch closes it before it needs Home', () => {
    for (const rel of ['flows/around-me.yaml', 'subflows/open-my-booking.yaml']) {
      const flow = flowText(rel);
      let launches = 0;
      for (let at = flow.indexOf('- launchApp'); at > -1; at = flow.indexOf('- launchApp', at + 1)) {
        launches += 1;
        const close = flow.indexOf('close-apple-account-alert.yaml', at);
        const required = flow.indexOf('      id: home-screen\n    timeout: 10000', at);
        expect({ rel, close: close > at, beforeHome: close < required }).toEqual({ rel, close: true, beforeHome: true });
      }
      expect(launches).toBeGreaterThan(0);
    }
    // No other flow launches the app.
    const launching = flowFiles
      .filter((f) => !f.includes(`${path.sep}local${path.sep}`) && read(f).includes('launchApp'))
      .map((f) => path.relative(maestroDir, f).replace(/\\/g, '/'))
      .sort();
    expect(launching).toEqual(['flows/around-me.yaml', 'subflows/open-my-booking.yaml', 'subflows/sign-in.yaml']);
  });
});

describe('the Filter sheet: Game length', () => {
  // Android: "Element not found: book-length-60", under "See N results".
  it.each(['flows/book-and-pay.yaml', 'flows/book-demo-venue.yaml'])('%s scrolls to book-length-60 before tapping it', (rel) => {
    const flow = flowText(rel);
    const open = flow.indexOf('tapOn:\n    id: book-chip-filters');
    const scroll = flow.indexOf('scrollUntilVisible:\n    element:\n      id: book-length-60\n    direction: DOWN');
    const tap = flow.indexOf('tapOn:\n    id: book-length-60');
    expect(open).toBeGreaterThan(-1);
    expect(scroll).toBeGreaterThan(open);
    expect(tap).toBeGreaterThan(scroll);
    expect(flow.indexOf('tapOn:\n    id: book-filter-see-results')).toBeGreaterThan(tap);
  });
});

describe('notifications scrolls to each row before checking it', () => {
  // Android: the Last 30 days heading came into sight with its row still under it.
  it('the freed slot and man of the match', () => {
    const flow = flowText('flows/notifications.yaml');
    const slot = flow.indexOf("scrollUntilVisible:\n    element: 'E2E Arena has a free slot on");
    expect(slot).toBeGreaterThan(flow.indexOf('id: notifications-section-last-30-days'));
    expect(slot).toBeLessThan(flow.indexOf("- assertVisible: 'A slot just opened up'"));
    const motm = flow.indexOf("scrollUntilVisible:\n    element: 'Man of the match'");
    expect(motm).toBeGreaterThan(flow.indexOf('id: notifications-section-earlier'));
    expect(motm).toBeLessThan(flow.indexOf("- assertVisible: 'Man of the match'"));
  });

  it("the seed still gives each platform's first login the freed slot, in Last 30 days", () => {
    const { e2eInboxNotifications } = jest.requireActual<typeof import('../../scripts/e2e-seed/inbox')>('../../scripts/e2e-seed/inbox');
    const { E2E_USERS } = jest.requireActual<typeof import('../../scripts/e2e-seed/config')>('../../scripts/e2e-seed/config');
    const ids = new Map<string, string>(E2E_USERS.map((u: { email: string }) => [u.email, `id-${u.email}`]));
    const now = new Date('2026-12-01T10:00:00Z');
    const rows = e2eInboxNotifications(ids, now);
    for (const platform of ['ios', 'android']) {
      const me = `id-e2e-${platform}-1@e2e.futty.app`;
      const slot = rows.find((r) => r.profile_id === me && r.type === 'booking_slot');
      expect(slot?.title).toBe('A slot just opened up');
      expect(slot?.body).toMatch(/^E2E Arena has a free slot on [A-Z][a-z]{2} [0-9]{1,2} [A-Z][a-z]{2}$/);
      const days = (now.getTime() - Date.parse(slot!.created_at)) / 86400000;
      expect(days).toBeGreaterThan(7);
      expect(days).toBeLessThan(30);
    }
  });
});

describe('tap-through waits for the player sheet to load', () => {
  // Android: "profile-sheet-season is visible" was false. S24 didn't move it
  // (components/friends/profile-sheet.tsx keeps the testID); the sheet loads
  // slowly and the card can push This season below the screen.
  it('opens the sheet, waits for the skeleton to go, then scrolls to This season, both times', () => {
    const flow = flowText('flows/tap-through.yaml');
    const wait =
      'extendedWaitUntil:\n    visible:\n      id: profile-sheet-sheet\n    timeout: 15000\n' +
      '- extendedWaitUntil:\n    notVisible:\n      id: profile-sheet-skeleton\n    timeout: 60000\n' +
      '- scrollUntilVisible:\n    element:\n      id: profile-sheet-season\n    direction: DOWN\n    timeout: 30000';
    expect(flow.split(wait).length - 1).toBe(2);
    expect(flow).not.toMatch(/visible:\n {6}id: profile-sheet-season/);
    expect(read(path.join(root, 'components', 'friends', 'profile-sheet.tsx'))).toContain('testID="profile-sheet-season"');
  });

  it('scrolls to a member on the team page before tapping one', () => {
    const flow = flowText('flows/tap-through.yaml');
    const scroll = flow.indexOf("scrollUntilVisible:\n    element:\n      id: 'team-member-[0-9a-f-]{36}'");
    expect(scroll).toBeGreaterThan(-1);
    expect(scroll).toBeLessThan(flow.indexOf("tapOn:\n    id: 'team-member-[0-9a-f-]{36}'"));
  });
});

describe('grid-duo picks from the search list, never the search field', () => {
  // Android: two X's and "Player 2 · O" to move. A tap on 'Ronaldo' could
  // land on the search field holding "Ronaldo", so X's first turn ran out.
  // Names only since the Android bug hunt (12 December): "Ronaldo" matches
  // the whole label, never "Cristiano Ronaldo".
  it('taps each footballer by the row testID and label, not a bare name', () => {
    const all = steps('flows/grid-duo.yaml');
    const picks = all.filter((s) => typeof s.tapOn === 'object' && s.tapOn !== null && 'text' in s.tapOn);
    expect(picks.map((s) => s.tapOn)).toEqual([
      { id: 'guess-search-row', text: 'Ronaldo(, .*)?' },
      { id: 'guess-search-row', text: 'Lionel Messi(, .*)?' },
      { id: 'guess-search-row', text: 'Iker Casillas(, .*)?' },
      { id: 'guess-search-row', text: 'Lionel Messi(, .*)?' },
      { id: 'guess-search-row', text: 'Kylian Mbappé(, .*)?' },
    ]);
    expect(all.some((s) => typeof s.tapOn === 'string')).toBe(false);
  });

  it("the row's label is what the search sheet gives it", () => {
    const sheet = read(path.join(root, 'components', 'dream-team', 'footballer-search-sheet.tsx'));
    expect(sheet).toContain("testID={guess ? 'guess-search-row' : 'dream-team-search-row'}");
    // Android bug hunt 12 Dec (bug 19): a guess row reads the name only (", Guessed" once guessed).
    expect(sheet).toContain("const spoken = guess ? (marked ? `${item.name}, ${taken}` : item.name) : `${item.name}, ${line}`;");
    expect(sheet).toContain('accessibilityLabel={spoken}');
  });

  it("checks each of X's right answers before O plays, and ends on Player 1's win", () => {
    const text = flowText('flows/grid-duo.yaml');
    expect(text.split("      id: duo-last\n      text: 'X: .+'").length - 1).toBe(2);
    expect(text).toContain("      id: duo-outcome\n      text: 'Player 1 wins'");
  });

  it("the flow's sequence wins under today's rules (X first, 3 misses each is a draw)", () => {
    const { applyMove, initialDuoState } = jest.requireActual<typeof import('@/lib/games-duo')>('@/lib/games-duo');
    let state = initialDuoState();
    for (const move of [
      { square: 0, result: 'right' },
      { square: 3, result: 'wrong' },
      { square: 1, result: 'right' },
      { square: 3, result: 'wrong' },
      { square: 2, result: 'right' },
    ] as const) {
      state = applyMove(state, move);
    }
    expect(state.outcome).toEqual({ kind: 'win', mark: 'x', line: [0, 1, 2] });
  });
});
