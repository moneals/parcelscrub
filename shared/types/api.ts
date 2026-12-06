/**
 * HTTP contracts shared by web (SPA) and api (Functions).
 * Every route in plan Section 9 has a request/response type here.
 */
import type {
  BinSummary,
  Borough,
  Building,
  DevApiTier,
  DossierTier,
  LocalLaw,
  LocalLawStatus,
  OrderKind,
  OrderStatus,
  PermitJob,
  ReportFormat,
  ReportStatus,
  TeaserEvent,
  TitleAlertLevel,
  Violation,
  ViolationCode,
  WatchdogPlan,
} from './entities.js';

// ---------- Errors ----------
export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'BAD_REQUEST',
  'UNAUTHORIZED',
  'NOT_FOUND',
  'FORBIDDEN',
  'CONFLICT',
  'GONE',
  'RATE_LIMITED',
  'SERVICE_UNAVAILABLE',
  'INTERNAL_ERROR',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ErrorResponse {
  error: { code: ErrorCode; message: string; details?: unknown };
}

// ---------- Health (route 1) ----------
export type HealthStatus = 'healthy' | 'degraded' | 'unhealthy';
export interface HealthResponse {
  status: HealthStatus;
  services: Record<string, boolean>;
}

// ---------- Public views (masked; safe for free pages) ----------
export interface BuildingView {
  bin: string;
  bbl: string;
  bblDisplay: string; // 3-01234-0056
  borough: Borough;
  block: string;
  lot: string;
  addressLine: string; // 1418 Bedford Ave
  cityLine: string; // Brooklyn NY 11216
  akas: string[];
  yearBuilt?: number;
  floors?: number;
  unitsRes?: number;
  bldgClass?: string;
  bldgClassLabel?: string;
  zoning?: string;
  communityDistrict?: string;
  historicDistrict?: string;
  individualLandmark: boolean;
  co: { exists: boolean; issued?: string };
  slug: string;
  canonicalPath: string; // /building/3031427/1418-bedford-ave-brooklyn
}

export interface ScorecardView {
  dobOpen: number;
  ecbUnresolved: number;
  ecbUnpaidUsd: number;
  permitsOpen: number;
  hpdOpen: number;
  hpdClassC: number;
  complaints90d: number;
  sr311_12mo: number;
}

export interface BuildingSummaryView {
  scorecard: ScorecardView;
  swo: BinSummary['swo'];
  vacate: BinSummary['vacate'];
  localLaws: LocalLawStatus[];
  titleAlert: { level: TitleAlertLevel; headline: string; reasons: string[] };
  asOf: string;
  /** Total public records behind the teaser (shown as "5 of N" on the free page). */
  recordCount?: number;
}

/** Route 5 — GET /api/buildings/{bin} */
export interface BuildingResponse {
  building: BuildingView;
  summary: BuildingSummaryView;
  teaser: TeaserEvent[];
  /** Every open item per tab (masked, no amounts), so the free tabs list what their counts promise. */
  open: { violations: OpenRecordList; permits: OpenRecordList; complaints: OpenRecordList };
  /** Street View for the address point: an embeddable Maps Embed URL when a key is configured, else a Google Maps link. */
  streetView?: { url: string; embed: boolean };
}

/** Newest-first open records; `items` is capped, `total` counts them all. */
export interface OpenRecordList {
  items: TeaserEvent[];
  total: number;
}

/** Route 6 — GET /api/search?q= */
export type SearchResultType = 'building' | 'violation' | 'code';
export interface SearchResult {
  type: SearchResultType;
  bin?: string;
  violationId?: string;
  code?: string;
  label: string;
  sublabel?: string;
  signal?: string;
  path: string;
}
export interface SearchResponse {
  results: SearchResult[];
}

export interface HighRiskBuilding {
  bin: string;
  address: string;
  borough: Borough;
  signal: string;
  level: TitleAlertLevel;
  path: string;
}

/** Search page initial data (home). */
export interface HomeResponse {
  highRisk: HighRiskBuilding[];
  /** Buildings with a public page (null while unknown). */
  buildingCount: number | null;
}

export interface ViolationView {
  id: string; // `${source}-${sourceId}` URL-safe id
  source: Violation['source'];
  sourceLabel: string;
  recordNo: string;
  bin: string;
  issueDate: string;
  status: string;
  code?: string;
  description: string;
  penaltyUsd?: number;
  balanceDueUsd?: number;
  hearing?: { date?: string; result?: string; location?: string };
  class?: string;
  canonicalPath: string;
  indexable: boolean;
}

