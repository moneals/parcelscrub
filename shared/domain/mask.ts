/** Masking helpers for free-tier teasers (plan R11: personal names only in paid dossiers). */

const DOT = '•';

/** Mask the middle of a record number, keeping a short prefix and the last char: `35912345X` → `3591•••••X`. */
export function maskRecordNo(value: string, keepStart = 4, keepEnd = 1): string {
  const v = value.trim();
  if (v.length <= keepStart + keepEnd) return v.length <= 2 ? v : v[0] + DOT.repeat(v.length - 1);
  // Long DOB NOW ids ("VIO-FTC-AEU-HAZ-202609-0041306") would otherwise mask to ~25 dots and overflow table cells.
  return v.slice(0, keepStart) + DOT.repeat(Math.min(v.length - keepStart - keepEnd, 8)) + v.slice(v.length - keepEnd);
}

/** `kim@hollisrealty.com` → `k•••@hollisrealty.com`. */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return DOT.repeat(3);
  return `${local[0]}${DOT.repeat(3)}@${domain}`;
}

/** `JOHN Q SMITH` → `J. S.` — used for respondent/owner/applicant names on free pages. */
export function maskPersonName(name: string | undefined | null): string {
  if (!name) return '';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  const first = parts[0];
  const last = parts[parts.length - 1];
  return parts.length === 1 ? `${first[0].toUpperCase()}.` : `${first[0].toUpperCase()}. ${last[0].toUpperCase()}.`;
}

/** Display an API key safely: `ps_live_abc…9f2c` → `ps_live_•••9f2c`. */
export function maskApiKey(key: string): string {
  const m = /^(ps_(?:live|test)_)/.exec(key);
  const prefix = m ? m[1] : '';
  return `${prefix}${DOT.repeat(3)}${key.slice(-4)}`;
}
