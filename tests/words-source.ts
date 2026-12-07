// The Words rules (redesign S23, spec 15 0.7 "Words and UX rules"), read from
// the source so a new string in a checked file is caught without anyone adding
// it to a list:
//  - Any line on screen: one line of at most 10 words.
//  - A button: 1-3 words, starting with a verb.
//  - A heading: 1-3 words.
// A ${...} or {...} counts as one word; an amount or a name is one word on
// screen too. Strings VoiceOver reads (accessibilityLabel) and ids are skipped.
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

export const ROOT = path.resolve(__dirname, '..');

const isSource = (f: string) =>
  /\.tsx?$/.test(f) && !/\.test\.tsx?$|\.mock\.tsx?$|setup-test-helpers\.tsx$|\.d\.ts$/.test(f);

/** Every source file under each path (a file or a folder), tests and mocks left out. */
export function expand(rel: string): string[] {
  const abs = path.join(ROOT, rel);
  if (fs.statSync(abs).isFile()) return [rel];
  return fs
    .readdirSync(abs, { withFileTypes: true })
    .flatMap((e) => expand(`${rel}/${e.name}`))
    .filter(isSource);
}

export type Found = { where: string; text: string; prop: string; element: string };

/** Never on screen: read by VoiceOver, or ids and keys. */
const SILENT_PROPS = new Set([
  'accessibilityLabel',
  'accessibilityHint',
  'testID',
  'key',
  'nativeID',
  'merchantDisplayName',
]);

const isProse = (t: string) => /[A-Za-z]/.test(t) && (/\s/.test(t.trim()) || /^[A-Z]/.test(t.trim()));
/** 'id, name, base_pitches': a select list, not words. */
const isColumnList = (t: string) => /^[a-z_0-9]+(\s*,\s*[a-z_0-9.()!:*]+)+$/.test(t.trim());
/** 'M8 2 L16 2 Q20 6 …': an SVG path, not words. */
const isSvgPath = (t: string) => /^[MLHVCSQTAZ][\d\s.,MLHVCSQTAZ-]+$/i.test(t.trim()) && /\d/.test(t);
/** 'id, name, team:teams(id, name)' and similar PostgREST selects. */
const isSelect = (t: string) => /^[a-z_0-9*]+(\s*,|\s*:)/.test(t.trim()) && !/[.!?]$/.test(t.trim()) && /[(,]/.test(t);

export function wordCount(line: string): number {
  return line
    .trim()
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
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
  if (ts.isBinaryExpression(p) && ['===', '!==', '==', '!='].includes(p.operatorToken.getText())) return true;
  if (
    ts.isCallExpression(p) &&
    /(^require$|^jest\.|\.(rpc|from|select|eq|order|channel|on|in|is|neq|or|filter|ilike|like|match|includes|startsWith|endsWith|test|getItem|setItem|removeItem)$|^console\.)/.test(
      p.expression.getText(),
    )
  )
    return true;
  return false;
}

/** Words VoiceOver reads: skipped by the Words rules, but still words to
 *  translate (N4b-0's English list asks for them with { spoken: true }). */
const SPOKEN_PROPS = new Set(['accessibilityLabel', 'accessibilityHint']);

/** Every piece of prose in one source file, with where it sits. */
export function stringsIn(rel: string): Found[] {
  return collect(rel, false);
}

/** stringsIn, plus the words VoiceOver reads (N4b-0's English list). */
export function spokenStringsIn(rel: string): Found[] {
  return collect(rel, true);
}

function collect(rel: string, spoken: boolean): Found[] {
  const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const file = ts.createSourceFile(rel, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out: Found[] = [];
  const add = (node: ts.Node, text: string, prop: string, element: string) => {
    // '3/5–7' or '2–1' is one word on screen.
    const t = text
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\bx ?[/–] ?(?=x\b)/g, '');
    if (!isProse(t) || isColumnList(t) || isSelect(t) || isSvgPath(t)) return;
    if (SILENT_PROPS.has(prop) && !(spoken && SPOKEN_PROPS.has(prop))) return;
    const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
    out.push({ where: `${rel}:${line}`, text: t, prop, element });
  };
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      const el = node.parent;
      // A JSX text sits beside {…} parts of the same line: read the whole line.
      if (node.text.trim() && ts.isJsxElement(el)) {
        const line = el.children.map((c) => (ts.isJsxText(c) ? c.text : ts.isJsxExpression(c) ? ' x ' : '')).join('');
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

/** The first word of a button: what it does. */
export const VERBS = new Set(
  (
    'Accept Add Ask Back Block Book Browse Buy Call Cancel Change Check Choose Clear Close Confirm Continue Create Decline ' +
    'Delete Edit Export Find Finish Flag Get Go Hold Invite Join Keep Leave Make Manage Mark Move Offer Open Pay Post ' +
    'Publish Pull Redeem Remove Request Reset Restore Run Save Search See Send Set Share Show Start Stay Stop Switch ' +
    'Try Undo Unpublish Update Upgrade Use View Withdraw Play Skip Suggest Settle Reopen Tick Collect Log Vote Rate ' +
    'Follow Unfollow Message Reply Report Unblock Mute Unmute Pick Submit Sign Enter Apply Load Retry Upload Take ' +
    'Draw Swap Hide Reveal Guess Give Rematch Tap Copy Approve Reject Dispute Agree Note Nominate Notify Balance ' +
    'Widen Unfriend Register Watch Build Scan Resolve Auto-fill Invite Like Comment Pin Unpin Remind Challenge'
  ).split(' '),
);

const BUTTON_PROPS = new Set(['actionLabel', 'confirmLabel', 'cancelLabel', 'buttonLabel', 'ctaLabel']);
export const isButton = (f: Found) =>
  BUTTON_PROPS.has(f.prop) ||
  (f.prop === 'label' && /^(Button|.*\.action|.*\.actions|.*\.primaryAction|.*\.secondaryAction)$/.test(f.element)) ||
  (f.prop === 'text' && f.element === 'Button');

const HEADING_ELEMENTS = /^(SectionHeader|Sheet|Banner|EmptyState|Stack\.Screen\.options|ScreenHeader)$/;
export const isHeading = (f: Found) =>
  (f.prop === 'title' && HEADING_ELEMENTS.test(f.element)) || (f.prop === 'headerTitle' && /Stack\.Screen/.test(f.element));