export interface CodeView {
  /** URL key (`ecb-B8F`); `code` is the raw agency code. */
  key: string;
  code: string;
  agency: string;
  /** Display label, e.g. "OATH/ECB code B8F". */
  label: string;
  title: string;
  plainEnglish: string;
  cure: string[];
  typicalPenaltyUsd?: number;
  recordCount?: number;
  recommendedTier: DossierTier;
}

export interface DossierTierOffer {
  tier: DossierTier;
  name: string;
  priceUsd: number;
  includes: string[];
  recommended: boolean;
}

/** Route 7 — GET /api/issues/{violationId} */
export interface IssueResponse {
  violation: ViolationView;
  code: CodeView | null;
  building: Pick<BuildingView, 'bin' | 'addressLine' | 'cityLine' | 'borough' | 'canonicalPath'>;
  tiers: DossierTierOffer[];
}

export interface LocalLawCycleRow {
  subCycle: string;
  appliesTo: string;
  window: string;
}

export interface LocalLawGuide {
  law: LocalLaw;
  title: string;
  shortName: string;
  summary: string;
  cycles: LocalLawCycleRow[];
  statuses: { label: string; meaning: string }[];
  checklist: string[];
  penalties: string;
}

/** Route 8 — GET /api/codes/{code} (violation code OR local-law guide via `ll11|ll126|ll152|ll97`) */
export interface CodeResponse {
  code: string;
  plainEnglish: string;
  cure: string[];
  tiers: DossierTierOffer[];
  detail: CodeView | null;
  guide: LocalLawGuide | null;
}

// ---------- Checkout & orders ----------
/** Route 9 — POST /api/checkout */
export interface CheckoutRequest {
  kind: OrderKind;
  bin?: string;
  violationId?: string;
  tier?: DossierTier;
  plan?: WatchdogPlan;
  devTier?: DevApiTier;
  watchdogBump?: boolean;
  email?: string;
}
export interface CheckoutResponse {
  url: string;
}

/** Route 10 — POST /api/stripe/webhook */
export interface WebhookResponse {
  received: true;
  duplicate?: boolean;
}

export interface ReportLinks {
  pdf: string;
  csv: string;
  json: string;
  expiresAt: string;
}

export interface OrderView {
  id: string;
  orderNo: string;
  kind: OrderKind;
  productName: string;
  bin?: string;
  violationId?: string;
  subject?: string;
  amountUsd: number;
  status: OrderStatus;
  paidAt: string;
  emailMasked: string;
}

/** Route 11 — GET /api/orders/{sessionId} */
export interface OrderResponse {
  order: OrderView;
  report: {
    status: ReportStatus | 'none';
    links?: ReportLinks;
    pageCount?: number;
    rowCount?: number;
    sizes?: Partial<Record<ReportFormat, number>>;
  };
}

/** Route 13 — POST /api/reports/resend */
export interface ResendReportRequest {
  email: string;
  orderId: string;
}
export interface SentResponse {
  sent: true;
}

/** Route 14 — POST /api/watch/preview */
export interface WatchPreviewRequest {
  email: string;
  bin: string;
}
export interface WatchPreviewResponse {
  pending: true;
}

/** Route 16 — POST /api/portal */
export interface PortalRequest {
  email: string;
}

// ---------- Developer API (/api/v1) ----------
export interface V1Meta {
  asOf: string;
  source: 'NYC Open Data';
  requestId: string;
}
export interface V1Envelope<T> {
  data: T;
  meta: V1Meta;
}
export interface V1Page<T> {
  data: T[];
  next: string | null;
}
export interface V1Building {
  building: BuildingView;
  summary: BuildingSummaryView;
}
export type V1Violation = Omit<Violation, 'raw' | 'respondentName'>;
export type V1Permit = PermitJob;
export interface V1Usage {
  tier: DevApiTier;
  used: number;
  quota: number;
  resetsAt: string;
}

// ---------- SSR-lite initial data (window.__INITIAL_DATA__) ----------
export type InitialData =
  | { page: 'home'; data: HomeResponse }
  | { page: 'building'; data: BuildingResponse }
  | { page: 'issue'; data: IssueResponse }
  | { page: 'code'; data: CodeResponse }
  | { page: 'localLaw'; data: CodeResponse }
  | { page: 'notFound'; data: { path: string } };

export type InitialDataPage = InitialData['page'];

declare global {
  interface Window {
    __INITIAL_DATA__?: InitialData;
  }
}
