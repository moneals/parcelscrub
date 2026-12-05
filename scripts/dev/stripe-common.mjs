// Shared helpers for the local Stripe dev scripts. No dependencies.
// SECURITY: never print or persist key/secret values — always pass them through redact().
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const localSettingsPath = path.join(repoRoot, 'api', 'local.settings.json');
export const isWindows = process.platform === 'win32';

/** Reads api/local.settings.json (read-only). Returns {} when missing or unparsable. */
export function readLocalSettings() {
  try {
    const raw = readFileSync(localSettingsPath, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

/** Returns the Stripe *test* key from env or local.settings.json, or null if absent / not a test key. */
export function getStripeTestKey() {
  const key = process.env.STRIPE_API_KEY || readLocalSettings()?.Values?.STRIPE_SECRET_KEY || '';
  return /^(sk|rk)_test_[A-Za-z0-9]+$/.test(key) ? key : null;
}

/** Resolves stripe.exe: PATH first, then the WinGet install location. Returns null if not found. */
export function resolveStripeExe() {
  try {
    const out = execFileSync(isWindows ? 'where' : 'which', ['stripe'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const first = out.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    if (first && existsSync(first)) return first;
  } catch {
    /* not on PATH */
  }
  if (isWindows && process.env.LOCALAPPDATA) {
    const winget = path.join(
      process.env.LOCALAPPDATA,
      'Microsoft',
      'WinGet',
      'Packages',
      'Stripe.StripeCli_Microsoft.Winget.Source_8wekyb3d8bbwe',
      'stripe.exe',
    );
    if (existsSync(winget)) return winget;
  }
  return null;
}

/** Masks Stripe secrets in a line of output. */
export function redact(line) {
  return String(line)
    .replace(/whsec_[A-Za-z0-9]+/g, 'whsec_***')
    .replace(/\b(sk|rk)_(test|live)_[A-Za-z0-9]+/g, '$1_$2_***');
}

/** Pipes a readable stream line-by-line through redact() to the given writable. */
export function pipeRedacted(readable, writable) {
  let buf = '';
  readable.setEncoding('utf8');
  readable.on('data', (chunk) => {
    buf += chunk;
    const lines = buf.split(/\r?\n/);
    buf = lines.pop() ?? '';
    for (const l of lines) writable.write(redact(l) + '\n');
  });
  readable.on('end', () => {
    if (buf) writable.write(redact(buf) + '\n');
  });
}

/** Env for Stripe CLI child processes: key passed via STRIPE_API_KEY (never on the command line). */
export function stripeEnv(key) {
  return { ...process.env, STRIPE_API_KEY: key };
}

/** Validates prerequisites; prints a clear message and exits non-zero if unavailable. */
export function requireStripe() {
  const exe = resolveStripeExe();
  const key = getStripeTestKey();
  if (!exe) {
    console.error('[stripe] Stripe CLI not found (PATH or WinGet). Install: winget install Stripe.StripeCli');
    process.exit(1);
  }
  if (!key) {
    console.error('[stripe] No Stripe TEST key (sk_test_/rk_test_) in api/local.settings.json Values.STRIPE_SECRET_KEY.');
    process.exit(1);
  }
  return { exe, key };
}
