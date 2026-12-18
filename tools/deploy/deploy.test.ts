import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * deploy.sh as CI runs it, for live or staging, with docker, git, curl and gcloud stubbed on PATH:
 * the stub gcloud answers what the service would and records every call, so
 * the test reads the environment the new revision is deployed with.
 */
const SCRIPT = fileURLToPath(new URL('deploy.sh', import.meta.url));
const PREVIOUS_ASSETS = fileURLToPath(new URL('previous-assets.sh', import.meta.url));
const RUN_HOSTS = ['makan-staging-144423876113.asia-southeast1.run.app', 'makan-staging-ki4v6cugma-as.a.run.app'];
const IMAGES = {
  live: 'asia-southeast1-docker.pkg.dev/makan-os-staging/makan/cloud:abc1234',
  staging: 'asia-southeast1-docker.pkg.dev/makan-os-test/makan/cloud:abc1234',
} as const;

const GCLOUD = `#!/bin/sh
for arg in "$@"; do printf '%s\\n' "$arg" >> "$CALLS"; done
printf '%s\\n' '--end--' >> "$CALLS"
case "$*" in
  *'--format json'*) printf '%s\\n' "$SERVICE_JSON" ;;
  *run.googleapis.com/urls*) printf '%s\\n' "$URLS" ;;
  *latestCreatedRevisionName*|*latestReadyRevisionName*) echo rev-2 ;;
  *traffic*) printf 'rev-2\\t100\\n' ;;
  *env*) printf '%s\\n' "$ENV_NAMES" ;;
  *containers*) echo "$IMAGE" ;;
  *status.url*) echo "https://${RUN_HOSTS[1] ?? ''}" ;;
esac
`;

function deploy(options: { readonly environment?: 'live' | 'staging'; readonly urls?: string; readonly envNames?: string; readonly oneTimeCode?: string; readonly onlinePayment?: string; readonly script?: (text: string) => string; readonly makanEnv?: string } = {}) {
  const environment = options.environment ?? 'live';
  const dir = mkdtempSync(join(tmpdir(), 'deploy-'));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  const scripts = join(dir, 'scripts');
  mkdirSync(scripts);
  writeFileSync(join(scripts, 'deploy.sh'), (options.script ?? ((text: string) => text))(readFileSync(SCRIPT, 'utf8')));
  copyFileSync(PREVIOUS_ASSETS, join(scripts, 'previous-assets.sh'));
  const stubs: Record<string, string> = {
    gcloud: GCLOUD,
    docker: '#!/bin/sh\nexit 0\n',
    curl: '#!/bin/sh\necho 200\n',
    git: '#!/bin/sh\ncase "$1" in rev-parse) echo abc1234 ;; esac\n',
  };
  for (const [name, body] of Object.entries(stubs)) {
    writeFileSync(join(bin, name), body);
    chmodSync(join(bin, name), 0o755);
  }
  const calls = join(dir, 'calls');
  writeFileSync(calls, '');
  const run = spawnSync('sh', [join(scripts, 'deploy.sh'), environment], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      PATH: `${bin}:${process.env.PATH ?? ''}`,
      CALLS: calls,
      IMAGE: IMAGES[environment],
      URLS: options.urls ?? JSON.stringify(RUN_HOSTS.map((host) => `https://${host}`)),
      ENV_NAMES: options.envNames ?? 'MAKAN_ENV;TRUST_PROXY_HOPS;TRUSTED_PROXY_ADDRESSES;PRODUCT_HOSTS;ONE_TIME_CODE;DATABASE_URL',
      SERVICE_JSON: JSON.stringify({
        spec: { template: { spec: { containers: [{ env: [{ name: 'MAKAN_ENV', value: options.makanEnv ?? (environment === 'live' ? 'production' : 'staging') }, { name: 'ONE_TIME_CODE', value: options.oneTimeCode ?? (environment === 'live' ? 'isms' : 'staging') }, { name: 'ONLINE_PAYMENT', value: options.onlinePayment ?? 'off' }, { name: 'DATABASE_URL', valueFrom: { secretKeyRef: { name: 'makan-staging-database-url', key: 'latest' } } }] }] } } },
      }),
    },
  });
  const argvs = readFileSync(calls, 'utf8').split('--end--\n').filter((call) => call !== '').map((call) => call.trimEnd().split('\n'));
  const deployed = argvs.find((argv) => argv[0] === 'run' && argv[1] === 'deploy');
  const flag = deployed?.[deployed.indexOf('--set-env-vars') + 1] ?? '';
  const secrets = Object.fromEntries((deployed?.[deployed.indexOf('--set-secrets') + 1] ?? '').split(',').map((pair) => [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)]));
  const env = Object.fromEntries(flag.replace(/^\^@\^/, '').split('@').map((pair) => [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)]));
  return { status: run.status, stderr: run.stderr, deployed: deployed !== undefined, argv: deployed ?? [], env, secrets };
}

