// e2e fixes (1 December run): iOS showed "Sign in to your Apple Account"
// over the sign-in screen of a simulator with no Apple Account, so every
// iPhone flow failed. expo-iap's AppDelegate subscriber made OpenIAP's
// StoreKit module at launch (didFinishLaunching), which starts StoreKit's
// purchase-intent listener before anyone asked for Premium. The patch
// (patches/expo-iap+5.0.0.patch) drops that subscriber: StoreKit starts when
// a Premium screen connects (useIAP), never at launch or on sign-in.
//
// These checks keep anything Apple-account related (StoreKit, Declared Age
// Range) out of the launch and the sign-in screen. Sign in with Apple's
// sheet opens only on its button (tests/auth/sign-in.test.tsx).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const ROOT = join(__dirname, '..', '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

/** Every expo module in node_modules (and modules/) with its iOS AppDelegate subscribers. */
function launchSubscribers(): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const look = (dir: string) => {
    const config = join(dir, 'expo-module.config.json');
    if (!existsSync(config)) return;
    const json = JSON.parse(readFileSync(config, 'utf8'));
    const subs: string[] = [...(json.apple?.appDelegateSubscribers ?? []), ...(json.ios?.appDelegateSubscribers ?? [])];
    if (subs.length) out.set(dir.slice(ROOT.length + 1).replace(/\\/g, '/'), subs);
  };
  for (const base of ['node_modules', 'modules']) {
    const top = join(ROOT, base);
    if (!existsSync(top)) continue;
    for (const name of readdirSync(top)) {
      if (name.startsWith('@')) {
        for (const sub of readdirSync(join(top, name))) look(join(top, name, sub));
      } else look(join(top, name));
    }
  }
  return out;
}

/** The static imports of a file (import ... from / import '...'), not lazy require()s. */
function staticImports(file: string): string[] {
  const src = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  return [...src.matchAll(/^\s*(?:import|export)\s+(?:type\s+)?(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)]
    .filter((m) => !/^\s*(?:import|export)\s+type\s/.test(m[0]))
    .map((m) => m[1]);
}

function resolveLocal(spec: string, from: string): string | null {
  const base = spec.startsWith('@/') ? join(ROOT, spec.slice(2)) : spec.startsWith('.') ? join(dirname(from), spec) : null;
  if (!base) return null;
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) {
    if (/\.(ts|tsx)$/.test(candidate) && existsSync(candidate)) return candidate;
  }
  return null;
}

/** Every package and local file loaded, at launch, from these entry files. */
function loadedFrom(entries: string[]): { packages: Set<string>; files: Set<string> } {
  const packages = new Set<string>();
  const files = new Set<string>();
  const queue = entries.map((e) => join(ROOT, e));
  while (queue.length) {
    const file = queue.pop()!;
    if (files.has(file)) continue;
    files.add(file);
    for (const spec of staticImports(file)) {
      const local = resolveLocal(spec, file);
      if (local) queue.push(local);
      else if (!spec.startsWith('.') && !spec.startsWith('@/')) packages.add(spec);
    }
  }
  return { packages, files: new Set([...files].map((f) => f.slice(ROOT.length + 1).replace(/\\/g, '/'))) };
}

describe('nothing Apple-account related runs at launch or on the sign-in screen', () => {
  it('expo-iap is patched: no AppDelegate subscriber, so StoreKit never starts at launch', () => {
    expect(pkg.scripts.postinstall).toBe('patch-package');
    expect(pkg.dependencies['expo-iap']).toBe('^5.0.0');
    const patch = readFileSync(join(ROOT, 'patches', 'expo-iap+5.0.0.patch'), 'utf8');
    expect(patch).toContain('node_modules/expo-iap/expo-module.config.json');
    expect(patch).toMatch(/^-\s+"ExpoIapAppDelegateSubscriber"/m);
    // And it is applied (npm ci runs patch-package).
    const config = JSON.parse(readFileSync(join(ROOT, 'node_modules', 'expo-iap', 'expo-module.config.json'), 'utf8'));
    expect(config.ios.appDelegateSubscribers).toBeUndefined();
    expect(config.ios.modules).toEqual(['ExpoIapModule']);
  });

  it('only these modules hook into the launch, none of them StoreKit or Apple Account', () => {
    expect(Object.fromEntries(launchSubscribers())).toEqual({
      'node_modules/expo-dev-launcher': ['ExpoDevLauncherAppDelegateSubscriber'],
      'node_modules/expo-file-system': ['FileSystemBackgroundSessionHandler'],
      'node_modules/expo-linking': ['LinkingAppDelegateSubscriber'],
      'node_modules/expo-notifications': ['NotificationsAppDelegateSubscriber'],
      'node_modules/expo-router': ['ExpoHeadAppDelegateSubscriber'],
      'node_modules/expo-splash-screen': ['SplashScreenAppDelegateSubscriber'],
    });
  });

  it('the root layout and the sign-in screen load no StoreKit and no age range', () => {
    const { packages, files } = loadedFrom(['app/_layout.tsx', 'app/sign-in.tsx']);
    expect(files.has('app/sign-in.tsx')).toBe(true);
    expect(files.has('lib/auth.tsx')).toBe(true); // the walk really follows imports
    expect([...packages].filter((p) => /^(expo-iap|react-native-iap)/.test(p))).toEqual([]);
    for (const banned of [
      'lib/use-premium-store-price.ts',
      'lib/declared-age-range.ts',
      'modules/declared-age-range/index.ts',
      'app/premium-plan.tsx',
      'app/account/premium.tsx',
    ]) {
      expect(files.has(banned)).toBe(false);
    }
  });

  it('StoreKit (useIAP) is used only on the Premium screens', () => {
    const grep = (dir: string): string[] =>
      readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
        const p = join(dir, e.name);
        if (e.isDirectory()) return grep(p);
        if (!/\.(ts|tsx)$/.test(e.name) || /\.test\.tsx?$/.test(e.name)) return [];
        return staticImports(join(ROOT, p)).includes('expo-iap') ? [p.replace(/\\/g, '/')] : [];
      });
    expect([...grep('app'), ...grep('lib'), ...grep('components')].sort()).toEqual([
      'app/premium-plan.tsx',
      'lib/use-premium-store-price.ts',
    ]);
  });
});
