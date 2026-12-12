/**
 * Persisted entities — Cosmos DB for MongoDB vCore, database `parcelscrub`.
 * `_id` conventions are documented per collection (see db/collections.md).
 */

export type Borough = 'Manhattan' | 'Bronx' | 'Brooklyn' | 'Queens' | 'Staten Island';
export type BoroCode = '1' | '2' | '3' | '4' | '5';

export interface Address {
  houseNo: string;
  street: string;
  zip: string;
  /** Normalized `"1418 BEDFORD AVE"` form used for search / text index. */
  norm?: string;
}

export interface Aka {
  label: string;
  norm: string;
}

export interface Building {
  _id: string; // = bin
  bin: string;
  bbl: string;
  boro: BoroCode;
  borough: Borough;
  block: string;
  lot: string;
  address: Address;
  akas: Aka[];
  geo?: { lat: number; lng: number };
  pluto?: {
    yearBuilt?: number;
    floors?: number;
    unitsRes?: number;
    bldgClass?: string;
    bldgClassLabel?: string;
    zoning?: string;
    cd?: string;
  };
  landmark?: { individual: boolean; historicDistrict?: string; lpcNo?: string };
  co?: { exists: boolean; latestNo?: string; issued?: string };
  slug: string;
  updatedAt: string;
}

export type LocalLaw = 'll11' | 'll126' | 'll152' | 'll97';
export type LocalLawState = 'ok' | 'due-soon' | 'overdue' | 'unsafe' | 'not-applicable' | 'unknown';

export interface LocalLawStatus {
  law: LocalLaw;
  state: LocalLawState;
  label: string;
  cycle?: string;
  status?: string;
  filedAt?: string;
  dueDate?: string;
  estPenaltyUsd?: number;
}

export type TitleAlertLevel = 'none' | 'watch' | 'elevated' | 'severe';

export type RecordSource =
  | 'dob'
  | 'ecb'
  | 'oath'
  | 'hpd'
  | 'dobsafety'
  | 'dobnow'
  | 'bis'
  | '311'
  | 'co'
  | 'lpc';

export interface TeaserEvent {
  date: string;
  source: string;
  /** Masked record number, e.g. `3591•••••X`. */
  record: string;
  description: string;
  status: string;
  amountUsd: number | null;
}

export interface BinSummary {
  _id: string; // = bin
  bin: string;
  dob: { open: number };
  /**
   * Definition of `dob.open`: absent/1 = BIS violations only; 2 = BIS + DOB NOW Safety (BIS mirrors removed).
   * Watchdog suppresses the count delta when the basis changed, so redefining the count never reads as new violations.
   */
  dobBasis?: number;
  ecb: { unresolved: number; unpaidUsd: number };
  permits: { open: number };
  swo: { active: boolean; since?: string; scope?: 'full' | 'partial'; reason?: string };
  vacate: { active: boolean; source?: string; since?: string };
  hpd: { openA: number; openB: number; openC: number };
  complaints90d: number;
  sr311_12mo: number;
  localLaw: Record<LocalLaw, LocalLawStatus>;
  titleAlert: { level: TitleAlertLevel; reasons: string[] };
  teaser: TeaserEvent[];
  recordCount?: number;
  summaryHash: string;
  computedAt: string;
}

export type ViolationSource = 'dob' | 'ecb' | 'oath' | 'hpd' | 'dobsafety';

export interface Violation {
  _id: string; // `${source}:${sourceId}`
  source: ViolationSource;
  sourceId: string;
  bin: string;
  bbl?: string;
  issueDate: string;
  status: string;
  code?: string;
  description: string;
  penaltyUsd?: number;
  balanceDueUsd?: number;
  hearing?: { date?: string; result?: string; location?: string };
  class?: string;
  respondentName?: string;
  raw?: Record<string, unknown>;
  updatedAt?: string;
}

export interface PermitJob {
  _id: string; // `${source}:${jobOrPermitNo}`
  source: 'dobnow-job' | 'dobnow-permit' | 'bis-job' | 'bis-permit';
  bin: string;
  jobType?: string;
  workType?: string;
  status: string;
  filedAt?: string;
  issuedAt?: string;
  expiresAt?: string;
  applicantMasked?: string;
  description?: string;
}

export interface Complaint {
  _id: string; // `${source}:${id}`
  source: 'dob' | '311' | 'hpd';
  bin?: string;
  bbl?: string;
  category: string;
  receivedAt: string;
  status: string;
  disposition?: string;
  binResolution: 'exact' | 'lot';
}

export interface LlFiling {
  _id: string; // `${law}:${filingId}`
  bin: string;
  law: LocalLaw | 'll84';
  cycle?: string;
  status?: string;
  filedAt?: string;
  dueDate?: string;
  metrics?: Record<string, number | string>;
}

