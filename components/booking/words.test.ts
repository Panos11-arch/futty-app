// S23a, the words pass for booking and money (spec 15, 0.7 "Words and UX
// rules"): every player- and venue-facing line in the booking, payment, venue
// and Premium files follows the Words rules.
//  - Any line on screen: one line of at most 10 words.
//  - A button: 1-3 words, starting with a verb.
//  - A heading: 1-3 words.
// It reads the source, so a new string in these files is checked without
// anyone adding it here. A ${...} counts as one word; an amount or a name is
// one word on screen too.
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ROOT = path.resolve(__dirname, '../..');

/** The files S23a owns (docs: the S23a prompt). Tests, mocks and test helpers
 *  never reach a screen. */
const FILES = [
  'app/book.tsx',
  'app/booking',
  'app/booking-payment.tsx',
  'app/booking-after-pay.tsx',
  'app/my-bookings.tsx',
  'app/losers-pay-leave.tsx',
  'app/find-opponent.tsx',
  'app/opponent-offer.tsx',
  'app/opposition-invite.tsx',
  'app/saved-search.tsx',
  'app/next-game.tsx',
  'app/venue',
  'app/my-venues.tsx',
  'app/account/payments',
  'app/account/saved-searches.tsx',
  'app/premium-plan.tsx',
  'app/account/premium.tsx',
  'components/booking',
  'components/venue',
  'components/offers',
  'components/premium',
  'lib/booking-errors.ts',
];

function expand(rel: string): string[] {
  const abs = path.join(ROOT, rel);
  if (fs.statSync(abs).isFile()) return [rel];
  return fs
    .readdirSync(abs, { withFileTypes: true })
    .flatMap((e) => expand(`${rel}/${e.name}`))
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$|\.mock\.ts$|setup-test-helpers\.tsx$/.test(f));
}

const SOURCES = [
  ...FILES,
  ...fs
    .readdirSync(path.join(ROOT, 'app'))
    .filter((f) => /^venue-.*\.tsx$/.test(f))
    .map((f) => `app/${f}`),
].flatMap(expand);

type Found = { where: string; text: string; prop: string; element: string };

/** Never on screen: read by VoiceOver, or ids and keys. */
const SILENT_PROPS = new Set(['accessibilityLabel', 'accessibilityHint', 'testID', 'key', 'merchantDisplayName']);

const isProse = (t: string) => /[A-Za-z]/.test(t) && (/\s/.test(t.trim()) || /^[A-Z]/.test(t.trim()));
/** 'id, name, base_pitches': a select list, not words. */
const isColumnList = (t: string) => /^[a-z_0-9]+(\s*,\s*[a-z_0-9.()!:*]+)+$/.test(t.trim());

export function wordCount(line: string): number {
  return line.trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

function tagName(node: ts.JsxOpeningLikeElement) {
  return node.tagName.getText();
}

/** The prop and element a string is the value of, through ?:, ??, || and (). */
function owner(node: ts.Node): { prop: string; element: string } {
  let n: ts.Node = node;
  while (n.parent) {
    const p = n.parent;
    if (ts.isJsxAttribute(p)) return { prop: p.name.getText(), element: tagName(p.parent.parent) };
    if (ts.isPropertyAssignment(p) && p.initializer === n) {
      const obj = p.parent;
      const attr = obj.parent && ts.isJsxExpression(obj.parent) ? obj.parent.parent : undefined;
      const element = attr && ts.isJsxAttribute(attr) ? `${tagName(attr.parent.parent)}.${attr.name.getText()}` : '';
      return { prop: p.name.getText(), element };
    }
    if (
      ts.isConditionalExpression(p) ||
      ts.isParenthesizedExpression(p) ||
      ts.isJsxExpression(p) ||
      ts.isAsExpression(p) ||
      (ts.isBinaryExpression(p) && ['??', '||', '&&'].includes(p.operatorToken.getText()))
    ) {
      n = p;
      continue;
    }
    break;
  }
  return { prop: '', element: '' };
}

function skipped(node: ts.Node): boolean {
  const p = node.parent;
  if (!p) return false;
  if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isLiteralTypeNode(p) || ts.isCaseClause(p)) return true;
  if (ts.isPropertyAssignment(p) && p.name === node) return true;
  if (ts.isElementAccessExpression(p)) return true;
  if (ts.isBinaryExpression(p) && ['===', '!=='].includes(p.operatorToken.getText())) return true;
  if (ts.isCallExpression(p) && /(^require$|^jest\.|\.(rpc|from|select|eq|order|channel|on|in|is|neq)$)/.test(p.expression.getText()))
    return true;
  return false;
}

