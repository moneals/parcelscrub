/** Sends Watchdog alerts via ACS and records `lastAlertedHash` so each change alerts exactly once. */
import type { Db } from 'mongodb';
import { COLLECTIONS } from '../../../shared/db/collections.js';
import type { BinSubscription, WatchPreview } from '../../../shared/types/entities.js';
import type { SummaryChange } from '../summaries/recompute.js';
import type { IEmailSender, EmailMessage } from '../services/email.js';
import { planAlerts, type Alert } from './diff.js';
import type { Logger } from 'pino';

const esc = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function alertEmail(alert: Alert, base: string): EmailMessage {
  const unsub = `${base}/api/watch/unsubscribe/${alert.unsubscribeToken}`;
  const sections = alert.items.map((i) => {
    const url = `${base}/building/${i.bin}${i.slug ? `/${i.slug}` : ''}`;
    return {
      html: `<h3><a href="${esc(url)}">BIN ${esc(i.bin)}</a></h3><ul>${i.changes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>`,
      text: `BIN ${i.bin} — ${url}\n${i.changes.map((c) => `  • ${c}`).join('\n')}`,
    };
  });
  return {
    to: alert.email,
    subject: `Watchdog: ${alert.items.length} building${alert.items.length > 1 ? 's' : ''} changed`,
    html: `<div style="font-family:Inter,Arial,sans-serif;color:#14202E"><h2 style="color:#1B365D">parcelscrub Watchdog</h2>${sections.map((s) => s.html).join('')}<p style="font-size:12px;color:#5E6B7A">Public records from NYC Open Data; not legal advice. <a href="${esc(unsub)}">Unsubscribe</a></p></div>`,
    text: `${sections.map((s) => s.text).join('\n\n')}\n\nUnsubscribe: ${unsub}`,
  };
}

export async function sendWatchdogAlerts(
  db: Db,
  changes: SummaryChange[],
  email: IEmailSender,
  base: string,
  log: Logger,
): Promise<number> {
  if (changes.length === 0) return 0;
  const bins = changes.map((c) => c.bin);
  const [subs, previews] = await Promise.all([
    db.collection<BinSubscription>(COLLECTIONS.binSubscriptions).find({ bins: { $in: bins }, status: { $in: ['active', 'trialing'] } }).toArray(),
    db.collection<WatchPreview>(COLLECTIONS.watchPreviews).find({ bin: { $in: bins }, confirmed: true }).toArray(),
  ]);
  const alerts = planAlerts(changes, subs, previews);
  let sent = 0;
  for (const a of alerts) {
    const ok = await email.send(alertEmail(a, base));
    if (!ok) continue; // leave hash unset → retried next run
    sent++;
    if (a.recipientKind === 'subscription') {
      const set = Object.fromEntries(a.items.map((i) => [`lastAlertedHash.${i.bin}`, i.newHash]));
      await db.collection<BinSubscription>(COLLECTIONS.binSubscriptions).updateOne({ _id: a.recipientId }, { $set: set });
    } else {
      await db.collection<WatchPreview>(COLLECTIONS.watchPreviews).updateOne({ _id: a.recipientId }, { $set: { lastAlertedHash: a.items[0].newHash } });
    }
  }
  log.info({ alerts: alerts.length, sent }, 'watchdog alerts');
  return sent;
}
