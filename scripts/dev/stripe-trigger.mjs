#!/usr/bin/env node
// Triggers a Stripe test event (requires `stripe: listen` running to forward it). Output is redacted.
// Usage: node scripts/dev/stripe-trigger.mjs [event] [...extra stripe args]
import { spawn } from 'node:child_process';
import { pipeRedacted, repoRoot, requireStripe, stripeEnv } from './stripe-common.mjs';

const [event = 'checkout.session.completed', ...extra] = process.argv.slice(2);
const { exe, key } = requireStripe();

console.log(`[stripe-trigger] stripe trigger ${event}`);
const child = spawn(exe, ['trigger', event, ...extra], {
  cwd: repoRoot,
  env: stripeEnv(key),
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});
pipeRedacted(child.stdout, process.stdout);
pipeRedacted(child.stderr, process.stdout);
child.on('exit', (code) => process.exit(code ?? 1));
child.on('error', (err) => {
  console.error(`[stripe-trigger] failed: ${err.message}`);
  process.exit(1);
});