function strings(rel: string): Found[] {
  const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const file = ts.createSourceFile(rel, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out: Found[] = [];
  const add = (node: ts.Node, text: string, prop: string, element: string) => {
    const t = text.replace(/\s+/g, ' ').trim();
    if (!isProse(t) || isColumnList(t) || SILENT_PROPS.has(prop)) return;
    const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
    out.push({ where: `${rel}:${line}`, text: t, prop, element });
  };
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      const el = node.parent;
      // A JSX text sits beside {…} parts of the same line: read the whole line.
      if (node.text.trim() && ts.isJsxElement(el)) {
        const line = el.children
          .map((c) => (ts.isJsxText(c) ? c.text : ts.isJsxExpression(c) ? ' x ' : ''))
          .join('');
        if (el.children.find((c) => ts.isJsxText(c) && c.text.trim()) === node)
          add(node, line, 'text', tagName(el.openingElement));
      }
    } else if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && !skipped(node)) {
      const o = owner(node);
      add(node, node.text, o.prop, o.element);
    } else if (ts.isTemplateExpression(node) && !skipped(node)) {
      const o = owner(node);
      add(node, [node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join(' x '), o.prop, o.element);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return out;
}

const ALL = SOURCES.flatMap(strings);

/** Longer than 10 words on purpose. The "Rules" link on the payment sheet
 *  opens spec 13's cancellation rules in full (spec 15 0.7, place 2): these are
 *  the rules themselves, as Terms would hold them, not screen copy. */
const RULES_SHEET: string[] = [
  'Cancel for a full refund until x after paying or x before kickoff, whichever comes first.',
  'After that, until x before kickoff, x is kept for each player paid for and the rest becomes credit at this venue. Paying the pitch in cash, only the service fee is at stake.',
];

/** Buttons whose words are the agreed screens' own (README, "Futty App Screens"). */
const SCREEN_BUTTONS: Record<string, string> = {
  'Find me an opponent': '05-find-a-match.jpg',
  Directions: '03-venue-book-tab.jpg',
  Website: '03-venue-book-tab.jpg',
};

/** Headings whose words are the agreed screens' own. */
const SCREEN_HEADINGS: Record<string, string> = {
  '6 v 6 on 5-a-side pitches': '23-venue-dashboard-today.jpg',
};

/** A disabled button that states why it can't be pressed: a block (spec 15
 *  0.7, place 3), not an action. */
const BLOCK_STATES = new Set(['Not taking bookings yet']);

/** The first word of every button in these files: what it does. */
const VERBS = new Set(
  (
    'Accept Add Ask Back Block Book Browse Buy Call Cancel Change Check Choose Clear Close Confirm Continue Create Decline ' +
    'Delete Edit Export Find Finish Flag Get Go Hold Invite Join Keep Leave Make Manage Mark Move Offer Open Pay Post ' +
    'Publish Pull Redeem Remove Request Reset Restore Run Save Search See Send Set Share Show Start Stay Stop Switch ' +
    'Try Undo Unpublish Update Upgrade Use View Withdraw Play Skip Suggest Settle Reopen Tick Collect Clear'
  ).split(' '),
);

const BUTTON_PROPS = new Set(['actionLabel', 'confirmLabel']);
const isButton = (f: Found) =>
  BUTTON_PROPS.has(f.prop) ||
  (f.prop === 'label' && /^(Button|.*\.action|.*\.actions|.*\.primaryAction|.*\.secondaryAction)$/.test(f.element)) ||
  (f.prop === 'text' && f.element === 'Button');

const HEADING_ELEMENTS = /^(SectionHeader|Sheet|Banner|EmptyState|Stack\.Screen\.options)$/;
const isHeading = (f: Found) => f.prop === 'title' && HEADING_ELEMENTS.test(f.element);

describe('S23a words', () => {
  it('reads every S23a file', () => {
    expect(SOURCES).toEqual(
      expect.arrayContaining([
        'app/book.tsx',
        'app/venue-dashboard.tsx',
        'components/booking/checkout-view.tsx',
        'components/venue/booking-sheet.tsx',
        'components/premium/plans-view.tsx',
        'lib/booking-errors.ts',
      ]),
    );
    expect(ALL.length).toBeGreaterThan(500);
  });

  it('counts words as spec 15 does', () => {
    expect(wordCount('Pay x')).toBe(2);
    expect(wordCount("6 v 6 isn't offered here. Book 5 v 5.")).toBe(10);
    expect(wordCount('Pitch 2 · 5-a-side')).toBe(3);
  });

  it('every line on screen is at most 10 words', () => {
    const long = ALL.filter((f) => wordCount(f.text) > 10 && !RULES_SHEET.includes(f.text)).map(
      (f) => `${f.where}: ${f.text}`,
    );
    expect(long).toEqual([]);
  });

  it('every button is 1-3 words and starts with a verb', () => {
    const bad = ALL.filter(isButton)
      .filter((f) => !(f.text in SCREEN_BUTTONS) && !BLOCK_STATES.has(f.text))
      .filter((f) => wordCount(f.text) > 3 || !VERBS.has(f.text.split(/[\s,:]/)[0]))
      .map((f) => `${f.where}: ${f.text}`);
    expect(bad).toEqual([]);
  });

  it('every heading is 1-3 words', () => {
    const bad = ALL.filter(isHeading)
      .filter((f) => !(f.text in SCREEN_HEADINGS))
      .filter((f) => wordCount(f.text) > 3)
      .map((f) => `${f.where}: ${f.text}`);
    expect(bad).toEqual([]);
  });

  it('the rules sheet lines are still in the app, word for word', () => {
    const texts = new Set(ALL.map((f) => f.text));
    for (const line of RULES_SHEET) expect(texts).toContain(line);
  });
});
