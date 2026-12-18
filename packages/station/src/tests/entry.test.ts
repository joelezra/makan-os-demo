// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = join(dirname(fileURLToPath(import.meta.url)), '..');
const station = join(src, '..');
const require = createRequire(join(station, 'package.json'));
const metroResolver = createRequire(require.resolve('expo/metro-config'))('metro-resolver') as {
  resolve: (context: object, specifier: string, platform: string | null) => { type: string; filePath?: string };
};

type ResolverOptions = {
  unstable_conditionNames: string[];
  unstable_conditionsByPlatform: Record<string, string[]>;
  unstable_enablePackageExports: boolean;
  assetExts: string[];
  sourceExts: string[];
  mainFields: string[];
};

const resolverOptions = (relay: string): ResolverOptions =>
  JSON.parse(
    execFileSync(process.execPath, ['-e', "process.stdout.write(JSON.stringify(require('./metro.config.cjs').resolver))"], {
      cwd: station,
      encoding: 'utf8',
      env: { ...process.env, EXPO_PUBLIC_STATION_LAN_RELAY: relay },
    }),
  ) as ResolverOptions;

const lookup = (path: string) => (existsSync(path) ? { exists: true as const, type: statSync(path).isDirectory() ? ('d' as const) : ('f' as const), realPath: realpathSync(path) } : { exists: false as const });

const resolveEntry = (relay: string, platform: string): string => {
  const options = resolverOptions(relay);
  const origin = join(src, 'main.tsx');
  const result = metroResolver.resolve(
    {
      ...options,
      assetExts: new Set(options.assetExts),
      originModulePath: origin,
      isESMImport: true,
      preferNativePlatform: platform !== 'web',
      fileSystemLookup: lookup,
      doesFileExist: (path: string) => lookup(path).exists,
      getPackageForModule: () => ({ rootPath: station, packageJson: JSON.parse(readFileSync(join(station, 'package.json'), 'utf8')) as object }),
      getPackage: (path: string) => JSON.parse(readFileSync(path, 'utf8')) as object,
      unstable_logWarning: (message: string) => {
        throw new Error(message);
      },
    },
    '#entry',
    platform,
  );
  if (result.type !== 'sourceFile' || result.filePath === undefined) throw new Error(`#entry resolved to ${result.type}`);
  return result.filePath;
};

describe('the station app entry', () => {
  it('resolves to station-entry.tsx in a normal installed app build', () => {
    expect(resolveEntry('', 'android')).toBe(realpathSync(join(src, 'station-entry.tsx')));
  });

  it('resolves to the demo shop entry in a demo kiosk build and the laptop browser', () => {
    const demo = realpathSync(join(src, 'demo-entry.tsx'));
    expect(resolveEntry('ws://127.0.0.1:8787', 'android')).toBe(demo);
    expect(resolveEntry('', 'web')).toBe(demo);
  });
});
