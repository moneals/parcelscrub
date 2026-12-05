/** Title Alert — the conversion hook on the free building page. Pure rules, unit-testable. */
import type { BinSummary, TitleAlertLevel } from '../types/entities.js';

export type TitleAlertInput = Pick<BinSummary, 'dob' | 'ecb' | 'swo' | 'vacate' | 'hpd' | 'localLaw'>;

const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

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
    reasons.push(`${s.ecb.unresolved} unpaid ECB penalt${s.ecb.unresolved === 1 ? 'y' : 'ies'} (${usd(s.ecb.unpaidUsd)})`);
    score += s.ecb.unpaidUsd >= 10_000 ? 3 : 2;
  }
  if (s.localLaw.ll11.state === 'unsafe') {
    reasons.push('FISP facade filed UNSAFE');
    score += 3;
  }
  if (s.hpd.openC > 0) {
    reasons.push(`${s.hpd.openC} open HPD Class C (immediately hazardous)`);
    score += s.hpd.openC >= 5 ? 2 : 1;
  }
  if (s.dob.open >= 10) {
    reasons.push(`${s.dob.open} open DOB violations`);
    score += 1;
  }

  const level: TitleAlertLevel = score >= 6 ? 'severe' : score >= 3 ? 'elevated' : score >= 1 ? 'watch' : 'none';
  return { level, reasons };
}

/** One-sentence headline, e.g. "3 unpaid ECB penalties ($18,750) and an active SWO commonly surface at closing." */
export function titleAlertHeadline(s: TitleAlertInput): string {
  const parts: string[] = [];
  if (s.ecb.unpaidUsd > 0) {
    parts.push(`${s.ecb.unresolved} unpaid ECB penalt${s.ecb.unresolved === 1 ? 'y' : 'ies'} (${usd(s.ecb.unpaidUsd)})`);
  }
  if (s.swo.active) parts.push('an active SWO');
  if (s.vacate.active) parts.push('an active vacate order');
  if (parts.length === 0) {
    return s.hpd.openC > 0
      ? `${s.hpd.openC} open Class C HPD violations can delay closing and financing.`
      : 'No closing-critical items found in public records.';
  }
  const joined = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  return `${joined.charAt(0).toUpperCase()}${joined.slice(1)} commonly surface at closing.`;
}