/**
 * Each case runs the real deploy.sh, about 40 processes. Alone that takes
 * 0.3 s, but beside a full vitest run on a busy machine one run took 4 s
 * (2026-11-23, load 35), so these blocks get 20 s, not 5 s. Cases that read
 * the same deploy share one run.
 */
const DEPLOY_TIMEOUT = { timeout: 20_000 };
const once = <T>(run: () => T): (() => T) => {
  let result: { readonly value: T } | undefined;
  return () => (result ??= { value: run() }).value;
};
const liveDeploy = once(() => deploy());
const stagingDeploy = once(() => deploy({ environment: 'staging', envNames: 'MAKAN_ENV;PRODUCT_HOSTS' }));

describe('deploy.sh live', DEPLOY_TIMEOUT, () => {
  it('deploys with the run.app hosts and admin.kampongmalamy.com as the product and the load balancer as a trusted proxy, in one env flag', () => {
    const run = liveDeploy();
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
    expect(run.env).toMatchObject({ MAKAN_ENV: 'production', TRUST_PROXY_HOPS: '1', TRUSTED_PROXY_ADDRESSES: '35.244.149.130', PRODUCT_HOSTS: [...RUN_HOSTS, 'admin.kampongmalamy.com'].join(',') });
  });

  it('sends sign-up codes through iSMS, its login read from Secret Manager', () => {
    const run = liveDeploy();
    expect(run.status).toBe(0);
    expect(run.env).toMatchObject({
      ONE_TIME_CODE: 'isms',
      REACT_TIMEOUT_MS: '16000',
      SMS_TEMPLATE: 'Your OTP code is {code}. It expires in 10 minutes. Do not share this code with anyone.',
    });
    expect(run.secrets).toMatchObject({ ISMS_USERNAME: 'makan-staging-isms-username:latest', ISMS_PASSWORD: 'makan-staging-isms-password:latest' });
  });

  it('mounts no staff dev token: staff sign in with their own accounts, the first owner added with OPS_TOKEN', () => {
    const run = deploy();
    expect(run.status).toBe(0);
    expect(Object.keys(run.secrets)).not.toContain('STAFF_DEV_TOKEN');
    expect(Object.keys(run.env)).not.toContain('STAFF_DEV_GROUP');
    expect(run.secrets).toMatchObject({ OPS_TOKEN: 'makan-staging-ops-token:latest' });
  });

  it('passes the card code key to the cloud from Secret Manager', () => {
    const run = liveDeploy();
    expect(run.status).toBe(0);
    expect(run.secrets).toMatchObject({ CARD_CODE_KEY_SECRET: 'makan-staging-card-code-key:latest' });
  });

  it('takes no online payment until Curlec is switched on, so it mounts no Curlec secret', () => {
    const run = liveDeploy();
    expect(run.status).toBe(0);
    expect(run.env).toMatchObject({ ONLINE_PAYMENT: 'off' });
    expect(Object.keys(run.secrets).filter((name) => name.startsWith('CURLEC'))).toEqual([]);
  });

  it('with ONLINE_PAYMENT=curlec, reads the Curlec keys and webhook secret from Secret Manager', () => {
    const run = deploy({ script: (text) => text.replace('ONLINE_PAYMENT=off\n    ;;\n  staging)', 'ONLINE_PAYMENT=curlec\n    ;;\n  staging)'), onlinePayment: 'curlec' });
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
    expect(run.env).toMatchObject({ ONLINE_PAYMENT: 'curlec' });
    expect(run.secrets).toMatchObject({
      CURLEC_KEY_ID: 'makan-staging-curlec-key-id:latest',
      CURLEC_KEY_SECRET: 'makan-staging-curlec-key-secret:latest',
      CURLEC_WEBHOOK_SECRET: 'makan-staging-curlec-webhook-secret:latest',
    });
  });

  it('fails the smoke when the new revision takes online payments through another adapter than the one set', () => {
    const run = deploy({ onlinePayment: 'emulator' });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain("takes online payments through 'emulator', not off");
  });

  it('fails the smoke when the new revision does not send sign-up codes through iSMS', () => {
    const run = deploy({ oneTimeCode: 'staging' });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain("sends sign-up codes through 'staging', not isms");
  });

  it('fails the smoke when the new revision does not run as production', () => {
    const run = deploy({ makanEnv: 'staging' });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain("runs as MAKAN_ENV 'staging', not production");
  });

  it('stops before deploying when the service does not name two run.app hosts', () => {
    const run = deploy({ urls: JSON.stringify([`https://${RUN_HOSTS[0] ?? ''}`]) });
    expect(run.status).toBe(1);
    expect(run.deployed).toBe(false);
    expect(run.stderr).toContain("expected the service's run.app hosts");
  });

  it.each([
    ['a third host', [...RUN_HOSTS, 'admin.kampongmalamy.com']],
    ['a custom host in place of one', [RUN_HOSTS[0] ?? '', 'member.kampongmalamy.com']],
    ['no host', []],
  ])('stops before deploying when the service names a host other than its two run.app ones: %s', (_case, urls) => {
    const run = deploy({ urls: JSON.stringify(urls.map((host) => `https://${host}`)) });
    expect(run.status).toBe(1);
    expect(run.deployed).toBe(false);
    expect(run.stderr).toContain("expected the service's run.app hosts");
  });

  it('fails the smoke when the new revision lacks TRUSTED_PROXY_ADDRESSES', () => {
    const run = deploy({ envNames: 'MAKAN_ENV;PRODUCT_HOSTS' });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('has no TRUSTED_PROXY_ADDRESSES');
  });
});

