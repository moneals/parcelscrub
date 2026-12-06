/** Scorecard + view mapping from persisted entities to masked public views. */
import type {
  BuildingResponse,
  BuildingSummaryView,
  BuildingView,
  CodeView,
  DossierTierOffer,
  ScorecardView,
  ViolationView,
} from '../types/api.js';
import type { BinSummary, Building, DossierTier, Violation, ViolationCode } from '../types/entities.js';
import { maskRecordNo } from './mask.js';
import { buildingPath, CITY_BY_BORO, formatBbl, issuePath, docIdToViolationId, titleCase } from './slug.js';
import { titleAlertHeadline } from './titleAlert.js';
import { VIOLATION_DOSSIER_TIERS } from './pricing.js';

export function toScorecard(s: BinSummary): ScorecardView {
  return {
    dobOpen: s.dob.open,
    ecbUnresolved: s.ecb.unresolved,
    ecbUnpaidUsd: s.ecb.unpaidUsd,
    permitsOpen: s.permits.open,
    hpdOpen: s.hpd.openA + s.hpd.openB + s.hpd.openC,
    hpdClassC: s.hpd.openC,
    complaints90d: s.complaints90d,
    sr311_12mo: s.sr311_12mo,
  };
}

export function toBuildingView(b: Building): BuildingView {
  const addressLine = titleCase(`${b.address.houseNo} ${b.address.street}`);
  return {
    bin: b.bin,
    bbl: b.bbl,
    bblDisplay: formatBbl(b.bbl),
    borough: b.borough,
    block: b.block,
    lot: b.lot,
    addressLine,
    cityLine: `${CITY_BY_BORO[b.borough]} NY ${b.address.zip}`.trim(),
    akas: b.akas.map((a) => a.label),
    yearBuilt: b.pluto?.yearBuilt,
    floors: b.pluto?.floors,
    unitsRes: b.pluto?.unitsRes,
    bldgClass: b.pluto?.bldgClass,
    bldgClassLabel: b.pluto?.bldgClassLabel,
    zoning: b.pluto?.zoning,
    communityDistrict: b.pluto?.cd,
    historicDistrict: b.landmark?.historicDistrict,
    individualLandmark: Boolean(b.landmark?.individual),
    co: { exists: Boolean(b.co?.exists), issued: b.co?.issued },
    slug: b.slug,
    canonicalPath: buildingPath(b.bin, b.slug),
  };
}

export function toSummaryView(s: BinSummary): BuildingSummaryView {
  return {
    scorecard: toScorecard(s),
    swo: s.swo,
    vacate: s.vacate,
    localLaws: [s.localLaw.ll11, s.localLaw.ll126, s.localLaw.ll152, s.localLaw.ll97],
    titleAlert: { level: s.titleAlert.level, headline: titleAlertHeadline(s), reasons: s.titleAlert.reasons },
    asOf: s.computedAt,
    recordCount: s.recordCount,
  };
}

export function toBuildingResponse(b: Building, s: BinSummary, open: BuildingResponse['open']): BuildingResponse {
  // Summaries computed before maskRecordNo capped its dots still hold ~25-dot masks for long DOB NOW ids.
  const teaser = s.teaser.slice(0, 10).map((e) => ({ ...e, record: e.record.replace(/•{9,}/g, '••••••••') }));
  return { building: toBuildingView(b), summary: toSummaryView(s), teaser, open };
}

const SOURCE_LABEL: Record<Violation['source'], string> = {
  dob: 'DOB',
  ecb: 'OATH/ECB',
  oath: 'OATH',
  hpd: 'HPD',
  dobsafety: 'DOB NOW Safety',
};

/**
 * Selective indexing (plan R4, open decision — default implemented):
 * index open violations, or penalties ≥ $1k, or HPD Class B/C issued in the last 5 years.
 */
export function isIndexableViolation(v: Violation, today = new Date()): boolean {
  const open = !/^(closed|resolved|dismissed|paid|cured)/i.test(v.status);
  const bigPenalty = (v.penaltyUsd ?? 0) >= 1000;
  const fiveYearsAgo = new Date(today.getTime() - 5 * 365 * 86_400_000).toISOString().slice(0, 10);
  const recentBC = v.source === 'hpd' && /^[BC]$/.test(v.class ?? '') && v.issueDate >= fiveYearsAgo;
  return open || bigPenalty || recentBC;
}

export function toViolationView(v: Violation): ViolationView {
  const id = docIdToViolationId(v._id);
  return {
    id,
    source: v.source,
    sourceLabel: SOURCE_LABEL[v.source],
    recordNo: v.sourceId,
    bin: v.bin,
    issueDate: v.issueDate,
    status: v.status,
    code: v.code,
    description: v.description,
    penaltyUsd: v.penaltyUsd,
    balanceDueUsd: v.balanceDueUsd,
    hearing: v.hearing,
    class: v.class,
    canonicalPath: issuePath(id),
    indexable: isIndexableViolation(v),
  };
}

export function toCodeView(c: ViolationCode): CodeView {
  return {
    key: c._id,
    code: c.code,
    agency: c.agency,
    label: `${SOURCE_LABEL[c.source] ?? c.agency} ${c.source === 'hpd' ? 'order' : 'code'} ${c.code}`,
    title: c.title,
    plainEnglish: c.plainEnglish,
    cure: c.typicalCure,
    typicalPenaltyUsd: c.typicalPenaltyUsd,
    recordCount: c.recordCount,
    recommendedTier: c.dossierTier,
  };
}

export function dossierTierOffers(recommended: DossierTier = 39): DossierTierOffer[] {
  return ([19, 29, 39] as const).map((tier) => ({
    tier,
    name: VIOLATION_DOSSIER_TIERS[tier].name,
    priceUsd: tier,
    includes: VIOLATION_DOSSIER_TIERS[tier].includes,
    recommended: tier === recommended,
  }));
}

/** Mask a teaser record number for the free page. */
export const maskTeaserRecord = (recordNo: string) => maskRecordNo(recordNo);
