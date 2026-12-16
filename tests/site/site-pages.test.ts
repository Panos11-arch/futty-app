// The futty.app website (site/): one header and footer on every page, links
// by path, support@futty.app as the only contact address, https://futty.app/
// as the primary domain, no external scripts or fonts, no launch date, and
// no forms and no outside services on the homepage.
//
// The website is public again (decided by Panos, 16 December): the new
// homepage replaces the private "Coming soon" page and site-marketing/. Its
// waitlist and venue sign-up forms are left out until the privacy policy
// covers them; venues email support@futty.app.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { FOLLOW_LINKS } from '@/lib/follow-futty';

const ROOT = join(__dirname, '..', '..');
const SITE = join(ROOT, 'site');

function read(page: string): string {
  return readFileSync(join(SITE, page, 'index.html'), 'utf8');
}

/** The homepage, https://futty.app/. */
const home = read('');
/** S20A (c): what futty.app/i/<code> shows where the app isn't installed. */
const invitePage = read('i');
const PAGES = ['privacy', 'terms', 'el/privacy', 'el/terms', 'support', 'cookies'];
const GREEK = new Set(['el/privacy', 'el/terms']);

/** The page without its inline script (the homepage's dictionaries and code). */
function markup(source: string): string {
  return source.replace(/<script>[\s\S]*?<\/script>/g, '');
}

function hrefs(source: string): string[] {
  return [...markup(source).matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
}

/** Every text file under site/ (pages, stylesheet), by path. */
function siteTextFiles(dir: string = SITE): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return siteTextFiles(path);
    return /\.(html|css|js|json|txt|xml|svg|webmanifest)$/.test(entry.name) ? [path] : [];
  });
}

describe('the whole site', () => {
  const files = siteTextFiles();

  it('has text files to check', () => {
    expect(files.length).toBeGreaterThanOrEqual(8);
  });

  it.each(files.map((f) => [f.slice(SITE.length + 1)]))('%s never contains mail@futty.app', (file) => {
    expect(readFileSync(join(SITE, file), 'utf8')).not.toContain('mail@futty.app');
  });

  it.each(files.map((f) => [f.slice(SITE.length + 1)]))('%s uses https://futty.app/, never www.futty.app', (file) => {
    expect(readFileSync(join(SITE, file), 'utf8')).not.toContain('www.futty.app');
  });
});

