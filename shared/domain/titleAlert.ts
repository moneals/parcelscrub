/**
 * Title Alert — the conversion hook on the free building page. Pure rules, unit-testable.
 * Weighted toward what title companies, lenders and buyers' attorneys actually chase before closing:
 * vacate/SWO orders, unpaid or pending OATH/ECB, open DOB violations, permits/jobs never signed off,
 * hazardous HPD conditions and overdue Local Law filings.
 */
import type { BinSummary, TitleAlertLevel } from '../types/entities.js';

export type TitleAlertInput = Pick<BinSummary, 'dob' | 'ecb' | 'permits' | 'swo' | 'vacate' | 'hpd' | 'localLaw'>;

const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function computeTitleAlert(s: TitleAlertInput): { level: TitleAlertLevel; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;

  if (s.vacate.active) {
    reasons.push(`Active vacate order${s.vacate.source ? ` (${s.vacate.source})` : ''}`);
    score += 5;
  }
  if (s.swo.active) {
    reasons.push(`Active ${s.swo.scope === 'partial' ? 'partial ' : ''}stop work order${s.swo.since ? ` since ${s.swo.since}` : ''}`);
    score += 4;
  }
  if (s.ecb.unpaidUsd > 0) {
    reasons.push(`${plural(s.ecb.unresolved, 'unresolved OATH/ECB violation', 'unresolved OATH/ECB violations')} with ${usd(s.ecb.unpaidUsd)} unpaid`);
    score += s.ecb.unpaidUsd >= 10_000 ? 3 : 2;
  } else if (s.ecb.unresolved > 0) {
    reasons.push(`${plural(s.ecb.unresolved, 'OATH/ECB violation', 'OATH/ECB violations')} awaiting hearing or certification`);
    score += 1;
  }
  if (s.localLaw.ll11.state === 'unsafe') {
    reasons.push('FISP facade filed UNSAFE');
    score += 3;
  }
  if (s.hpd.openC > 0) {
    reasons.push(`${plural(s.hpd.openC, 'open HPD Class C violation', 'open HPD Class C violations')} (immediately hazardous)`);
    score += s.hpd.openC >= 5 ? 2 : 1;
  }
  if (s.dob.open > 0) {
    reasons.push(`${plural(s.dob.open, 'open DOB violation', 'open DOB violations')}`);
    score += s.dob.open >= 10 ? 2 : 1;
  }
  if (s.permits.open > 0) {
    reasons.push(`${plural(s.permits.open, 'permit or job not signed off', 'permits or jobs not signed off')}`);
    score += s.permits.open >= 10 ? 2 : 1;
  }
  const overdue = (['ll11', 'll126', 'll152'] as const).filter((l) => s.localLaw[l].state === 'overdue');
  if (overdue.length) {
    reasons.push(`Overdue Local Law filing${overdue.length > 1 ? 's' : ''}: ${overdue.map((l) => l.toUpperCase()).join(', ')}`);
    score += 1;
  }
  const ll97 = s.localLaw.ll97.estPenaltyUsd ?? 0;
  if (ll97 > 0) {
    reasons.push(`Estimated LL97 emissions penalty ${usd(ll97)}/yr at current limits`);
    score += 1;
  }

  const level: TitleAlertLevel = score >= 6 ? 'severe' : score >= 3 ? 'elevated' : score >= 1 ? 'watch' : 'none';
  return { level, reasons };
}

/** One-sentence headline, e.g. "3 unpaid ECB penalties ($18,750) and an active SWO commonly surface at closing." */
export function titleAlertHeadline(s: TitleAlertInput): string {
  const parts: string[] = [];
  if (s.vacate.active) parts.push('an active vacate order');
  if (s.swo.active) parts.push('an active stop work order');
  if (s.ecb.unpaidUsd > 0) parts.push(`${usd(s.ecb.unpaidUsd)} in unpaid OATH/ECB penalties`);
  if (s.permits.open > 0) parts.push(plural(s.permits.open, 'open permit', 'open permits'));
  if (s.dob.open > 0 && parts.length < 3) parts.push(plural(s.dob.open, 'open DOB violation', 'open DOB violations'));
  if (parts.length === 0) {
    return s.hpd.openC > 0
      ? `${plural(s.hpd.openC, 'open Class C HPD violation', 'open Class C HPD violations')} can delay closing and financing.`
      : 'No closing-critical items found in public records.';
  }
  const joined = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  return `${joined.charAt(0).toUpperCase()}${joined.slice(1)} may delay closing or refinancing.`;
}
