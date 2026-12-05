/** Local Law 60/30-day reminders for Watchdog subscribers (nightly). */
import type { Db } from 'mongodb';
import { COLLECTIONS } from '../../../shared/db/collections.js';
import type { BinSubscription, BinSummary, LocalLawStatus } from '../../../shared/types/entities.js';
import type { IEmailSender } from '../services/email.js';
import type { Logger } from 'pino';

export const REMINDER_DAYS = [60, 30] as const;

export interface Reminder {
  email: string;
  bin: string;
  law: LocalLawStatus;
  daysOut: number;
}

/** Pure: which (subscriber, BIN, law) pairs hit a 60- or 30-day mark today. */
export function computeReminders(subs: BinSubscription[], summaries: BinSummary[], today = new Date()): Reminder[] {
  const byBin = new Map(summaries.map((s) => [s.bin, s]));
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const out: Reminder[] = [];
  for (const sub of subs) {
    if (sub.emailOptOut || !(sub.status === 'active' || sub.status === 'trialing')) continue;
    for (const bin of sub.bins) {
      const s = byBin.get(bin);
      if (!s) continue;
      for (const law of Object.values(s.localLaw)) {
        if (!law.dueDate) continue;
        const days = Math.round((Date.parse(`${law.dueDate}T00:00:00Z`) - todayUtc) / 86_400_000);
        if ((REMINDER_DAYS as readonly number[]).includes(days)) out.push({ email: sub.email, bin, law, daysOut: days });
      }
    }
  }
  return out;
}

export async function sendLocalLawReminders(db: Db, email: IEmailSender, base: string, log: Logger, today = new Date()): Promise<number> {
  const subs = await db
    .collection<BinSubscription>(COLLECTIONS.binSubscriptions)
    .find({ status: { $in: ['active', 'trialing'] } })
    .toArray();
  const bins = [...new Set(subs.flatMap((s) => s.bins))];
  const summaries = bins.length
    ? await db.collection<BinSummary>(COLLECTIONS.binSummaries).find({ _id: { $in: bins } }).toArray()
    : [];
  let sent = 0;
  for (const r of computeReminders(subs, summaries, today)) {
    const url = `${base}/building/${r.bin}`;
    const ok = await email.send({
      to: r.email,
      subject: `${r.law.label.split(' — ')[0]} due in ${r.daysOut} days (BIN ${r.bin})`,
      html: `<p>${r.law.label}</p><p>Due ${r.law.dueDate} — <a href="${url}">view building</a></p>`,
      text: `${r.law.label}\nDue ${r.law.dueDate}\n${url}`,
    });
    if (ok) sent++;
  }
  log.info({ sent }, 'local law reminders');
  return sent;
}