export interface Certificate {
  _id: string; // `${source}:${coNo}`
  bin: string;
  type: 'final' | 'temporary';
  issuedAt: string;
  occupancy?: string;
}

export type DossierTier = 19 | 29 | 39;

export interface ViolationCode {
  _id: string; // = codeKey(source, code), e.g. `ecb-B8F`, `hpd-568`, `dob-LL11_98`
  source: ViolationSource;
  code: string;
  agency: string;
  title: string;
  plainEnglish: string;
  typicalCure: string[];
  typicalPenaltyUsd?: number;
  dossierTier: DossierTier;
  /** Violations on file with this code (for display and sitemap prioritisation). */
  recordCount?: number;
  updatedAt?: string;
}

export type DatasetStrategy = 'system-watermark' | 'business-date' | 'hash-diff' | 'full-refresh' | 'rule';

export interface IngestState {
  _id: string; // = datasetId
  datasetId: string;
  watermark?: string;
  /** Socrata `:id` of the last delta row written at `watermark`; pairs with it as a keyset cursor. */
  watermarkId?: string;
  strategy: DatasetStrategy;
  lastRunAt?: string;
  rowsUpserted?: number;
  backfill?: {
    status: 'pending' | 'running' | 'done' | 'failed';
    blobPath?: string;
    finishedAt?: string;
    /** Resume point: Socrata `:id` of the last row written (keyset order). Cleared when the backfill completes. */
    cursor?: string;
    rowsDone?: number;
    /** Socrata timestamp the interrupted run started at — kept on resume so the delta watermark has no gap. */
    startedAt?: string;
    /** `select|where` of the run the cursor belongs to; a different query starts over. */
    signature?: string;
    checkpointAt?: string;
  };
  schemaHash?: string;
}

export interface DirtyBin {
  _id: string; // = bin
  reasons: string[];
  markedAt: Date;
}

export type OrderKind = 'building' | 'violation' | 'watchdog' | 'devapi';
export type OrderStatus = 'pending' | 'paid' | 'fulfilled' | 'failed' | 'refunded';

export interface Order {
  _id: string; // Stripe checkoutSessionId
  orderNo: string;
  kind: OrderKind;
  bin?: string;
  violationId?: string;
  tier?: DossierTier;
  plan?: WatchdogPlan;
  devTier?: DevApiTier;
  email: string;
  amountUsd: number;
  status: OrderStatus;
  reportId?: string;
  createdAt: string;
}

export type ReportFormat = 'pdf' | 'csv' | 'json';
export type ReportStatus = 'rendering' | 'ready' | 'failed';

export interface Report {
  _id: string; // ULID
  orderId: string;
  bin: string;
  violationId?: string;
  kind: 'building' | 'violation';
  status: ReportStatus;
  blob: Partial<Record<ReportFormat, string>>;
  sizes?: Partial<Record<ReportFormat, number>>;
  pageCount?: number;
  rowCount?: number;
  summaryHash: string;
  generatedAt?: string;
  expiresAt: string;
  /** ISO time until which one worker holds the exclusive right to render this report. */
  renderLeaseUntil?: string;
}

export type WatchdogPlan = 'single' | 'pro' | 'portfolio';
export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'canceled' | 'incomplete';

export interface BinSubscription {
  _id: string; // ULID
  stripeCustomerId: string;
  stripeSubscriptionId: string;
  email: string;
  plan: WatchdogPlan;
  bins: string[];
  status: SubscriptionStatus;
  trialEndsAt?: string;
  lastAlertedHash: Record<string, string>;
  unsubscribeToken: string;
  emailOptOut?: boolean;
  createdAt: string;
}

export interface WatchPreview {
  _id: string; // ULID
  email: string;
  bin: string;
  confirmed: boolean;
  confirmToken: string;
  unsubscribeToken: string;
  lastAlertedHash?: string;
  createdAt: string;
}

export type DevApiTier = 'starter' | 'growth' | 'scale';
export type ApiKeyChannel = 'direct' | 'rapidapi' | 'apify';

export interface ApiKey {
  _id: string; // sha256(key)
  prefix: string; // e.g. ps_live_…9f2c (display only)
  tier: DevApiTier;
  channel: ApiKeyChannel;
  email: string;
  stripeSubscriptionId?: string;
  quotaMonthly: number;
  ratePerMin: number;
  status: 'active' | 'revoked' | 'past_due';
  createdAt: string;
}

export interface ApiUsage {
  _id: string; // `${keyHash}:${yyyymm}`
  count: number;
  lastAt: Date;
  /** Per-minute window counters: `${yyyymmddhhmm}` → count (pruned). */
  minute?: Record<string, number>;
}

export type SitemapType = 'building' | 'issue' | 'code';

export interface SitemapShard {
  _id: string; // `${type}-${n}`
  type: SitemapType;
  n: number;
  urlCount: number;
  lastmod: string;
  blobPath: string;
}