describe('deploy.sh staging', DEPLOY_TIMEOUT, () => {
  it('deploys to makan-cloud in makan-os-test, with its admin address as a product host, never the member host, and no load balancer', () => {
    const run = stagingDeploy();
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
    expect(run.argv).toEqual(expect.arrayContaining(['makan-cloud', 'makan-os-test', 'makan-cloud@makan-os-test.iam.gserviceaccount.com', 'makan-os-test:asia-southeast1:makan-cloud']));
    expect(run.argv).not.toContain('--network');
    expect(run.env).toMatchObject({ MAKAN_ENV: 'staging', MEDIA_BUCKET: 'makan-os-test-media', PRODUCT_HOSTS: [...RUN_HOSTS, 'km-admin.staging.makanos.my'].join(',') });
    expect(run.env).not.toHaveProperty('TRUSTED_PROXY_ADDRESSES');
    expect(run.env['PRODUCT_HOSTS']).not.toContain('km-member');
  });

  it('mounts the staff dev token, an owner of its one group, for the CLI against made-up data', () => {
    const run = deploy({ environment: 'staging', envNames: 'MAKAN_ENV;PRODUCT_HOSTS' });
    expect(run.status).toBe(0);
    expect(run.secrets).toMatchObject({ STAFF_DEV_TOKEN: 'makan-cloud-staff-token:latest' });
    expect(run.env).toMatchObject({ STAFF_DEV_GROUP: '0192d7a0-5e1a-7000-8000-000000057a6e', STAFF_DEV_ID: '0192d7a0-5e1a-7000-8000-000000057a6f' });
  });

  it('accepts 123456 for sign-up codes and never reaches iSMS', () => {
    const run = stagingDeploy();
    expect(run.status).toBe(0);
    expect(run.env).toMatchObject({ ONE_TIME_CODE: 'staging' });
    expect(Object.keys(run.secrets).filter((name) => name.startsWith('ISMS'))).toEqual([]);
  });

  it("reads staging's own secrets, never live's", () => {
    const run = stagingDeploy();
    expect(run.status).toBe(0);
    expect(Object.values(run.secrets).every((secret) => secret.startsWith('makan-cloud-'))).toBe(true);
    expect(run.secrets).toMatchObject({ IDENTITY_KEY_SECRET: 'makan-cloud-identity-key:latest', CARD_CODE_KEY_SECRET: 'makan-cloud-card-code-key:latest' });
  });

  it('fails the smoke when the new revision does not run as staging', () => {
    const run = deploy({ environment: 'staging', envNames: 'MAKAN_ENV;PRODUCT_HOSTS', makanEnv: 'production' });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain("runs as MAKAN_ENV 'production', not staging");
  });

  it('fails the smoke when the new revision sends sign-up codes through iSMS', () => {
    const run = deploy({ environment: 'staging', envNames: 'MAKAN_ENV;PRODUCT_HOSTS', oneTimeCode: 'isms' });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain("sends sign-up codes through 'isms', not staging");
  });
});

