import type {
  ApiKey,
  BinSubscription,
  BinSummary,
  Building,
  Certificate,
  Complaint,
  LlFiling,
  Order,
  PermitJob,
  Report,
  Violation,
  ViolationCode,
  WatchPreview,
} from '../../../../shared/types/entities.js';

export interface Page<T> {
  items: T[];
  next: string | null;
}

export interface ViolationFilter {
  source?: Violation['source'];
  status?: string;
  since?: string;
}

export interface PermitFilter {
  status?: string;
  since?: string;
}

export interface UsageCounts {
  monthly: number;
  minute: number;
}

/**
 * Data access for Cosmos DB for MongoDB vCore. Handlers depend on this interface only —
 * never on the `mongodb` SDK.
 */
export interface IDatabaseService {
  healthCheck(): Promise<boolean>;
  /** Multi-collection writes run atomically (falls back to sequential on standalone dev servers). */
  transaction<T>(fn: (trx: IDatabaseService) => Promise<T>): Promise<T>;

  // ---- public read model ----
  getBuilding(bin: string): Promise<Building | null>;
  getSummary(bin: string): Promise<BinSummary | null>;
  listHighRisk(limit: number): Promise<Array<{ building: Building; summary: BinSummary }>>;
  /** Number of buildings with a public page (i.e. with an address). */
  countPublishedBuildings(): Promise<number>;
  findBuildingsByBbl(bbl: string, limit: number): Promise<Building[]>;
  searchBuildings(normalizedQuery: string, limit: number): Promise<Building[]>;
  getViolation(docId: string): Promise<Violation | null>;
  findViolationsBySourceId(sourceId: string, limit: number): Promise<Violation[]>;
  getViolationCode(code: string): Promise<ViolationCode | null>;
  /** All agencies' codes with this raw code (case-insensitive), most-used first. */
  findViolationCodes(code: string, limit: number): Promise<ViolationCode[]>;
  listViolations(bin: string, filter: ViolationFilter, limit: number, cursor?: string): Promise<Page<Violation>>;
  listPermits(bin: string, filter: PermitFilter, limit: number, cursor?: string): Promise<Page<PermitJob>>;
  /** Open DOB, DOB NOW Safety, OATH/ECB and HPD violations (HPD vacate orders excluded), newest first. */
  listOpenViolations(bin: string, limit: number): Promise<{ items: Violation[]; total: number }>;
  /** Permits/jobs whose status is not closed, newest first; the caller still drops lapsed permits (isOpenPermit). */
  listUnclosedPermits(bin: string, limit: number): Promise<PermitJob[]>;
  /** DOB complaints received on or after `since` (YYYY-MM-DD), newest first. */
  listDobComplaintsSince(bin: string, since: string, limit: number): Promise<{ items: Complaint[]; total: number }>;
  listComplaints(bin: string, limit: number): Promise<Complaint[]>;
  listCertificates(bin: string): Promise<Certificate[]>;
  listFilings(bin: string): Promise<LlFiling[]>;

  // ---- orders & reports ----
  getOrder(id: string): Promise<Order | null>;
  upsertOrder(order: Order): Promise<void>;
  updateOrder(id: string, patch: Partial<Order>): Promise<void>;
  getReport(id: string): Promise<Report | null>;
  insertReport(report: Report): Promise<void>;
  updateReport(id: string, patch: Partial<Report>): Promise<void>;
  /** Atomically takes the render lease on a not-ready report; null if it is ready or another worker holds the lease. */
  claimReportRender(id: string, leaseMs: number): Promise<Report | null>;
  findReadyReport(kind: Report['kind'], bin: string, summaryHash: string, violationId?: string): Promise<Report | null>;

  /** Returns true when the Stripe event id is seen for the first time (idempotency marker). */
  markStripeEvent(eventId: string, type: string): Promise<boolean>;
  unmarkStripeEvent(eventId: string): Promise<void>;

  // ---- Watchdog ----
  upsertSubscription(sub: BinSubscription): Promise<void>;
  updateSubscriptionsByStripeId(stripeSubscriptionId: string, patch: Partial<BinSubscription>): Promise<number>;
  findSubscriptionByUnsubscribeToken(token: string): Promise<BinSubscription | null>;
  findPreview(email: string, bin: string): Promise<WatchPreview | null>;
  insertPreview(preview: WatchPreview): Promise<void>;
  confirmPreview(confirmToken: string): Promise<WatchPreview | null>;
  deletePreviewByUnsubscribeToken(token: string): Promise<WatchPreview | null>;

  // ---- developer API ----
  getApiKey(keyHash: string): Promise<ApiKey | null>;
  insertApiKey(key: ApiKey): Promise<void>;
  updateApiKeysByStripeId(stripeSubscriptionId: string, patch: Partial<ApiKey>): Promise<number>;
  /** Atomic `$inc` of monthly + per-minute counters. */
  incrementUsage(keyHash: string, yyyymm: string, minuteKey: string): Promise<UsageCounts>;
  getUsage(keyHash: string, yyyymm: string): Promise<number>;
}
