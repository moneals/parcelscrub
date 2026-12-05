#!/usr/bin/env node
// Forwards Stripe test-mode webhooks to the local Functions host. Output is redacted (whsec_/sk_ masked).
// Usage: node scripts/dev/stripe-listen.mjs [forwardUrl] [...extra stripe listen args, e.g. --events a,b]
// Stripe CLI >= 1.5x requires an explicit event selection; defaults to --all-snapshot when no
// --events/--all-* flag is given, and retries without it on older CLIs that don't know the flag.
import { spawn } from 'node:child_process';
import { pipeRedacted, repoRoot, requireStripe, stripeEnv } from './stripe-common.mjs';

const argv = process.argv.slice(2);
const forwardTo = argv[0] && !argv[0].startsWith('-') ? argv.shift() : 'localhost:7071/api/stripe/webhook';
const hasSelection = argv.some((a) => /^(-e|--events|--all-snapshot|--all-thin)(=|$)/.test(a));
const { exe, key } = requireStripe();

let child;
let stopping = false;

function start(selection) {
  const args = ['listen', '--forward-to', forwardTo, ...selection, ...argv];
  console.log(`[stripe-listen] Forwarding Stripe events to ${forwardTo} ${selection.join(' ')}`.trimEnd());
  let unknownFlag = false;
  child = spawn(exe, args, { cwd: repoRoot, env: stripeEnv(key), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  child.stderr.on('data', (d) => {
    if (/unknown flag: --all-snapshot/.test(String(d))) unknownFlag = true;
  });
  pipeRedacted(child.stdout, process.stdout);
  pipeRedacted(child.stderr, process.stdout);
  child.on('error', (err) => {
    console.error(`[stripe-listen] failed: ${err.message}`);
    process.exit(1);
  });
  child.on('exit', (code, signal) => {
    if (!stopping && unknownFlag && selection.length) return start([]); // older Stripe CLI
    process.exit(code ?? (signal ? 1 : 0));
  });
}

start(hasSelection ? [] : ['--all-snapshot']);

const forward = (sig) => {
  stopping = true;
  if (child && !child.killed) child.kill(sig);
};
process.on('SIGINT', () => forward('SIGINT'));
process.on('SIGTERM', () => forward('SIGTERM'));
