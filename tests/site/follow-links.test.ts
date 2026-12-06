// R5c (spec 05 section 17): the website's footer has the same Follow Futty
// links as the app's Account menu and Help, read from lib/follow-futty.ts, on
// every page under site/ and on the marketing homepage (site-marketing/).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { FOLLOW_LINKS } from '@/lib/follow-futty';

const ROOT = join(__dirname, '..', '..');

function pages(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = join(dir, entry.name);
    if (entry.isDirectory()) return pages(rel);
    return entry.name.endsWith('.html') ? [rel] : [];
  });
}

const ALL = [...pages('site'), join('site-marketing', 'index.html')];

function footer(file: string): string {
  const source = readFileSync(join(ROOT, file), 'utf8');
  const match = source.match(/<footer[\s\S]*?<\/footer>/);
  if (!match) throw new Error(`${file} has no footer`);
  return match[0];
}

/** The social links anywhere in a page, in order. */
function socialLinks(source: string): string[] {
  return [...source.matchAll(/href="(https:\/\/www\.(?:instagram|facebook)\.com[^"]*)"/g)].map((m) => m[1]);
}

describe("the website's Follow Futty links match the app", () => {
  it('checks every page', () => {
    expect(ALL.length).toBeGreaterThanOrEqual(9);
  });

  it.each(ALL)("%s: the footer links the app's Instagram and Facebook, in that order", (file) => {
    const foot = footer(file);
    expect(socialLinks(foot)).toEqual(FOLLOW_LINKS.map((l) => l.url));
    for (const link of FOLLOW_LINKS) expect(foot).toContain(`href="${link.url}" aria-label="${link.site}"`);
  });

  it.each(ALL)('%s: no other Instagram or Facebook link anywhere on the page', (file) => {
    const urls = FOLLOW_LINKS.map((l) => l.url);
    for (const href of socialLinks(readFileSync(join(ROOT, file), 'utf8'))) expect(urls).toContain(href);
  });
});