/** What a deploy sets, as `env NAME`, `secret NAME` and `flag --name` keys, with the service and project named alike. */
function settings(run: ReturnType<typeof deploy>, service: string, project: string): Record<string, string> {
  const same = (value: string) => value.replaceAll(project, '$PROJECT').replaceAll(service, '$SERVICE');
  const flags: Record<string, string> = {};
  run.argv.forEach((arg, i) => {
    if (!arg.startsWith('--') || arg === '--set-env-vars' || arg === '--set-secrets') return;
    const next = run.argv[i + 1];
    flags[`flag ${arg}`] = next === undefined || next.startsWith('--') ? 'on' : same(next);
  });
  return {
    ...Object.fromEntries(Object.entries(run.env).map(([name, value]) => [`env ${name}`, same(value)])),
    ...Object.fromEntries(Object.entries(run.secrets).map(([name, value]) => [`secret ${name}`, same(value)])),
    ...flags,
  };
}

/** Every way live is meant to differ from staging, as [live, staging]; undefined where one does not set it. */
const LIVE_VS_STAGING: Readonly<Record<string, readonly [string | undefined, string | undefined]>> = {
  'env MAKAN_ENV': ['production', 'staging'],
  'env ONE_TIME_CODE': ['isms', 'staging'],
  'env REACT_TIMEOUT_MS': ['16000', undefined],
  'env SMS_TEMPLATE': ['Your OTP code is {code}. It expires in 10 minutes. Do not share this code with anyone.', undefined],
  'secret ISMS_USERNAME': ['$SERVICE-isms-username:latest', undefined],
  'secret ISMS_PASSWORD': ['$SERVICE-isms-password:latest', undefined],
  'env TRUSTED_PROXY_ADDRESSES': ['35.244.149.130', undefined],
  // Only staging mounts the staff dev token; the cloud refuses it on live (packages/cloud/src/main.ts devTokenRefusal).
  'env STAFF_DEV_GROUP': [undefined, '0192d7a0-5e1a-7000-8000-000000057a6e'],
  'env STAFF_DEV_ID': [undefined, '0192d7a0-5e1a-7000-8000-000000057a6f'],
  'secret STAFF_DEV_TOKEN': [undefined, '$SERVICE-staff-token:latest'],
  // The stub answers live's run.app hosts for both, so live's read as $SERVICE once named alike.
  'env PRODUCT_HOSTS': [[...RUN_HOSTS, 'admin.kampongmalamy.com'].join(',').replaceAll('makan-staging', '$SERVICE'), [...RUN_HOSTS, 'km-admin.staging.makanos.my'].join(',')],
  'flag --min-instances': ['1', '0'],
  'flag --max-instances': ['4', '1'],
  'flag --network': ['makan-vpc', undefined],
  'flag --subnet': ['makan-egress', undefined],
  'flag --vpc-egress': ['all-traffic', undefined],
};

it('live and staging differ only where LIVE_VS_STAGING says: a difference it does not list fails', () => {
  const live = settings(deploy(), 'makan-staging', 'makan-os-staging');
  const staging = settings(deploy({ environment: 'staging', envNames: 'MAKAN_ENV;PRODUCT_HOSTS' }), 'makan-cloud', 'makan-os-test');
  const differences = Object.fromEntries([...new Set([...Object.keys(live), ...Object.keys(staging)])].filter((key) => live[key] !== staging[key]).map((key) => [key, [live[key], staging[key]]]));
  expect(differences).toEqual(LIVE_VS_STAGING);
});

it('refuses to deploy without naming live or staging', () => {
  const run = spawnSync('sh', [SCRIPT], { encoding: 'utf8' });
  expect(run.status).toBe(2);
  expect(run.stderr).toContain('usage: tools/deploy/deploy.sh live|staging');
});
