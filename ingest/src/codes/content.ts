/**
 * Plain-English text, cure steps and dossier tier for a violation code, by agency (pure, unit-testable).
 * Agency facts here are cited in README "Violation codes".
 */
import type { DossierTier, ViolationSource } from '../../../shared/types/entities.js';

export interface CodeStats {
  source: ViolationSource;
  code: string;
  /** Most common description recorded for this code. */
  description: string;
  /** Official short label from the agency dataset (ECB / DOB), when available. */
  label?: string;
  recordCount: number;
  /** Average imposed penalty across records that carry one. */
  avgPenaltyUsd?: number;
  /** Most common HPD class (A/B/C) for HPD orders. */
  hpdClass?: string;
}

export interface CodeContent {
  agency: string;
  title: string;
  plainEnglish: string;
  typicalCure: string[];
  typicalPenaltyUsd?: number;
  dossierTier: DossierTier;
}

const SEVERE = /stop work|vacate|unsafe|hazard|imminent|collapse|without (a )?permit|work w\/o|illegal (conversion|occupancy)/i;

/** Short, readable title from a raw agency description. */
export function titleFromDescription(raw: string, fallback: string): string {
  const cleaned = raw
    .replace(/\s+/g, ' ')
    .replace(/^(violation issued|vio(lation)?)\s*[-:]\s*/i, '')
    .trim();
  if (!cleaned) return fallback;
  const first = cleaned.split(/(?<=[.;])\s/)[0].replace(/[.;]$/, '');
  const short = first.length > 110 ? `${first.slice(0, 107).replace(/\s+\S*$/, '')}…` : first;
  return short === short.toUpperCase() ? short.charAt(0) + short.slice(1).toLowerCase() : short;
}

const LOCATION_CUT =
  /\s+(located at|at (the )?(north|south|east|west|ceiling|floor)\b|at (the )?(bu[io]l?ding|bldg|public|rear|front|street|cellar|roof|apt)\b|in the (entire |\d+(st|nd|rd|th) )?(apartment|room|bathroom|kitchen|bedroom|living|foyer|public|hall|entrance|stair|cellar|basement|roof|building|premises)|in apt\b)/i;

/**
 * HPD Notice of Violation text → generic order title: drop the Housing Maintenance Code / MDL section prefix and the
 * apartment-specific location ("§ 27-2031 ADM CODE PROVIDE HOT WATER … LOCATED AT APT 21" → "Provide hot water …").
 */
export function hpdTitle(raw: string, fallback: string): string {
  let t = raw.replace(/\s+/g, ' ').trim();
  const colon = t.search(/:\s*(?=[A-Z§])/);
  if (colon >= 0 && colon < 120 && /§|HMC|ADM|MDL|RCNY/i.test(t.slice(0, colon))) t = t.slice(colon + 1).trim();
  t = t.replace(/^((HMC|ADM CODE|ADM|MDL|RCNY|SECTION|§|\d[\d.\-()]*[A-Za-z]?|AND|[,;:])\s*)+/i, '').trim();
  const cut = t.search(LOCATION_CUT);
  if (cut > 15) t = t.slice(0, cut);
  t = t.replace(/[\s,.;:]+$/, '').replace(/\.{2,}.*/, '');
  if (t.length < 8) return fallback;
  return titleFromDescription(t.toLowerCase().replace(/^\w/, (c) => c.toUpperCase()), fallback);
}

const roundPenalty = (n?: number) => (n && n > 0 ? Math.round(n / 25) * 25 : undefined);
const money = (n: number) => `$${n.toLocaleString('en-US')}`;

const HPD_DEADLINE: Record<string, string> = {
  C: 'generally within 24 hours (some Class C conditions, such as lead-based paint and window guards, allow 21 days)',
  B: 'within 30 days',
  A: 'within 90 days',
};

