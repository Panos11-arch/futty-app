// e2e (1 December, iPhone): every flow stopped on the sign-in screen under
// iOS's "Sign in to your Apple Account" alert. The simulator has no Apple
// Account, and StoreKit was started at launch: expo-iap's app delegate
// subscriber made OpenIAP's store (an SKPaymentQueue observer) in
// didFinishLaunching, and its module set up the purchase listeners when it
// was created. patches/expo-iap+5.0.0.patch starts both on the first
// initConnection, which only the Premium screens call (useIAP). The
// subscriber stays registered (expo-iap's config plugin writes it into
// expo-module.config.json at every prebuild) but does nothing at launch.
//
// Nothing the app loads at launch or on the sign-in screen may reach the App
// Store, the age range (Apple's Declared Age Range) or Apple's sign-in sheet.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const ROOT = join(__dirname, '..', '..');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

describe('expo-iap: no StoreKit at launch', () => {
  it('is patched (patch-package runs on every install, EAS builds too)', () => {
    expect(existsSync(join(ROOT, 'patches', 'expo-iap+5.0.0.patch'))).toBe(true);
    expect(JSON.parse(read('package.json')).scripts.postinstall).toBe('patch-package');
  });

  it('never patches expo-module.config.json (the config plugin rewrites it at prebuild)', () => {
    // EAS installs again after prebuild. A patch that changed this file no
    // longer applied then, because expo-iap's plugin had written the app
    // delegate subscriber back into it, and both development builds failed
    // in npm install (2 December).
    expect(read('patches/expo-iap+5.0.0.patch')).not.toMatch(/expo-module\.config\.json/);
  });

  it('its app delegate subscriber does nothing at launch (the config plugin registers it again at prebuild)', () => {
    // expo-iap's config plugin (plugin/build/withIAP.js) writes
    // ExpoIapAppDelegateSubscriber back into expo-module.config.json during
    // prebuild, so removing it there isn't enough: the subscriber itself must
    // not make OpenIAP's store in didFinishLaunching.
    const plugin = read('node_modules/expo-iap/plugin/build/withIAP.js');
    expect(plugin).toMatch(/name: 'ExpoIapAppDelegateSubscriber'/);
    const subscriber = read('node_modules/expo-iap/ios/ExpoIapAppDelegateSubscriber.swift');
    const launch = subscriber.slice(subscriber.indexOf('didFinishLaunchingWithOptions'));
    expect(launch).not.toMatch(/OpenIapModule\.shared/);
    expect(launch).toMatch(/return true/);
  });

  it('patch files keep Unix line endings on every checkout (a Windows checkout broke the EAS install)', () => {
    const attributes = read('.gitattributes').split(/\r?\n/).map((l) => l.trim());
    expect(attributes).toContain('*.patch text eol=lf');
    for (const name of ['expo-iap+5.0.0.patch', 'expo-alternate-app-icons+11.0.0.patch', 'react-native-google-mobile-ads+17.0.0.patch']) {
      expect(read(`patches/${name}`)).not.toMatch(/\r/);
    }
  });

  it('sets up the store on the first initConnection, not when the module is created', () => {
    const swift = read('node_modules/expo-iap/ios/ExpoIapModule.swift');
    expect(swift).not.toMatch(/\bOnCreate\s*\{/);
    const init = swift.slice(swift.indexOf('AsyncFunction("initConnection")'));
    const body = init.slice(0, init.indexOf('AsyncFunction("endConnection")'));
    expect(body.indexOf('self.storeSetupTask() }.value')).toBeGreaterThan(-1);
    expect(body.indexOf('self.storeSetupTask() }.value')).toBeLessThan(body.indexOf('OpenIapModule.shared.initConnection()'));
    // Destroying a module that never connected doesn't make the store either,
    // and one still being set up is cleaned up only once that has finished.
    const destroy = swift.slice(swift.indexOf('OnDestroy'), swift.indexOf('AsyncFunction("initConnection")'));
    expect(destroy).toMatch(/guard let setup = self\.storeSetup else \{ return \}\s*await setup\.value[\s\S]*cleanupStore/);
  });

  it('makes OpenIAP\'s shared module off the main thread (10 December: the app froze)', () => {
    // OpenIAP's shared module registers its SKPaymentQueue observer with
    // DispatchQueue.main.sync when it is made on another thread. Made on the
    // main thread while useIAP's getPromotedProductIOS made it on a background
    // thread, each thread waited for the other. The main thread must never be
    // the one making it.
    const swift = read('node_modules/expo-iap/ios/ExpoIapModule.swift');
    const setup = swift.slice(swift.indexOf('private func storeSetupTask()'), swift.indexOf('nonisolated public func definition()'));
    expect(setup).toMatch(/Task\.detached \{[\s\S]*_ = OpenIapModule\.shared[\s\S]*ExpoIapHelper\.setupStore\(module: self\)/);
    expect(swift).not.toMatch(/MainActor\.run \{[^}]*setupStore/);
  });

  it('only the Premium screens import expo-iap', () => {
    const importers = sourceFiles().filter((f) => /from 'expo-iap'/.test(read(f)));
    expect(importers.sort()).toEqual(['app/premium-plan.tsx', 'lib/premium-store.ts', 'lib/use-premium-store-price.ts']);
  });
});

// ---- What launch and the sign-in screen load -----------------------------------

const APPLE_ACCOUNT_MODULES = ['expo-iap', '@/modules/declared-age-range', '@/lib/declared-age-range', 'expo-store-review'];
const EXTENSIONS = ['.tsx', '.ts', '.ios.tsx', '.ios.ts', '/index.tsx', '/index.ts'];

function resolveLocal(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith('@/')) base = spec.slice(2);
  else if (spec.startsWith('.')) base = join(dirname(from), spec).replace(/\\/g, '/');
  else return null;
  for (const ext of ['', ...EXTENSIONS]) {
    const path = base + ext;
    if (/\.(tsx?|jsx?)$/.test(path) && existsSync(join(ROOT, path))) return path;
  }
  return null;
}

/** Every local module `entry` loads, and every package or alias it names. */
function loadedBy(entry: string): { files: Set<string>; specs: Map<string, string> } {
  const files = new Set<string>();
  const specs = new Map<string, string>();
  const queue = [entry];
  while (queue.length) {
    const file = queue.pop()!;
    if (files.has(file)) continue;
    files.add(file);
    const source = read(file);
    // Static imports and re-exports, and require() (type-only imports load nothing).
    const pattern = /(?:^|\n)\s*(?:import(?!\s+type\b)[^'"]*?from\s*|import\s*|export\s+[^'"]*?from\s*)['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\)/g;
    for (const m of source.matchAll(pattern)) {
      const spec = m[1] ?? m[2];
      if (!specs.has(spec)) specs.set(spec, file);
      const local = resolveLocal(file, spec);
      if (local) queue.push(local);
    }
  }
  return { files, specs };
}

function sourceFiles(): string[] {
  const { readdirSync, statSync } = jest.requireActual<typeof import('node:fs')>('node:fs');
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(join(ROOT, dir))) {
      const path = `${dir}/${name}`;
      if (statSync(join(ROOT, path)).isDirectory()) walk(path);
      else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
    }
  };
  for (const dir of ['app', 'lib', 'components', 'modules']) walk(dir);
  return out;
}

describe('launch and the sign-in screen', () => {
  it.each(['app/_layout.tsx', 'app/sign-in.tsx'])('%s loads nothing that asks for the Apple Account', (entry) => {
    const { specs } = loadedBy(entry);
    const found = APPLE_ACCOUNT_MODULES.filter((m) => specs.has(m)).map((m) => `${m} (from ${specs.get(m)})`);
    expect(found).toEqual([]);
  });

  it('Sign in with Apple opens only from its button', () => {
    // signInAsync shows Apple's sheet; isAvailableAsync only asks whether the
    // phone can show the button.
    const callers = sourceFiles().filter((f) => /AppleAuthentication\.signInAsync\(/.test(read(f)));
    expect(callers).toEqual(['lib/auth-providers.ts']);
    const providers = read('lib/auth-providers.ts');
    expect(providers).not.toMatch(/useEffect\([\s\S]{0,400}signInAsync/);
  });
});