describe('every page', () => {
  it.each(PAGES)('%s has the shared header and footer', (page) => {
    const source = read(page);
    const homeUrl = GREEK.has(page) ? '/?lang=el' : '/';
    const legal = GREEK.has(page) ? '/el/' : '/';
    expect(source).toContain('<link rel="stylesheet" href="/style.css">');
    expect(source).toContain(`<a class="brandmark" href="${homeUrl}"><img src="/img/logo.png" alt="">Futty</a>`);
    for (const anchor of ['features', 'programme', 'venues']) {
      expect(source).toContain(`<a class="lnk" href="${homeUrl}#${anchor}">`);
    }
    for (const link of [`${legal}terms/`, `${legal}privacy/`, '/cookies/', '/support/']) {
      expect(source).toContain(`<a class="foot-link" href="${link}">`);
    }
    expect(source).toContain('<a class="foot-link" href="mailto:support@futty.app">support@futty.app</a>');
  });

  it.each(['', 'i', ...PAGES])('%s links the site by path, never to .html files', (page) => {
    for (const href of hrefs(read(page))) {
      expect(href).not.toMatch(/\.html($|[?#])/);
    }
  });

  it.each(['', 'i', ...PAGES])('%s loads no external script, stylesheet or font', (page) => {
    const source = read(page);
    expect(source).not.toMatch(/<script[^>]+src=/);
    expect(source).not.toMatch(/<link[^>]+rel="stylesheet"[^>]+href="https?:/);
    expect(source).not.toMatch(/fonts\.googleapis|fonts\.gstatic|@import/);
  });

  it('every image and font the pages use is served from site/', () => {
    const css = readFileSync(join(SITE, 'style.css'), 'utf8');
    const refs = [home, invitePage, css, ...PAGES.map(read)].flatMap((s) => [
      ...[...s.matchAll(/(?:src|href|data-src)="\/?((?:img|fonts)\/[^"]+)"/g)].map((m) => m[1]),
      ...[...s.matchAll(/url\(\/?((?:img|fonts)\/[^)]+)\)/g)].map((m) => m[1]),
    ]);
    expect(refs.length).toBeGreaterThan(20);
    for (const ref of new Set(refs)) {
      expect(existsSync(join(SITE, ref))).toBe(true);
    }
  });
});

// S20A (c): futty.app/i/<code> opens the app where it's installed (#252's link
// files); elsewhere Netlify serves this page for every /i/ path.
describe('the invite link page (/i/)', () => {
  const STORES = [
    'https://apps.apple.com/app/id6797282773',
    'https://play.google.com/store/apps/details?id=com.panosalepis.futtyapp',
  ];

  it('has the site’s plain layout and style, and asks search engines not to list it', () => {
    expect(invitePage).toContain('<meta name="robots" content="noindex">');
    expect(invitePage).toContain('<link rel="stylesheet" href="/style.css">');
    expect(invitePage).toContain('<a class="brandmark" href="/"><img src="/img/logo.png" alt="">Futty</a>');
    expect(invitePage).toContain('<main class="soon">');
    expect(invitePage).toContain('<img src="/img/logo.png" alt="Futty">');
  });

  // The code is kept only when the app opens from the link: someone who
  // installs from this page has to open the link again to send the request.
  it('says to open the link again, under the store buttons', () => {
    const line = '<p>Already installed? Open your link again.</p>';
    expect(invitePage).toContain(line);
    expect(invitePage.indexOf(line)).toBeGreaterThan(invitePage.indexOf('play.google.com'));
    expect(invitePage.indexOf(line)).toBeGreaterThan(invitePage.indexOf('apps.apple.com'));
    expect(invitePage.indexOf(line)).toBeLessThan(invitePage.indexOf('</main>'));
  });

  it('has no script at all', () => {
    expect(invitePage).not.toMatch(/<script/);
    expect(invitePage).not.toMatch(/<form|<iframe/);
  });

  it('links the App Store and Google Play as text buttons, with no badge images', () => {
    const links = hrefs(invitePage);
    for (const store of STORES) {
      expect(invitePage).toContain(`<a class="button" href="${store}">`);
      expect(links).toContain(store);
    }
    const images = [...invitePage.matchAll(/(?:src|href)="\/?(img\/[^"]+)"/g)].map((m) => m[1]);
    for (const img of images) expect(img).toMatch(/^img\/(logo\.png|favicon[^/]*|apple-touch-icon[^/]*)$/);
  });

  it('links nothing else outside the site (but Follow Futty), and the site by path', () => {
    const follow = FOLLOW_LINKS.map((l) => l.url);
    for (const href of hrefs(invitePage)) {
      if (STORES.includes(href) || follow.includes(href) || href.startsWith('mailto:')) continue;
      expect(href).toMatch(/^\//);
    }
    for (const link of ['/privacy/', '/terms/', '/cookies/', '/support/', 'mailto:support@futty.app']) {
      expect(hrefs(invitePage)).toContain(link);
    }
  });
});

describe('_redirects', () => {
  const redirects = readFileSync(join(SITE, '_redirects'), 'utf8');

  it('serves /i/* from the invite page (a rewrite, 200)', () => {
    const rules = redirects
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'))
      .map((l) => l.split(/\s+/));
    expect(rules).toContainEqual(['/i/*', '/i/index.html', '200']);
  });
});

describe('the homepage (public again, 16 December)', () => {
  const page = markup(home);

  it('can be listed by search engines and names https://futty.app/ as its address', () => {
    expect(home).not.toContain('noindex');
    expect(home).toContain('<title>Futty – Same dream. Different pitch.</title>');
    expect(home).toContain('<link rel="canonical" href="https://futty.app/">');
    expect(home).toContain('<meta property="og:url" content="https://futty.app/">');
    expect(home).toContain('<link rel="alternate" hreflang="x-default" href="https://futty.app/">');
    expect(home).toContain('<link rel="alternate" hreflang="el" href="https://futty.app/?lang=el">');
  });

  it('has the sections the other pages link to', () => {
    for (const id of ['features', 'programme', 'venues']) expect(page).toContain(`id="${id}"`);
  });

  it('links privacy and terms by path; Greek points them at /el/', () => {
    const links = hrefs(home);
    for (const link of ['/privacy/', '/terms/']) expect(links).toContain(link);
    expect(home).toContain(
      "document.querySelectorAll('a[href$=\"/privacy/\"],a[href$=\"/terms/\"]').forEach(function(a){ var base=a.getAttribute('href').replace(/^\\/el\\//,'/'); a.setAttribute('href',(lang==='el'?'/el':'')+base); });",
    );
  });

  it('gives support@futty.app as the only address, venues included', () => {
    const mailtos = page.match(/href="mailto:[^"?]*/g) ?? [];
    expect(mailtos.length).toBeGreaterThanOrEqual(3);
    for (const m of mailtos) expect(m).toBe('href="mailto:support@futty.app');
    const venues = page.slice(page.indexOf('<section class="venues'), page.indexOf('</section>', page.indexOf('<section class="venues')));
    expect(venues).toContain('href="mailto:support@futty.app?subject=');
  });

  it('has no sign-up forms and sends nothing anywhere', () => {
    expect(page).not.toMatch(/<form class="(waitlist|vform)"/);
    expect(home).not.toMatch(/web3forms|formspree|googletagmanager|fetch\(/);
    const external = [...home.matchAll(/https:\/\/([a-z0-9.-]+)\//g)].map((m) => m[1]);
    for (const host of external) expect(['futty.app', 'www.instagram.com', 'www.facebook.com']).toContain(host);
  });

  it('says the stores are coming soon, with no store links yet', () => {
    expect(home).toContain("var STORE={ ios:'', android:'' };");
    expect(page).not.toMatch(/apps\.apple\.com|play\.google\.com/);
  });
});

describe('the cookies page', () => {
  const cookies = read('cookies');
  it('has no draft banner and no placeholders', () => {
    const main = cookies.slice(cookies.indexOf('<main>'), cookies.indexOf('</main>'));
    expect(main).not.toMatch(/Draft|\[/);
    expect(main).toContain('<td data-label="Name">_ga, _ga_&lt;ID&gt;</td>');
    expect(main).toContain("Up to 2 years (Google's own documentation)");
  });
});

it('site-new/ is gone: site/ is the website', () => {
  expect(existsSync(join(ROOT, 'site-new'))).toBe(false);
});
