import '../account/mocks';

import { fireEvent, render, screen } from '@testing-library/react-native';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import HelpScreen from '@/app/account/help';
import PrivacyPolicyScreen from '@/app/account/privacy-policy';
import TermsOfUseScreen from '@/app/account/terms';

// The website (site/) is what App Store Connect and Google link to; the app
// shows its own screens. They must say the same thing. The terms are checked
// against spec 13's default rules (the app_rules migration), so a change to
// lib/terms.ts, the terms screen, the Team Premium flag or the default rules
// needs site/terms/index.html updated too. The Greek pages (site/el/privacy,
// site/el/terms) are checked the same way against the screens on a phone set
// to Greek: the Greek policy in app/account/privacy-policy.tsx and
// lib/terms-el.ts. The support page's FAQ (site/support) is checked against
// the FAQ in Help (app/account/help.tsx): same questions, same answers, same
// order.
let mockLanguage: 'en' | 'el' = 'en';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/language', () => ({ deviceLanguage: () => mockLanguage }));
jest.mock('@/lib/use-rules', () => {
  const { SPEC_RULES: rules } = jest.requireActual<typeof import('@/lib/rules.fixtures')>('@/lib/rules.fixtures');
  return { useRules: () => ({ state: { status: 'ready', rules, fresh: true }, reload: jest.fn() }) };
});

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function clean(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** HTML to plain text: tags dropped, entities decoded, spaces collapsed. */
function plain(html: string): string {
  return clean(
    html
      .replace(/<[^>]+>/g, '')
      .replace(/&(\w+);/g, (whole, name: string) => ENTITIES[name] ?? whole)
      .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code))),
  );
}

/** The page's text blocks (h2, p, li, div) inside <main>, in order. The h1 is
 *  the page title, which the app shows in its navigation bar instead. The
 *  privacy pages' "On this website" section (<section class="website-only">)
 *  is about the website, not the app: it is left out here and checked below. */
function sitePage(page: string): string {
  return readFileSync(join(__dirname, '..', '..', 'site', page, 'index.html'), 'utf8');
}

