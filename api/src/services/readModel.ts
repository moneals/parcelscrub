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
import type { LocalLaw } from '../../../shared/types/entities.js';
import {
  dossierTierOffers,
  toBuildingResponse,
  toBuildingView,
  toCodeView,
  toViolationView,
} from '../../../shared/domain/scorecard.js';
import { LOCAL_LAW_GUIDES } from '../../../shared/domain/localLawGuides.js';
import { buildingPath, codePath, docIdToViolationId, issuePath, normalizeAddress, titleCase, violationIdToDocId } from '../../../shared/domain/slug.js';
import { titleAlertHeadline } from '../../../shared/domain/titleAlert.js';
import type { IDatabaseService } from './interfaces/IDatabaseService.js';

export async function getBuildingResponse(db: IDatabaseService, bin: string): Promise<BuildingResponse | null> {
  const [building, summary] = await Promise.all([db.getBuilding(bin), db.getSummary(bin)]);
  if (!building || !summary) return null;
  return toBuildingResponse(building, summary);
}

export async function getHomeResponse(db: IDatabaseService, limit = 8): Promise<HomeResponse> {
  const rows = await db.listHighRisk(limit);
  return {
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
    violation.code ? db.getViolationCode(violation.code) : Promise.resolve(null),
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
    code: c.code,
    plainEnglish: c.plainEnglish,
    cure: c.typicalCure,
    tiers: dossierTierOffers(c.dossierTier),
    detail,
    guide: null,
  };
}

/** Address / BIN / BBL / violation-number lookup. */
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
    for (const v of await db.findViolationsBySourceId(query.toUpperCase(), 5)) {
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
    const code = await db.getViolationCode(query);
    if (code) {
      results.push({ type: 'code', code: code.code, label: `${code.code} — ${code.title}`, path: codePath(code.code) });
    }
  }

  if (results.length < limit && /[A-Za-z]/.test(query)) {
    for (const b of await db.searchBuildings(normalizeAddress(query), limit - results.length)) {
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