export function codeContent(s: CodeStats): CodeContent {
  const fallback = `${s.source.toUpperCase()} ${s.code}`;
  const title =
    s.source === 'hpd'
      ? hpdTitle(s.description, fallback)
      : s.source === 'dobsafety'
        ? titleFromDescription(s.description.replace(/\b(19|20)\d{2}\s+/g, '').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()), fallback)
        : (s.label ?? titleFromDescription(s.description, fallback));
  const penalty = roundPenalty(s.avgPenaltyUsd);
  const severe = SEVERE.test(`${s.label ?? ''} ${s.description}`);
  const quoted = `“${title}”`;

  switch (s.source) {
    case 'ecb':
    case 'oath':
      return {
        agency: 'OATH/ECB (Department of Buildings)',
        title,
        plainEnglish:
          `OATH/ECB infraction code ${s.code} is a Department of Buildings summons for ${quoted}. ` +
          `It is decided at the Office of Administrative Trials and Hearings (OATH)${penalty ? `; penalties imposed for this code average about ${money(penalty)}` : ''}. ` +
          'Unpaid OATH penalties become judgments, and open ECB violations surface in title and lender searches.',
        typicalCure: [
          'Correct the condition described in the summons (a licensed professional may be required).',
          'File a Certificate of Correction with DOB before the first hearing date — for many lower-class violations an accepted certificate resolves the summons without a penalty.',
          'Otherwise attend the OATH hearing or accept a stipulation if offered; missing the hearing results in a much higher default penalty.',
          'Pay any imposed penalty, then confirm the violation shows as resolved / certified on BIS or DOB NOW.',
        ],
        typicalPenaltyUsd: penalty,
        dossierTier: severe || (penalty ?? 0) >= 5_000 ? 39 : 29,
      };
    case 'hpd': {
      const cls = s.hpdClass?.toUpperCase();
      const label = cls === 'C' ? ' (immediately hazardous)' : cls === 'B' ? ' (hazardous)' : cls === 'A' ? ' (non-hazardous)' : '';
      return {
        agency: 'HPD (Housing Maintenance Code)',
        title,
        plainEnglish:
          `HPD order ${s.code} is a Housing Maintenance Code violation for ${quoted}. ` +
          (cls ? `It is usually issued as Class ${cls}${label}, which must be corrected ${HPD_DEADLINE[cls]} and then certified to HPD. ` : '') +
          (cls
            ? 'Uncertified violations stay open on the building record and can lead to HPD litigation or emergency repairs billed to the owner.'
            : 'The owner must correct the condition by the deadline for its class (Class C generally 24 hours, B 30 days, A 90 days) and certify the correction to HPD; uncertified violations stay open on the building record.'),
        typicalCure: [
          'Correct the condition in the apartment or public area named on the Notice of Violation.',
          'Certify the correction to HPD by the certification date on the notice.',
          'Keep proof of the repair; HPD may re-inspect, and falsely certifying is itself a violation.',
          'If the certification date has passed, correct the condition and request a dismissal re-inspection from HPD.',
        ],
        dossierTier: cls === 'C' || severe ? 29 : 19,
      };
    }
    case 'dobsafety':
      return {
        agency: 'DOB NOW: Safety',
        title,
        plainEnglish:
          `DOB NOW: Safety violation type ${s.code}: ${quoted}. ` +
          'These civil-penalty violations are issued for missing, late or deficient compliance filings (facade, boiler, elevator, parking-structure and similar programs)' +
          `${penalty ? `; recorded penalties for this type average about ${money(penalty)}` : ''}. ` +
          'They stay active until the required filing is accepted and the penalty is resolved.',
        typicalCure: [
          'Submit or correct the required filing in DOB NOW: Safety through the responsible licensed professional.',
          'Pay the civil penalty shown on the violation in DOB NOW.',
          'If you believe it was issued in error, request a waiver or dismissal through DOB before paying.',
          'Confirm the violation status changes from Active to Resolved or Dismissed.',
        ],
        typicalPenaltyUsd: penalty,
        dossierTier: severe ? 39 : 29,
      };
    case 'dob':
    default:
      return {
        agency: 'Department of Buildings',
        title,
        plainEnglish:
          `DOB violation type ${s.code}: ${quoted}. ` +
          'DOB violations are administrative notices that stay active on the property record until DOB dismisses them; ' +
          'open DOB violations commonly appear in title searches and can hold up permits, sign-offs and Certificates of Occupancy.',
        typicalCure: [
          'Correct the condition, filing any required permit or compliance report through a licensed professional.',
          'Request dismissal of the violation from DOB with proof of correction.',
          'Pay any associated civil penalty.',
          'Confirm the violation shows as dismissed / resolved on BIS.',
        ],
        dossierTier: severe ? 39 : 19,
      };
  }
}