function siteBlocks(page: string): string[] {
  const source = sitePage(page);
  const main = source
    .slice(source.indexOf('<main>'), source.indexOf('</main>'))
    .replace(/<section class="website-only"[\s\S]*?<\/section>/, '');
  return [...main.matchAll(/<(h2|p|li|div)\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => plain(m[2]));
}

/** The support page's FAQ: each <details> as [question, answer]. */
function siteFaq(): [string, string][] {
  return [...sitePage('support').matchAll(/<details>\s*<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)].map(
    (m) => [plain(m[1]), plain(m[2])],
  );
}

/** The part of a rendered node (screen.toJSON()) the walk below reads. */
type RenderedNode = {
  type: string;
  props?: { accessibilityState?: { expanded?: boolean } };
  children: (RenderedNode | string)[] | null;
};

/** Help's FAQ, every item opened: each DocFAQ as [question, answer]. */
async function appFaq(): Promise<[string, string][]> {
  await render(<HelpScreen />);
  for (const item of screen.getAllByRole('button', { expanded: false })) await fireEvent.press(item);
  const faq: [string, string][] = [];
  const textOf = (node: RenderedNode | string): string =>
    typeof node === 'string' ? node : (node.children ?? []).map(textOf).join('');
  const textsIn = (node: RenderedNode | string, out: string[]) => {
    if (typeof node === 'string') return;
    if (node.type === 'Text') out.push(clean(textOf(node)));
    else (node.children ?? []).forEach((child) => textsIn(child, out));
  };
  const walk = (node: RenderedNode | RenderedNode[] | string | null) => {
    if (node === null || typeof node === 'string') return;
    if (Array.isArray(node)) return node.forEach(walk);
    if (node.props?.accessibilityState?.expanded !== undefined) {
      const texts: string[] = [];
      textsIn(node, texts);
      faq.push([texts[0], texts[1]]);
      return;
    }
    (node.children ?? []).forEach(walk);
  };
  walk(screen.toJSON() as RenderedNode | RenderedNode[] | null);
  return faq;
}

/** Each piece of text the screen renders, in order. */
function appBlocks(): string[] {
  const blocks: string[] = [];
  const textOf = (node: RenderedNode | string): string =>
    typeof node === 'string' ? node : (node.children ?? []).map(textOf).join('');
  const walk = (node: RenderedNode | RenderedNode[] | string | null) => {
    if (node === null || typeof node === 'string') return;
    if (Array.isArray(node)) return node.forEach(walk);
    if (node.type === 'Text') {
      blocks.push(clean(textOf(node)));
      return;
    }
    (node.children ?? []).forEach(walk);
  };
  walk(screen.toJSON());
  return blocks.filter(Boolean);
}

beforeEach(() => {
  mockLanguage = 'en';
});

describe('futty.app says what the app says', () => {
  it('privacy policy', async () => {
    await render(<PrivacyPolicyScreen />);
    expect(appBlocks()).toContain('Last updated: December 2026');
    expect(siteBlocks('privacy')).toEqual(appBlocks());
  });

  it('terms of use, with spec 13 amounts', async () => {
    await render(<TermsOfUseScreen />);
    const blocks = appBlocks();
    expect(blocks).toContain('Futty adds a €0.45 service fee for each player, however you pay.');
    // Brought up to date (Panos, 11 December): La Rouleta, orders, awards.
    expect(blocks).toEqual(expect.arrayContaining(['La Rouleta', 'Food and drink orders', 'Awards']));
    expect(blocks.some((b) => b.includes('Sign-ups close 24 hours before kickoff.'))).toBe(true);
    expect(siteBlocks('terms')).toEqual(blocks);
  });
});

describe('futty.app/support says what Help says', () => {
  it('the same FAQ: questions, answers and order', async () => {
    const faq = await appFaq();
    expect(faq.length).toBeGreaterThan(0);
    for (const [question, answer] of faq) expect(question && answer).toBeTruthy();
    expect(siteFaq()).toEqual(faq);
  });
});

describe('futty.app/el says what the app says on a phone set to Greek', () => {
  beforeEach(() => {
    mockLanguage = 'el';
  });

  it('privacy policy', async () => {
    await render(<PrivacyPolicyScreen />);
    const blocks = appBlocks();
    expect(blocks).toContain('Τελευταία ενημέρωση: Δεκέμβριος 2026');
    expect(siteBlocks('el/privacy')).toEqual(blocks);
  });

  it('terms of use (lib/terms-el.ts), with spec 13 amounts', async () => {
    await render(<TermsOfUseScreen />);
    const blocks = appBlocks();
    expect(blocks).toContain('Το Futty προσθέτει χρέωση υπηρεσίας 0,45 € για κάθε παίκτη, με όποιον τρόπο κι αν πληρώσετε.'); // blocks turn the non-breaking space into a plain one
    expect(blocks).toEqual(expect.arrayContaining(['La Rouleta', 'Παραγγελίες φαγητού και ποτού', 'Βραβεία']));
    expect(siteBlocks('el/terms')).toEqual(blocks);
  });
});

describe('the English and Greek pages link to each other', () => {
  it.each([
    ['privacy', 'el/privacy', '../el/privacy/', '../../privacy/'],
    ['terms', 'el/terms', '../el/terms/', '../../terms/'],
  ])('%s', (en, el, toGreek, toEnglish) => {
    expect(sitePage(en)).toContain('<html lang="en">');
    expect(sitePage(el)).toContain('<html lang="el">');
    expect(sitePage(en)).toContain(`<a href="${toGreek}" lang="el" hreflang="el">Ελληνικά</a>`);
    expect(sitePage(el)).toContain(`<a href="${toEnglish}" lang="en" hreflang="en">English</a>`);
  });

  it('give support@futty.app as the contact', () => {
    for (const page of ['privacy', 'el/privacy', 'terms', 'el/terms']) {
      expect(sitePage(page)).toContain('<a href="mailto:support@futty.app">support@futty.app</a>');
    }
  });
});

describe('the website-only section', () => {
  it.each([
    ['privacy', 'On this website'],
    ['el/privacy', 'Σε αυτόν τον ιστότοπο'],
  ])('%s has it, naming the website data and its providers', (page, heading) => {
    const section = sitePage(page).match(/<section class="website-only"[\s\S]*?<\/section>/)?.[0] ?? '';
    expect(section).toContain(`<h2 id="on-this-website">${heading}</h2>`);
    expect(section).toContain('Formspree');
    expect(section).toContain('Google Analytics');
    // Four rows of website data: waitlist, venue form, analytics with consent, browser settings.
    expect(section.match(/<tr><td\b/g)).toHaveLength(4);
  });

  it('is on the privacy pages only', () => {
    for (const page of ['terms', 'el/terms', 'support', 'cookies']) {
      expect(sitePage(page)).not.toContain('website-only');
    }
  });
});
