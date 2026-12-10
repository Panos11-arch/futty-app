// N4c-2c: the Supabase auth emails (confirm email, reset password) are in the
// player's language, read from user metadata ("language", 'en' or 'el'). With
// no language yet, the email has both: Greek first, then English.
//
// Supabase renders these with Go templates. This file evaluates the few
// actions the templates use, the way Go does: `eq` on a missing key fails, so
// rendering for an account with no language throws if any `eq` is unguarded.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

type Node =
  | { kind: 'text'; text: string }
  | { kind: 'url' }
  | { kind: 'if'; cond: string; then: Node[]; else: Node[] };

const HAS_LANGUAGE = '.Data.language';
const IS_GREEK = 'eq .Data.language "el"';

/** Parses the template; also lists every `eq` that is not inside `{{ if .Data.language }}`. */
function parse(source: string) {
  const tokens = source.split(/(\{\{.*?\}\})/s);
  let i = 0;
  const unguarded: string[] = [];

  function block(guarded: boolean): { nodes: Node[]; end: 'else' | 'end' | 'eof' } {
    const nodes: Node[] = [];
    while (i < tokens.length) {
      const token = tokens[i++];
      const action = token.match(/^\{\{\s*(.*?)\s*\}\}$/s)?.[1];
      if (action === undefined) {
        if (token) nodes.push({ kind: 'text', text: token });
        continue;
      }
      if (action === 'else' || action === 'end') return { nodes, end: action };
      if (action === '.ConfirmationURL') {
        nodes.push({ kind: 'url' });
        continue;
      }
      const cond = action.match(/^if\s+(.*)$/s)?.[1];
      if (cond === undefined) throw new Error(`Unexpected action {{ ${action} }}`);
      if (cond !== HAS_LANGUAGE && cond !== IS_GREEK) throw new Error(`Unexpected condition ${cond}`);
      if (cond === IS_GREEK && !guarded) unguarded.push(cond);
      const then = block(guarded || cond === HAS_LANGUAGE);
      let otherwise: Node[] = [];
      if (then.end === 'else') {
        const rest = block(guarded);
        if (rest.end !== 'end') throw new Error('{{ else }} without {{ end }}');
        otherwise = rest.nodes;
      } else if (then.end !== 'end') {
        throw new Error('{{ if }} without {{ end }}');
      }
      nodes.push({ kind: 'if', cond, then: then.nodes, else: otherwise });
    }
    return { nodes, end: 'eof' };
  }

  const top = block(false);
  if (top.end !== 'eof') throw new Error(`Stray {{ ${top.end} }}`);
  return { nodes: top.nodes, unguarded };
}

const URL = 'https://futty.test/auth/v1/verify?token=abc&type=signup';

function render(source: string, language: string | undefined): string {
  const out = (nodes: Node[]): string =>
    nodes
      .map((node) => {
        if (node.kind === 'text') return node.text;
        if (node.kind === 'url') return URL;
        let holds: boolean;
        if (node.cond === HAS_LANGUAGE) holds = !!language;
        else {
          // Go: eq on a missing map key is an error, and the email fails to render.
          if (language === undefined) throw new Error('eq on a missing .Data.language');
          holds = language === 'el';
        }
        return out(holds ? node.then : node.else);
      })
      .join('');
  return out(parse(source).nodes);
}

/** What a reader sees: the body text without tags, whitespace collapsed. */
const visibleText = (html: string) =>
  html
    .replace(/<head>[\s\S]*?<\/head>/i, '')
    .replace(/<!DOCTYPE[^>]*>/i, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The subject of one template, as a TOML literal string, and its content_path. */
function configTemplate(name: string) {
  const config = read('supabase/config.toml');
  const section = config.match(
    new RegExp(`^\\[auth\\.email\\.template\\.${name}\\]\\n([\\s\\S]*?)(?=\\n\\s*\\n|\\n\\[|\\n#)`, 'm')
  )?.[1];
  if (!section) throw new Error(`No [auth.email.template.${name}] in supabase/config.toml`);
  return {
    subject: section.match(/^subject = '([^'\n]*)'$/m)?.[1],
    contentPath: section.match(/^content_path = "([^"\n]*)"$/m)?.[1],
  };
}

const FOOTER = 'Futty · support@futty.app';

