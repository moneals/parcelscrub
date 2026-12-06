/**
 * Read model used by the public JSON API, the SSR-lite renderer and the developer API.
 * Depends only on IDatabaseService (no SDKs).
 */
import type {
  BuildingResponse,
  CodeResponse,
  HomeResponse,
  IssueResponse,
  SearchResponse,
  SearchResult,
} from '../../../shared/types/api.js';
import type { LocalLaw, TeaserEvent } from '../../../shared/types/entities.js';
import { complaintEvent, permitEvent, violationEvent } from '../../../shared/domain/recordEvents.js';
import { dropBisMirrors, isOpenPermit } from '../../../shared/domain/recordStatus.js';
import {
  dossierTierOffers,
  toBuildingResponse,
  toBuildingView,
  toCodeView,
  toViolationView,
} from '../../../shared/domain/scorecard.js';
import { LOCAL_LAW_GUIDES } from '../../../shared/domain/localLawGuides.js';
import { buildingPath, codeKey, codePath, docIdToViolationId, issuePath, normalizeAddress, normalizeSearchQuery, titleCase, violationIdToDocId } from '../../../shared/domain/slug.js';
import { titleAlertHeadline } from '../../../shared/domain/titleAlert.js';
import type { IDatabaseService } from './interfaces/IDatabaseService.js';

export function streetViewLink(geo: { lat: number; lng: number } | undefined, embedKey?: string): BuildingResponse['streetView'] {
  if (!geo) return undefined;
  const at = `${geo.lat.toFixed(6)},${geo.lng.toFixed(6)}`;
  return embedKey
    ? { url: `https://www.google.com/maps/embed/v1/streetview?key=${encodeURIComponent(embedKey)}&location=${at}&fov=90`, embed: true }
    : { url: `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${at}`, embed: false };
}

/** Rows shown per free tab; `total` still counts every open item. */
export const OPEN_LIST_LIMIT = 200;
const PERMIT_CANDIDATES = 1000;

/** Open items for the free building tabs: masked, newest first, with amounts reserved for the dossier. */
export async function getOpenRecords(db: IDatabaseService, bin: string, today = new Date()): Promise<BuildingResponse['open']> {
  const since90 = new Date(today.getTime() - 90 * 86_400_000).toISOString().slice(0, 10);
  const [violations, permits, complaints] = await Promise.all([
    db.listOpenViolations(bin, OPEN_LIST_LIMIT),
    db.listUnclosedPermits(bin, PERMIT_CANDIDATES),
    db.listDobComplaintsSince(bin, since90, OPEN_LIST_LIMIT),
  ]);
  const openPermits = permits.filter((p) => isOpenPermit(p, today));
  const openViolations = dropBisMirrors(violations.items);
  // Beyond the first page, mirrors can't be matched; subtract the ones found so the total stays close.
  const violationTotal = violations.total - (violations.items.length - openViolations.length);
  const rows = <T>(items: T[], toEvent: (x: T) => TeaserEvent) =>
    items.slice(0, OPEN_LIST_LIMIT).map((x) => ({ ...toEvent(x), amountUsd: null }));
  return {
    violations: { items: rows(openViolations, violationEvent), total: violationTotal },
    permits: { items: rows(openPermits, permitEvent), total: openPermits.length },
    complaints: { items: rows(complaints.items, complaintEvent), total: complaints.total },
  };
}

export async function getBuildingResponse(
  db: IDatabaseService,
  bin: string,
  mapsEmbedKey?: string,
): Promise<BuildingResponse | null> {
  const [building, summary, open] = await Promise.all([db.getBuilding(bin), db.getSummary(bin), getOpenRecords(db, bin)]);
  if (!building || !summary) return null;
  const streetView = streetViewLink(building.geo, mapsEmbedKey);
  return { ...toBuildingResponse(building, summary, open), ...(streetView ? { streetView } : {}) };
}

const COUNT_TTL_MS = 60 * 60_000;
let cachedCount: { value: number; at: number } | null = null;

/** Published-building count, cached per instance (a full count is too heavy to run on every homepage view). */
async function buildingCount(db: IDatabaseService): Promise<number | null> {
  if (cachedCount && Date.now() - cachedCount.at < COUNT_TTL_MS) return cachedCount.value;
  try {
    cachedCount = { value: await db.countPublishedBuildings(), at: Date.now() };
    return cachedCount.value;
  } catch {
    return cachedCount?.value ?? null;
  }
}

export async function getHomeResponse(db: IDatabaseService, limit = 8): Promise<HomeResponse> {
  const [rows, count] = await Promise.all([db.listHighRisk(limit), buildingCount(db)]);
  return {
    buildingCount: count,
    highRisk: rows.map(({ building, summary }) => {
      const v = toBuildingView(building);
      return {
        bin: building.bin,
        address: `${v.addressLine}, ${v.cityLine}`,
        borough: building.borough,
        signal: summary.titleAlert.reasons.slice(0, 2).join(' · ') || titleAlertHeadline(summary),
        level: summary.titleAlert.level,
        path: v.canonicalPath,
      };
    }),
  };
}

