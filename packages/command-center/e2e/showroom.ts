import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Cloud } from '@makan/cloud';
import { SHOWROOM_PATH, showroom, type ShowroomOptions, type VerifyAnswer } from '@makan/showroom';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

export const showroomPath = `${SHOWROOM_PATH}/`;

function posVerify(feature: string): Promise<VerifyAnswer> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [join(ROOT, 'packages/cli/src/main.ts'), feature, 'verify', '--emulator', '--state', 'memory', '--json'], { cwd: ROOT });
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (err += chunk.toString()));
    child.on('close', (code) => {
      try {
        const { recipes } = (JSON.parse(out) as { result: { recipes: { passed: string[]; failed: { name: string; error: string }[] } } }).result;
        resolve({ passed: recipes.passed, failed: recipes.failed.map(({ name, error }) => ({ name, why: error })) });
      } catch {
        resolve({ broken: `pos ${feature} verify exited ${String(code)}: ${(err || out).trim().split('\n')[0] ?? ''}` });
      }
    });
  });
}

export function withShowroom(product: Cloud['app'], environment: string, evidenceDir: string, checks: ShowroomOptions['checks']): Cloud['app'] {
  return showroom(product, {
    environment,
    root: ROOT,
    evidenceDir,
    pageDir: join(ROOT, 'tools/showroom/dist'),
    catalogs: () => readdirSync(join(ROOT, 'features')).map((name) => join(ROOT, 'features', name, 'SHOWROOM.gen.json')).filter((path) => existsSync(path)),
    verify: posVerify,
    checks,
    runner: { argv: [process.execPath, join(ROOT, 'packages/command-center/e2e/drive.ts')], cwd: ROOT },
    async staffOf(request) {
      const answer = await product.fetch(new Request('http://showroom.local/api/auth/session', { headers: { cookie: request.headers.get('cookie') ?? '' } }));
      if (answer.status !== 200) return null;
      return ((await answer.json()) as { staff: { role: string; email: string } }).staff;
    },
  });
}
