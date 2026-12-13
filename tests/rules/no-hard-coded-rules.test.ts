// P10: spec 13's numbers live once, in public.app_rules. This scans the app
// and the Edge Functions for copies: the old constants, the old wrong facts,
// and spec 13 durations or fees written into code. A rule's number belongs in
// app_rules, read through lib/rules.ts (app) or _shared/rules.ts (Edge
// Functions). Tests, fixtures and the dev component gallery are skipped; the
// database is checked by supabase/tests/pay-app-rules-3-no-literals.test.sql.
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(__dirname, '..', '..');
const SCANNED = ['app', 'lib', 'components', 'hooks', 'constants', 'supabase/functions'];
const SKIPPED = [/\.test\.tsx?$/, /\.fixtures\.ts$/, /^app\/dev\//, /\/_scripts\//, /node_modules/];

function sources(): [string, string][] {
  const out: [string, string][] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(rel);
      else if (/\.tsx?$/.test(entry.name) && !SKIPPED.some((re) => re.test(rel))) {
        out.push([rel, fs.readFileSync(path.join(root, rel), 'utf8')]);
      }
    }
  };
  for (const dir of SCANNED) if (fs.existsSync(path.join(root, dir))) walk(dir);
  return out;
}

/** Code without comments, line by line (so line numbers stay right):
 *  explanations may still name the rules. */
function code(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      const t = line.trim();
      if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return '';
      return line.replace(/\s\/\/ .*$/, '');
    })
    .join('\n');
}

/** Phrases that look like a spec 13 rule but aren't one, each with why.
 *  `file: '*'` matches every file. Keep this list short and specific. */
const ALLOWED: { file: string; text: string; why: string }[] = [
  {
    file: '*',
    text: "=== 1 ? '1 ",
    why: 'A wording helper\'s singular ("1 hour" when the number it is given is 1), not a rule.',
  },
  {
    file: 'supabase/functions/futty-ai-chat/handler.ts',
    text: 'Defaults to 1 hour if not specified.',
    why: "The AI tool's default game length for a search, not a spec 13 rule.",
  },
  {
    file: 'supabase/functions/futty-ai-chat/prompt.ts',
    text: 'Example only: on a €60 pitch, €6.00 a player becomes €5.00, so €1.00 each.',
    why:
      "Spec 13's worked example for switching 5 v 5 to 6 v 6 (decided 16 November to keep it in the prompt): " +
      'a pitch-price difference on a €60 pitch, not the cancellation fee. The prompt says so, and the fee next to it is built from app_rules.',
  },
  {
    file: 'supabase/functions/futty-ai-chat/prompt.ts',
    text: '(on the same €60 example, €1.00 each)',
    why: 'The same worked example, for switching 6 v 6 to 5 v 5.',
  },
  {
    file: 'supabase/functions/futty-ai-chat/prompt.ts',
    text: 'side by side of the same format, for 2 hours:',
    why:
      "La Rouleta's length (fixed in la_rouleta_quote and la_rouleta_free_pairs, 20261209120000_pay_la_rouleta.sql), " +
      'not a spec 13 app_rules rule. A change to it needs these two lines and that migration changed too.',
  },
  {
    file: 'supabase/functions/futty-ai-chat/prompt.ts',
    text: '(4 teams, 2 pitches, 2 hours)',
    why: "The same La Rouleta length, on the venue's Book tab row.",
  },
  {
    file: 'lib/notification-inbox.ts',
    text: "const GROUP_TITLES = ['Today', 'Last 7 days', 'Last 30 days', 'Earlier'] as const;",
    why: 'The notifications inbox groups (SofaScore-style, notifications inbox step), headings for how old a notice is, not a spec 13 rule.',
  },
  {
    file: 'supabase/functions/futty-ai-chat/prompt.ts',
    text: 'Today, Last 7 days, Last 30 days and Earlier',
    why: "The Futty AI naming the notifications inbox's groups (S24), the same headings as lib/notification-inbox.ts, not a spec 13 rule.",
  },
  {
    file: 'lib/notifications.ts',
    text: "match_reminder_2h: '2 hours before a game'",
    why: 'A match reminder setting (match record, docs/specs/match-record.md), not a spec 13 rule.',
  },
  {
    file: 'app/account/privacy-policy.tsx',
    text: 'deleted automatically 7 days after the last message',
    why: 'How long Futty AI chats are kept (S13A, decided 22 November; public.ai_chat_keep_days()), not a spec 13 rule.',
  },
  {
    file: 'app/account/privacy-policy.tsx',
    text: 'content of your posts, for 12 months, then delete it.',
    why: "How long the moderation log of a deleted account is kept (S7b, Panos's wording of 28 November; app_rules.moderation_retention_months), not a spec 13 rule. A change to that rule needs this line changed too.",
  },
  {
    file: 'app/account/privacy-policy.tsx',
    text: 'booking: for upcoming bookings and those played in the last 90 days',
    why: "How long venue staff see a player's mobile (spec 13, phone numbers section 1, 13 December; fixed in public.venue_booking_phones, 20261213180000_pay_player_phones.sql), not an app_rules rule. A change to it needs that function, this line and the site's privacy pages changed too.",
  },
  {
    file: 'lib/terms.ts',
    text: 'you have 7 days to renew it before you can no longer play league and tournament games',
    why: "The Premium grace for leagues and tournaments (Panos, 7 December; docs/specs/match-record.md 1q, public.premium_eligible), not a spec 13 app_rules rule. A change to the grace needs this line, lib/terms-el.ts and the site's terms changed too.",
  },
  {
    file: 'lib/terms.ts',
    text: 'Premium that ended less than 7 days before still counts',
    why: "The same Premium grace, for the awards (Panos, 11 December; docs/specs/match-record.md 1n item 5, premium_eligible in 20261211150100_match_awards_premium.sql), not a spec 13 app_rules rule. A change to the grace needs this line, lib/terms-el.ts and the site's terms changed too.",
  },
  {
    file: 'lib/terms.ts',
    text: 'until 2 hours after the match ends and never past midnight',
    why: "When an \"after the match\" menu order closes (Panos, 9 December; venue_order_window_open in 20261209140500_pay_menu_orders.sql, as post-match offers), written into that function, not an app_rules rule (Panos, 11 December: say it in the terms). A change to it needs this line, lib/terms-el.ts and the site's terms changed too.",
  },
  {
    file: 'supabase/functions/_shared/notification-words.ts',
    text: 'Renew within 7 days to keep playing in {competitions}',
    why: "N4c-1a: the premium_ended push, generated from lib/i18n/en.json, word for word what profiles_premium_ended_notify writes. The same Premium grace as lib/terms.ts (public.premium_eligible), not a spec 13 app_rules rule; a change to the grace needs push.premium_ended.body in en.json and el.json changed too.",
  },
  {
    file: 'supabase/functions/_shared/notification-words.ts',
    text: '"match_reminder_2h.title": "Kick-off in 2 hours"',
    why: 'N4c-1c: the 2-hour match reminder push, generated from lib/i18n/en.json, word for word what match_reminders_tick writes. When the match reminder is sent (match record, docs/specs/match-record.md), as lib/notifications.ts names it, not a spec 13 rule.',
  },
  {
    file: 'supabase/functions/_shared/notification-words.ts',
    text: '"match_reminder_2h.no_venue.title": "Kick-off in 2 hours"',
    why: 'N4c-1c: the same reminder for a game with no venue.',
  },
  {
    file: 'lib/posts/guidelines.ts',
    text: 'We act on every report within 24 hours',
    why: "The founders' response time for reports (S7b step, decided by Panos and Anghelo: \"we act on every report within 24 hours; the terms will say 24 hours\"). A promise in the guidelines and the terms, not a spec 13 rule; the queue highlights items over 12 hours from the server's over_12h.",
  },
];