export async function getIssueResponse(db: IDatabaseService, violationId: string): Promise<IssueResponse | null> {
  const violation = await db.getViolation(violationIdToDocId(violationId));
  if (!violation) return null;
  const [building, code] = await Promise.all([
    db.getBuilding(violation.bin),
    violation.code ? db.getViolationCode(codeKey(violation.source, violation.code)) : Promise.resolve(null),
  ]);
  const view = toViolationView(violation);
  const bView = building ? toBuildingView(building) : null;
  return {
    violation: view,
    code: code ? toCodeView(code) : null,
    building: {
      bin: violation.bin,
      addressLine: bView?.addressLine ?? `BIN ${violation.bin}`,
      cityLine: bView?.cityLine ?? '',
      borough: bView?.borough ?? 'Manhattan',
      canonicalPath: bView?.canonicalPath ?? buildingPath(violation.bin),
    },
    tiers: dossierTierOffers(code?.dossierTier ?? 39),
  };
}

export function isLocalLaw(code: string): code is LocalLaw {
  return code === 'll11' || code === 'll126' || code === 'll152' || code === 'll97';
}

export async function getCodeResponse(db: IDatabaseService, code: string): Promise<CodeResponse | null> {
  if (isLocalLaw(code)) {
    const guide = LOCAL_LAW_GUIDES[code];
    return {
      code,
      plainEnglish: guide.summary,
      cure: guide.checklist,
      tiers: dossierTierOffers(39),
      detail: null,
      guide,
    };
  }
  const c = await db.getViolationCode(code);
  if (!c) return null;
  const detail = toCodeView(c);
  return {
    code: c._id,
    plainEnglish: c.plainEnglish,
    cure: c.typicalCure,
    tiers: dossierTierOffers(c.dossierTier),
    detail,
    guide: null,
  };
}

/** Address / BIN / BBL / violation-number lookup. */
/**
 * Source ids to try for a typed violation number. OATH summonses print DOB/ECB tickets zero-padded ("034044233R")
 * while DOB stores them unpadded ("34044233R"), so a leading-zero query also tries the stripped form.
 */
export function violationNumberCandidates(query: string): string[] {
  const id = query.trim().toUpperCase();
  const stripped = id.replace(/^0+/, '');
  return stripped && stripped !== id ? [id, stripped] : [id];
}

export async function search(db: IDatabaseService, q: string, limit: number): Promise<SearchResponse> {
  const query = q.trim();
  const results: SearchResult[] = [];

  if (/^[1-5]\d{6}$/.test(query)) {
    const b = await db.getBuilding(query);
    if (b) results.push(buildingResult(b));
  }

  const bblDigits = query.replace(/[-/\s]/g, '');
  if (/^[1-5]\d{9}$/.test(bblDigits)) {
    for (const b of await db.findBuildingsByBbl(bblDigits, limit)) results.push(buildingResult(b));
  }

  if (/^[A-Za-z0-9*-]{6,20}$/.test(query) && /\d/.test(query)) {
    for (const sourceId of violationNumberCandidates(query)) {
      for (const v of await db.findViolationsBySourceId(sourceId, 5)) {
        const id = docIdToViolationId(v._id);
        results.push({
          type: 'violation',
          violationId: id,
          bin: v.bin,
          label: `${v.source.toUpperCase()} ${v.sourceId}`,
          sublabel: v.description,
          path: issuePath(id),
        });
      }
    }
  }

  // Violation codes are short (ECB `B8F`, HPD `568`, DOB `LL1081`); the same code can exist at several agencies.
  if (/^[A-Za-z0-9/*._-]{1,20}$/.test(query) && /\d/.test(query)) {
    for (const c of await db.findViolationCodes(query.toUpperCase(), 5)) {
      const v = toCodeView(c);
      results.push({ type: 'code', code: v.key, label: `${v.label} — ${v.title}`, path: codePath(v.key) });
    }
  }

  if (results.length < limit && /[A-Za-z]/.test(query)) {
    for (const b of await db.searchBuildings(normalizeSearchQuery(query), limit - results.length)) {
      if (!results.some((r) => r.bin === b.bin && r.type === 'building')) results.push(buildingResult(b));
    }
  }

  return { results: results.slice(0, limit) };
}

function buildingResult(b: Parameters<typeof toBuildingView>[0]): SearchResult {
  const v = toBuildingView(b);
  return {
    type: 'building',
    bin: b.bin,
    label: `${v.addressLine}, ${v.cityLine}`,
    sublabel: `BIN ${b.bin} · BBL ${v.bblDisplay} · ${titleCase(b.borough)}`,
    path: v.canonicalPath,
  };
}
