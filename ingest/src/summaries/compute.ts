/**
 * Pure per-BIN summary computation (unit-testable, no I/O). Mirrors bin_summaries in plan §2.
 * SWO / vacate derivation (plan R8) combines DOB violations (SWO / vacate wording) and HPD vacate orders.
 */
import { createHash } from 'node:crypto';
import type {
  BinSummary,
  Building,
  Certificate,
  Complaint,
  LlFiling,
  PermitJob,
  TeaserEvent,
  Violation,
} from '../../../shared/types/entities.js';
import { computeLocalLaws } from '../../../shared/domain/localLaw.js';
import { computeTitleAlert } from '../../../shared/domain/titleAlert.js';
import { complaintEvent, permitEvent, violationEvent } from '../../../shared/domain/recordEvents.js';
import { stableStringify } from '../../../shared/domain/stable.js';
import { dropBisMirrors, isOpenPermit, isOpenViolation } from '../../../shared/domain/recordStatus.js';

export interface SummaryInput {
  building: Building;
  violations: Violation[];
  permits: PermitJob[];
  complaints: Complaint[];
  filings: LlFiling[];
  certificates: Certificate[];
  ll97Covered: boolean;
  /** CBL compliance pathway (0 = Article 320 from 2024, 1 = rent-regulated from 2026, 2 = from 2035, 3 = Article 321, 4 = city/NYCHA). */
  ll97Pathway?: number;
  /**
   * 311 complaints counted in the database instead of loaded (the summary only uses their counts). Added to any 311
   * rows in `complaints`, so callers may pass either form.
   */
  sr311Counts?: Sr311Counts;
  today?: Date;
}

export interface Sr311Counts {
  total: number;
  /** `receivedAt >= since365(today)` */
  last12mo: number;
}

const DAY = 86_400_000;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
/** Start of the 311 12-month window (inclusive, compared as an ISO string with `receivedAt`). */
export const since365 = (today: Date) => isoDay(new Date(today.getTime() - 365 * DAY));
/** Current definition of `dob.open` (see BinSummary.dobBasis). */
export const DOB_BASIS = 2;

/**
 * 2024–2029 statutory limits (tCO2e per sq ft per year, NYC Admin Code §28-320.3.1) by occupancy group, mapped from
 * the PLUTO building class. Compared with LL84's location-based GHG, whose grid factors match this period; 2030+
 * limits are NOT used because LL97's lower 2030 electricity coefficient would make LL84-based estimates overstate
 * penalties. Only values verified against the code text are used; other classes get no estimate.
 */
const LL97_LIMIT_2024: Array<[RegExp, number]> = [
  [/^[CDRS]/, 0.00675], // multifamily (R-2)
  [/^O/, 0.00846], // office (B)
  [/^[JP]/, 0.01074], // theatres / places of assembly (A)
  [/^W/, 0.00758], // educational (E)
  [/^F/, 0.00574], // factory / industrial (F)
  [/^E/, 0.00426], // warehouses / storage (S)
];

/** Pathways whose limits apply now under Article 320 (CP0 from 2024, CP1 rent-regulated from 2026). */
const ARTICLE_320_NOW = new Set([0, 1]);

/** Annual tCO2e over the current-period limit, from the latest LL84 filing (rough, single-occupancy estimate). */
export function estimateLl97ExcessTons(filings: LlFiling[], bldgClass?: string, pathway?: number): number | undefined {
  if (pathway !== undefined && !ARTICLE_320_NOW.has(pathway)) return undefined;
  const latest = filings.filter((f) => f.law === 'll84').sort((a, b) => (b.cycle ?? '').localeCompare(a.cycle ?? ''))[0];
  const ghg = Number(latest?.metrics?.ghgTons);
  const gfa = Number(latest?.metrics?.grossFloorArea);
  if (!Number.isFinite(ghg) || !Number.isFinite(gfa) || gfa <= 0) return undefined;
  const limit = LL97_LIMIT_2024.find(([re]) => re.test(bldgClass ?? ''))?.[1];
  if (limit === undefined) return undefined;
  return Math.max(0, ghg - gfa * limit);
}

