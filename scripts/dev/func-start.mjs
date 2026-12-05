#!/usr/bin/env node
// Starts the Functions host (`npm --prefix api start`) for local debugging:
//  - injects STRIPE_WEBHOOK_SECRET from `stripe listen --print-secret` (process env beats local.settings.json),
//  - enables the Node worker inspector on :9229 (skip with --no-inspect).
// The listen secret is held only in the child process env; it is never written to disk or printed.
import { execFileSync, spawn } from 'node:child_process';
import { getStripeTestKey, isWindows, redact, repoRoot, resolveStripeExe, stripeEnv } from './stripe-common.mjs';

const args = process.argv.slice(2);
const noInspect = args.includes('--no-inspect');
const env = { ...process.env };

function injectWebhookSecret() {
  const key = getStripeTestKey();
  const exe = resolveStripeExe();
  if (!key || !exe) {
    console.log('[func-start] Stripe CLI/test key unavailable — using STRIPE_WEBHOOK_SECRET from local.settings.json');
    return;
  }
  try {
    const secret = execFileSync(exe, ['listen', '--print-secret'], {
      env: stripeEnv(key),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 30_000,
      windowsHide: true,
    }).trim();
    if (!/^whsec_[A-Za-z0-9]+$/.test(secret)) throw new Error('unexpected output from stripe listen --print-secret');
    env.STRIPE_WEBHOOK_SECRET = secret;
    console.log('[func-start] Injected STRIPE_WEBHOOK_SECRET from stripe listen (whsec_***)');
  } catch (err) {
    const msg = redact(String(err?.message ?? err).split(/\r?\n/)[0]);
    console.log(`[func-start] Stripe CLI/test key unavailable — using STRIPE_WEBHOOK_SECRET from local.settings.json (${msg})`);
  }
}

injectWebhookSecret();

if (!noInspect && !env.languageWorkers__node__arguments) {
  env.languageWorkers__node__arguments = '--inspect=9229';
}
console.log(`[func-start] Node worker args: ${env.languageWorkers__node__arguments || '(none, debugger disabled)'}`);

const child = spawn('npm', ['--prefix', 'api', 'start'], {
  cwd: repoRoot,
  env,
  stdio: 'inherit',
  shell: isWindows,
});

const forward = (sig) => {
  if (!child.killed) child.kill(sig);
};
process.on('SIGINT', () => forward('SIGINT'));
process.on('SIGTERM', () => forward('SIGTERM'));
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
child.on('error', (err) => {
  console.error(`[func-start] failed to start func host: ${err.message}`);
  process.exit(1);
});