function hits(pattern: RegExp): string[] {
  const found: string[] = [];
  for (const [file, text] of sources()) {
    code(text)
      .split('\n')
      .forEach((line, i) => {
        for (const m of line.matchAll(pattern)) {
          if (ALLOWED.some((a) => (a.file === '*' || a.file === file) && line.includes(a.text))) continue;
          found.push(`${file}:${i + 1}: ${m[0]}`);
        }
      });
  }
  return found;
}

describe('no copies of spec 13 rules outside app_rules', () => {
  it('scans the app and the Edge Functions', () => {
    const files = sources().map(([f]) => f);
    expect(files).toEqual(expect.arrayContaining(['lib/rules.ts', 'lib/booking-errors.ts', 'supabase/functions/futty-ai-chat/prompt.ts']));
  });

  it('the old constants are gone', () => {
    expect(
      hits(
        /\b(SERVICE_FEE_CENTS|STANDARD_ADVANCE_DAYS|PREMIUM_ADVANCE_DAYS|PERSONAL_PREMIUM_PRICE_LABEL|isDayLocked|FEE_EACH_PAYS_CENTS|FEE_PAY_ALL_CENTS|CANCEL_KEEP_PER_PLAYER_CENTS|service_fee_cents\(\))\b/g,
      ),
    ).toEqual([]);
  });

  it('the old wrong facts are gone, and the Premium price is only in app_rules', () => {
    expect(hits(/€4\.99|€3\.99|21 days|30 minutes before kickoff|just 2\b/g)).toEqual([]);
  });

  it('no spec 13 duration is written into code', () => {
    expect(hits(/\b\d+ (hours?|minutes?|days?|months?)\b/g)).toEqual([]);
  });

  it('no spec 13 fee is written into code', () => {
    expect(hits(/€0\.80|€0\.55|€1\.00\b|\b(80|55)\b(?= ?(cents|per player))/g)).toEqual([]);
  });
});