const EMAILS = {
  confirmation: {
    file: 'supabase/templates/confirmation.html',
    en: [
      'Welcome to Futty',
      'Tap the button to confirm your email and start playing.',
      'Confirm email',
      "If you didn't sign up for Futty, ignore this email.",
    ],
    el: [
      'Καλώς ήρθες στο Futty',
      'Πάτα το κουμπί για να επιβεβαιώσεις το email σου και να ξεκινήσεις να παίζεις.',
      'Επιβεβαίωση email',
      'Αν δεν έκανες εγγραφή στο Futty, αγνόησε αυτό το email.',
    ],
    subject: {
      el: 'Επιβεβαίωσε το email σου στο Futty',
      en: 'Confirm your Futty email',
      none: 'Επιβεβαίωσε το email σου · Confirm your email',
    },
  },
  recovery: {
    file: 'supabase/templates/recovery.html',
    en: [
      'Reset your password',
      'Tap the button to choose a new password.',
      'Choose a new password',
      "If you didn't ask for this, ignore this email. Your password stays the same.",
    ],
    el: [
      'Νέος κωδικός πρόσβασης',
      'Πάτα το κουμπί για να διαλέξεις νέο κωδικό.',
      'Διάλεξε νέο κωδικό',
      'Αν δεν το ζήτησες εσύ, αγνόησε αυτό το email. Ο κωδικός σου δεν αλλάζει.',
    ],
    subject: {
      el: 'Άλλαξε τον κωδικό σου στο Futty',
      en: 'Reset your Futty password',
      none: 'Νέος κωδικός · Reset your password',
    },
  },
} as const;

const button = (html: string) => html.match(/<a\b[^>]*>/g) ?? [];

describe.each(Object.entries(EMAILS))('the %s email', (name, email) => {
  const html = read(email.file);

  it('is wired up in supabase/config.toml', () => {
    expect(configTemplate(name).contentPath).toBe(`./${email.file}`);
  });

  it('checks .Data.language exists before every eq', () => {
    expect(parse(html).unguarded).toEqual([]);
    expect(parse(configTemplate(name).subject ?? '').unguarded).toEqual([]);
  });

  it('is in Greek for a Greek account, with the link on the button', () => {
    const out = render(html, 'el');
    expect(visibleText(out)).toBe([...email.el, FOOTER].join(' '));
    expect(button(out)).toHaveLength(1);
    expect(button(out)[0]).toContain(`href="${URL}"`);
  });

  it('is in English for an English account, with the link on the button', () => {
    const out = render(html, 'en');
    expect(visibleText(out)).toBe([...email.en, FOOTER].join(' '));
    expect(button(out)).toHaveLength(1);
    expect(button(out)[0]).toContain(`href="${URL}"`);
  });

  it('has Greek, a line, then English when the account has no language yet', () => {
    const out = render(html, undefined);
    expect(visibleText(out)).toBe([...email.el, ...email.en, FOOTER].join(' '));
    expect(out).toMatch(/border-top:\s*1px solid #e5e7eb/);
    const buttons = button(out);
    expect(buttons).toHaveLength(2);
    buttons.forEach((a) => expect(a).toContain(`href="${URL}"`));
  });

  it('has its subject in the same language', () => {
    const subject = configTemplate(name).subject;
    expect(subject).toBeDefined();
    expect(render(subject!, 'el')).toBe(email.subject.el);
    expect(render(subject!, 'en')).toBe(email.subject.en);
    expect(render(subject!, undefined)).toBe(email.subject.none);
  });

  it('uses inline styles only, with no images or scripts', () => {
    expect(html).not.toMatch(/<style\b/i);
    expect(html).not.toMatch(/<img\b/i);
    expect(html).not.toMatch(/<script\b/i);
    expect(html).not.toMatch(/<link\b/i);
  });

  it('draws the button in Futty green, with the layout from the prompt', () => {
    const a = button(render(html, 'en'))[0];
    expect(a).toMatch(/background-color:\s*#00FF9C/);
    expect(a).toMatch(/color:\s*#111827/);
    expect(a).toMatch(/font-weight:\s*(bold|700)/);
    expect(a).toMatch(/border-radius:\s*12px/);
    expect(a).toMatch(/padding:\s*14px 24px/);
    expect(html).toContain("font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif");
    expect(html).toMatch(/max-width:\s*480px/);
  });
});
