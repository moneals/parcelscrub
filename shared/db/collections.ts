/**
 * Cosmos DB for MongoDB vCore data model — database `parcelscrub`.
 * Collection names + index specs (source of truth for `ingest ensure-indexes` and for migrations
 * created by the integrate step). NO seed data lives here.
 */

export const DATABASE_NAME = 'parcelscrub';

export const COLLECTIONS = {
  buildings: 'buildings',
  binSummaries: 'bin_summaries',
  violations: 'violations',
  permitsJobs: 'permits_jobs',
  complaints: 'complaints',
  llFilings: 'll_filings',
  certificates: 'certificates',
  violationCodes: 'violation_codes',
  ingestState: 'ingest_state',
  dirtyBins: 'dirty_bins',
  orders: 'orders',
  reports: 'reports',
  binSubscriptions: 'bin_subscriptions',
  watchPreviews: 'watch_previews',
  apiKeys: 'api_keys',
  apiUsage: 'api_usage',
  sitemapShards: 'sitemap_shards',
  /** Stripe webhook idempotency markers (`_id` = Stripe event.id). TTL 30 d. */
  stripeEvents: 'stripe_events',
  /** LL97 covered-buildings list rows (`_id` = bbl). Refreshed nightly. */
  ll97Covered: 'll97_covered',
  /** Applied schema migrations (`_id` = migration id). Bookkeeping only — never seed data. */
  schemaMigrations: 'schema_migrations',
} as const;

export type CollectionName = (typeof COLLECTIONS)[keyof typeof COLLECTIONS];

export type IndexDirection = 1 | -1 | 'text';

export interface IndexSpec {
  collection: CollectionName;
  key: Record<string, IndexDirection>;
  name: string;
  unique?: boolean;
  expireAfterSeconds?: number;
}

const C = COLLECTIONS;

export const INDEXES: IndexSpec[] = [
  // buildings
  { collection: C.buildings, key: { bbl: 1 }, name: 'bbl_1' },
  { collection: C.buildings, key: { 'akas.norm': 1 }, name: 'akas_norm_1' },
  { collection: C.buildings, key: { 'address.norm': 1 }, name: 'address_norm_1' },
  { collection: C.buildings, key: { 'address.norm': 'text', 'akas.norm': 'text' }, name: 'address_text' },
  { collection: C.buildings, key: { 'pluto.cd': 1 }, name: 'pluto_cd_1' },
  // bin_summaries
  { collection: C.binSummaries, key: { 'titleAlert.level': 1, computedAt: -1 }, name: 'titleAlert_level_1_computedAt_-1' },
  { collection: C.binSummaries, key: { computedAt: 1 }, name: 'computedAt_1' },
  // violations
  { collection: C.violations, key: { bin: 1, issueDate: -1 }, name: 'bin_1_issueDate_-1' },
  { collection: C.violations, key: { status: 1, source: 1 }, name: 'status_1_source_1' },
  { collection: C.violations, key: { code: 1 }, name: 'code_1' },
  { collection: C.violations, key: { sourceId: 1 }, name: 'sourceId_1' },
  // permits_jobs
  { collection: C.permitsJobs, key: { bin: 1, filedAt: -1 }, name: 'bin_1_filedAt_-1' },
  { collection: C.permitsJobs, key: { status: 1 }, name: 'status_1' },
  // complaints
  { collection: C.complaints, key: { bin: 1, receivedAt: -1 }, name: 'bin_1_receivedAt_-1' },
  { collection: C.complaints, key: { bbl: 1, receivedAt: -1 }, name: 'bbl_1_receivedAt_-1' },
  // ll_filings
  { collection: C.llFilings, key: { bin: 1, law: 1 }, name: 'bin_1_law_1' },
  { collection: C.llFilings, key: { dueDate: 1 }, name: 'dueDate_1' },
  // certificates
  { collection: C.certificates, key: { bin: 1, issuedAt: -1 }, name: 'bin_1_issuedAt_-1' },
  // dirty_bins (TTL 7 d)
  { collection: C.dirtyBins, key: { markedAt: 1 }, name: 'markedAt_ttl', expireAfterSeconds: 7 * 86_400 },
  // orders
  { collection: C.orders, key: { email: 1 }, name: 'email_1' },
  { collection: C.orders, key: { createdAt: -1 }, name: 'createdAt_-1' },
  // reports
  { collection: C.reports, key: { bin: 1, summaryHash: 1 }, name: 'bin_1_summaryHash_1' },
  // bin_subscriptions
  { collection: C.binSubscriptions, key: { bins: 1 }, name: 'bins_1' },
  { collection: C.binSubscriptions, key: { stripeSubscriptionId: 1 }, name: 'stripeSubscriptionId_1' },
  { collection: C.binSubscriptions, key: { status: 1 }, name: 'status_1' },
  { collection: C.binSubscriptions, key: { unsubscribeToken: 1 }, name: 'unsubscribeToken_1' },
  // watch_previews
  { collection: C.watchPreviews, key: { email: 1, bin: 1 }, name: 'email_1_bin_1', unique: true },
  { collection: C.watchPreviews, key: { confirmToken: 1 }, name: 'confirmToken_1' },
  { collection: C.watchPreviews, key: { unsubscribeToken: 1 }, name: 'unsubscribeToken_1' },
  { collection: C.watchPreviews, key: { bin: 1, confirmed: 1 }, name: 'bin_1_confirmed_1' },
  // api_keys
  { collection: C.apiKeys, key: { stripeSubscriptionId: 1 }, name: 'stripeSubscriptionId_1' },
  // api_usage — per-minute window docs expire
  { collection: C.apiUsage, key: { expiresAt: 1 }, name: 'expiresAt_ttl', expireAfterSeconds: 0 },
  // stripe_events — idempotency markers expire after 30 d
  { collection: C.stripeEvents, key: { receivedAt: 1 }, name: 'receivedAt_ttl', expireAfterSeconds: 30 * 86_400 },
];