function teaser(input: SummaryInput): TeaserEvent[] {
  const events: TeaserEvent[] = [
    ...input.violations.map(violationEvent),
    ...input.permits.map(permitEvent),
    ...input.complaints.filter((c) => c.source !== '311').map(complaintEvent),
  ];
  return events.filter((e) => e.date).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10);
}

export function computeSummary(input: SummaryInput): BinSummary {
  const today = input.today ?? new Date();
  const b = input.building;
  const v = input.violations;
  // BIS + DOB NOW Safety, minus the safety violations DOB mirrors into BIS (same list as the building page tab).
  const activeDob = dropBisMirrors(v.filter((x) => (x.source === 'dob' || x.source === 'dobsafety') && isOpenViolation(x)));
  const ecbOpen = v.filter((x) => x.source === 'ecb' && isOpenViolation(x));
  const hpdOpen = v.filter((x) => x.source === 'hpd' && x.class !== 'VACATE' && isOpenViolation(x));

  const swoRows = activeDob.filter((x) => /stop work|\bswo\b/i.test(`${x.description} ${x.class ?? ''}`));
  const dobVacate = activeDob.filter((x) => /vacate/i.test(x.description));
  const hpdVacate = v.filter((x) => x.source === 'hpd' && x.class === 'VACATE' && x.status === 'Active');
  const earliest = (rows: Violation[]) => rows.map((r) => r.issueDate).sort()[0];

  const swo: BinSummary['swo'] = swoRows.length
    ? {
        active: true,
        since: earliest(swoRows),
        scope: swoRows.some((x) => /partial/i.test(x.description)) ? 'partial' : 'full',
        reason: swoRows[0].description,
      }
    : { active: false };
  const vacate: BinSummary['vacate'] =
    hpdVacate.length || dobVacate.length
      ? { active: true, source: hpdVacate.length ? 'HPD' : 'DOB', since: earliest([...hpdVacate, ...dobVacate]) }
      : { active: false };

  const since90 = isoDay(new Date(today.getTime() - 90 * DAY));
  const sinceYear = since365(today);

  const localLaw = computeLocalLaws({
    block: b.block,
    floors: b.pluto?.floors,
    bldgClass: b.pluto?.bldgClass,
    cd: b.pluto?.cd,
    filings: input.filings,
    ll97Covered: input.ll97Covered,
    ll97Pathway: input.ll97Pathway,
    ll97ExcessTons: input.ll97Covered ? estimateLl97ExcessTons(input.filings, b.pluto?.bldgClass, input.ll97Pathway) : undefined,
    today,
  });

  const core = {
    dob: { open: activeDob.length },
    ecb: {
      unresolved: ecbOpen.length,
      unpaidUsd: Math.round(ecbOpen.reduce((sum, x) => sum + Math.max(0, x.balanceDueUsd ?? 0), 0)),
    },
    permits: { open: input.permits.filter((p) => isOpenPermit(p, today)).length },
    swo,
    vacate,
    hpd: {
      openA: hpdOpen.filter((x) => x.class === 'A').length,
      openB: hpdOpen.filter((x) => x.class === 'B').length,
      openC: hpdOpen.filter((x) => x.class === 'C').length,
    },
    localLaw,
  };
  const titleAlert = computeTitleAlert(core);
  const teaserRows = teaser(input);
  const recordCount =
    v.length + input.permits.length + input.complaints.length + (input.sr311Counts?.total ?? 0) + input.certificates.length;

  // Hash excludes rolling-window counts and timestamps so alerts fire only on record changes.
  const summaryHash = createHash('sha256')
    .update(stableStringify({ ...core, titleAlert, teaser: teaserRows, recordCount }))
    .digest('hex')
    .slice(0, 32);

  return {
    _id: b.bin,
    bin: b.bin,
    ...core,
    dobBasis: DOB_BASIS,
    complaints90d: input.complaints.filter((c) => c.source === 'dob' && c.receivedAt >= since90).length,
    sr311_12mo:
      input.complaints.filter((c) => c.source === '311' && c.receivedAt >= sinceYear).length + (input.sr311Counts?.last12mo ?? 0),
    titleAlert,
    teaser: teaserRows,
    recordCount,
    summaryHash,
    computedAt: today.toISOString(),
  };
}
