/**
 * Watchdog diff (pure): turns summary changes into exactly one alert per subscriber per run.
 * A subscriber is a paid `bin_subscriptions` doc (active/trialing, not opted out) or a confirmed free
 * `watch_previews` doc. Already-alerted hashes (`lastAlertedHash[bin]`) are skipped → idempotent re-runs.
 */
import type { BinSubscription, BinSummary, WatchPreview } from '../../../shared/types/entities.js';
import type { SummaryChange } from '../summaries/recompute.js';

export interface AlertItem {
  bin: string;
  slug?: string;
  newHash: string;
  changes: string[];
}

export interface Alert {
  recipientKind: 'subscription' | 'preview';
  recipientId: string;
  email: string;
  unsubscribeToken: string;
  items: AlertItem[];
}

const usd = (n: number) => `$${n.toLocaleString('en-US')}`;

/**
 * Human-readable differences between two summaries. When the DOB count's definition changed between them
 * (`dobBasis`), the DOB count and Title Alert lines are not real changes and are dropped; [] means "nothing to alert".
 */
export function describeChanges(before: BinSummary | null, after: BinSummary): string[] {
  if (!before) return ['Now monitored — baseline captured'];
  const rebased = (before.dobBasis ?? 1) !== (after.dobBasis ?? 1);
  const out: string[] = [];
  const delta = (label: string, a: number, b: number) => {
    if (a !== b) out.push(`${label}: ${a} → ${b}`);
  };
  if (!rebased) delta('Open DOB violations', before.dob.open, after.dob.open);
  delta('Unresolved OATH/ECB', before.ecb.unresolved, after.ecb.unresolved);
  if (before.ecb.unpaidUsd !== after.ecb.unpaidUsd) out.push(`Unpaid ECB: ${usd(before.ecb.unpaidUsd)} → ${usd(after.ecb.unpaidUsd)}`);
  delta('Open permits', before.permits.open, after.permits.open);
  delta('HPD Class C open', before.hpd.openC, after.hpd.openC);
  if (!before.swo.active && after.swo.active) out.push(`NEW stop work order${after.swo.since ? ` (${after.swo.since})` : ''}`);
  if (before.swo.active && !after.swo.active) out.push('Stop work order lifted');
  if (!before.vacate.active && after.vacate.active) out.push(`NEW vacate order (${after.vacate.source ?? 'source n/a'})`);
  if (before.vacate.active && !after.vacate.active) out.push('Vacate order rescinded');
  for (const law of ['ll11', 'll126', 'll152', 'll97'] as const) {
    if (before.localLaw[law].label !== after.localLaw[law].label) out.push(after.localLaw[law].label);
  }
  if (!rebased && before.titleAlert.level !== after.titleAlert.level) out.push(`Title Alert: ${before.titleAlert.level} → ${after.titleAlert.level}`);
  const newest = after.teaser[0];
  if (newest && newest.date !== before.teaser[0]?.date) out.push(`Latest record ${newest.date}: ${newest.source} — ${newest.description}`);
  if (rebased) return out;
  return out.length ? out : ['Public records updated'];
}

export function planAlerts(changes: SummaryChange[], subs: BinSubscription[], previews: WatchPreview[]): Alert[] {
  const byBin = new Map(changes.map((c) => [c.bin, c]));
  const alerts: Alert[] = [];

  for (const sub of subs) {
    if (sub.emailOptOut || !(sub.status === 'active' || sub.status === 'trialing')) continue;
    const items = sub.bins
      .map((bin) => byBin.get(bin))
      .filter((c): c is SummaryChange => Boolean(c) && sub.lastAlertedHash[c!.bin] !== c!.after.summaryHash)
      .map((c) => ({ bin: c.bin, slug: c.slug, newHash: c.after.summaryHash, changes: describeChanges(c.before, c.after) }))
      .filter((item) => item.changes.length > 0);
    if (items.length) {
      alerts.push({ recipientKind: 'subscription', recipientId: sub._id, email: sub.email, unsubscribeToken: sub.unsubscribeToken, items });
    }
  }

  // Free previews: grouped per email so each person gets one message.
  const previewsByEmail = new Map<string, WatchPreview[]>();
  for (const p of previews) {
    if (!p.confirmed) continue;
    const c = byBin.get(p.bin);
    if (!c || p.lastAlertedHash === c.after.summaryHash || describeChanges(c.before, c.after).length === 0) continue;
    const list = previewsByEmail.get(p.email) ?? [];
    list.push(p);
    previewsByEmail.set(p.email, list);
  }
  for (const [email, list] of previewsByEmail) {
    for (const p of list) {
      const c = byBin.get(p.bin)!;
      alerts.push({
        recipientKind: 'preview',
        recipientId: p._id,
        email,
        unsubscribeToken: p.unsubscribeToken,
        items: [{ bin: c.bin, slug: c.slug, newHash: c.after.summaryHash, changes: describeChanges(c.before, c.after) }],
      });
    }
  }
  return alerts;
}
