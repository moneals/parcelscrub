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
import { maskRecordNo } from '../../../shared/domain/mask.js';
import { stableStringify } from '../../../shared/domain/stable.js';
import { isOpenPermit, isOpenViolation } from '../../../shared/domain/recordStatus.js';

export interface SummaryInput {
  building: Building;
  violations: Violation[];
  permits: PermitJob[];
  complaints: Complaint[];
  filings: LlFiling[];
  certificates: Certificate[];
  ll97Covered: boolean;
  today?: Date;
}

const DAY = 86_400_000;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** 2030–2034 LL97 limits (tCO2e per sq ft) by PLUTO class prefix — TODO(verify) against the LL97 rule tables. */
const LL97_LIMIT_2030: Array<[RegExp, number]> = [
  [/^[CDRS]/, 0.00407], // multifamily (R-2)
  [/^O/, 0.00269], // office (B)
  [/^K/, 0.00211], // retail (M)
  [/^[EF]/, 0.00175], // industrial / storage
];

export function estimateLl97ExcessTons(filings: LlFiling[], bldgClass?: string): number | undefined {
  const latest = filings.filter((f) => f.law === 'll84').sort((a, b) => (b.cycle ?? '').localeCompare(a.cycle ?? ''))[0];
  const ghg = Number(latest?.metrics?.ghgTons);
  const gfa = Number(latest?.metrics?.grossFloorArea);
  if (!Number.isFinite(ghg) || !Number.isFinite(gfa) || gfa <= 0) return undefined;
  const limit = LL97_LIMIT_2030.find(([re]) => re.test(bldgClass ?? ''))?.[1] ?? 0.00407;
  return Math.max(0, ghg - gfa * limit);
}

function teaser(input: SummaryInput): TeaserEvent[] {
  const events: TeaserEvent[] = [
    ...input.violations.map((v) => ({
      date: v.issueDate,
      source: v.source === 'ecb' ? 'OATH/ECB' : v.source === 'dobsafety' ? 'DOB NOW' : v.source.toUpperCase(),
      record: maskRecordNo(v.sourceId),
      description: v.description,
      status: v.status,
      amountUsd: v.balanceDueUsd ?? v.penaltyUsd ?? null,
    })),
    ...input.permits.map((p) => ({
      date: p.filedAt ?? p.issuedAt ?? '',
      source: p.source.startsWith('dobnow') ? 'DOB NOW' : 'DOB',
      record: maskRecordNo(p._id.split(':')[1] ?? p._id),
      description: [p.jobType, p.workType, p.description].filter(Boolean).join(' — ') || 'Permit / job filing',
      status: p.status,
      amountUsd: null,
    })),
    ...input.complaints
      .filter((c) => c.source !== '311')
      .map((c) => ({
        date: c.receivedAt,
        source: c.source.toUpperCase(),
        record: maskRecordNo(c._id.split(':')[1] ?? c._id, 2, 0),
        description: `Complaint: ${c.category}`,
        status: c.status,
        amountUsd: null,
      })),
  ];
  return events.filter((e) => e.date).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10);
}

export function computeSummary(input: SummaryInput): BinSummary {
  const today = input.today ?? new Date();
  const b = input.building;
  const v = input.violations;
  const activeDob = v.filter((x) => x.source === 'dob' && isOpenViolation(x));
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
  const since365 = isoDay(new Date(today.getTime() - 365 * DAY));

  const localLaw = computeLocalLaws({
    block: b.block,
    floors: b.pluto?.floors,
    bldgClass: b.pluto?.bldgClass,
    cd: b.pluto?.cd,
    filings: input.filings,
    ll97Covered: input.ll97Covered,
    ll97ExcessTons2030: input.ll97Covered ? estimateLl97ExcessTons(input.filings, b.pluto?.bldgClass) : undefined,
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
  const recordCount = v.length + input.permits.length + input.complaints.length + input.certificates.length;

  // Hash excludes rolling-window counts and timestamps so alerts fire only on record changes.
  const summaryHash = createHash('sha256')
    .update(stableStringify({ ...core, titleAlert, teaser: teaserRows, recordCount }))
    .digest('hex')
    .slice(0, 32);

  return {
    _id: b.bin,
    bin: b.bin,
    ...core,
    complaints90d: input.complaints.filter((c) => c.source === 'dob' && c.receivedAt >= since90).length,
    sr311_12mo: input.complaints.filter((c) => c.source === '311' && c.receivedAt >= since365).length,
    titleAlert,
    teaser: teaserRows,
    recordCount,
    summaryHash,
    computedAt: today.toISOString(),
  };
}
