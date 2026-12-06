import type { ClientSession, Collection, Db, Document, Filter, MongoClient } from 'mongodb';
import { MongoServerError } from 'mongodb';
import { COLLECTIONS } from '../../../shared/db/collections.js';
import { CLOSED_PERMIT, DOB_OPEN_STATUS, ECB_CLOSED_STATUS, HPD_OPEN_STATUSES } from '../../../shared/domain/recordStatus.js';
import type {
  ApiKey,
  ApiUsage,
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
} from '../../../shared/types/entities.js';
import type {
  IDatabaseService,
  Page,
  PermitFilter,
  UsageCounts,
  ViolationFilter,
} from './interfaces/IDatabaseService.js';
import type { MongoClientProvider } from './providers/azureClients.js';

interface StripeEventDoc {
  _id: string;
  type: string;
  receivedAt: Date;
}

interface UsageDoc extends ApiUsage {
  expiresAt?: Date;
}

const encodeCursor = (offset: number) => Buffer.from(String(offset)).toString('base64url');
/**
 * A building is public once it has an address (PLUTO, or the first PAD address via recompute). Footprints creates
 * BIN shells before that; serving them would crash address rendering and put half-empty pages in front of Google.
 */
const PUBLISHED = { address: { $exists: true } } as const;
const decodeCursor = (cursor?: string) => {
  if (!cursor) return 0;
  const n = Number(Buffer.from(cursor, 'base64url').toString('utf8'));
  return Number.isInteger(n) && n >= 0 ? n : 0;
};

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Concrete IDatabaseService for Cosmos DB for MongoDB vCore (and local mongo:7). */
export class MongoDatabaseService implements IDatabaseService {
  constructor(
    private readonly provider: MongoClientProvider,
    private readonly dbName: string,
    private readonly session?: ClientSession,
  ) {}

  private get client(): MongoClient {
    return this.provider.getClient();
  }
  private get db(): Db {
    return this.client.db(this.dbName);
  }
  private col<T extends Document>(name: string): Collection<T> {
    return this.db.collection<T>(name);
  }
  private get opts() {
    return this.session ? { session: this.session } : {};
  }
  /** Record reads: hide ingest bookkeeping (`_h` = per-dataset change hashes) from API responses and reports. */
  private get rec() {
    return { ...this.opts, projection: { _h: 0 } };
  }

  async healthCheck(): Promise<boolean> {
    try {
      await this.db.command({ ping: 1 });
      return true;
    } catch {
      return false;
    }
  }

  async transaction<T>(fn: (trx: IDatabaseService) => Promise<T>): Promise<T> {
    if (this.session) return fn(this);
    const session = this.client.startSession();
    try {
      let result: T | undefined;
      await session.withTransaction(async () => {
        result = await fn(new MongoDatabaseService(this.provider, this.dbName, session));
      });
      return result as T;
    } catch (err) {
      // Standalone mongod (no replica set) cannot run transactions — degrade to sequential writes in dev.
      if (err instanceof MongoServerError && (err.code === 20 || /replica set/i.test(err.message))) {
        return fn(this);
      }
      throw err;
    } finally {
      await session.endSession();
    }
  }

  // ---------------- public read model ----------------
  getBuilding(bin: string): Promise<Building | null> {
    return this.col<Building>(COLLECTIONS.buildings).findOne({ _id: bin, ...PUBLISHED }, this.rec);
  }

  getSummary(bin: string): Promise<BinSummary | null> {
    return this.col<BinSummary>(COLLECTIONS.binSummaries).findOne({ _id: bin }, this.opts);
  }

  async listHighRisk(limit: number): Promise<Array<{ building: Building; summary: BinSummary }>> {
    const summaries = await this.col<BinSummary>(COLLECTIONS.binSummaries)
      .find({ 'titleAlert.level': { $in: ['severe', 'elevated'] } }, this.opts)
      .sort({ 'titleAlert.level': -1, computedAt: -1 })
      .limit(limit)
      .toArray();
    if (summaries.length === 0) return [];
    const buildings = await this.col<Building>(COLLECTIONS.buildings)
      .find({ _id: { $in: summaries.map((s) => s.bin) }, ...PUBLISHED }, this.rec)
      .toArray();
    const byBin = new Map(buildings.map((b) => [b.bin, b]));
    return summaries.flatMap((summary) => {
      const building = byBin.get(summary.bin);
      return building ? [{ building, summary }] : [];
    });
  }

  countPublishedBuildings(): Promise<number> {
    // `address.norm` is indexed and present exactly when `address` is (PUBLISHED).
    return this.col<Building>(COLLECTIONS.buildings).countDocuments({ 'address.norm': { $exists: true } }, this.opts);
  }

  findBuildingsByBbl(bbl: string, limit: number): Promise<Building[]> {
    return this.col<Building>(COLLECTIONS.buildings).find({ bbl, ...PUBLISHED }, this.rec).limit(limit).toArray();
  }

  async searchBuildings(normalizedQuery: string, limit: number): Promise<Building[]> {
    const prefix = new RegExp(`^${escapeRegex(normalizedQuery)}`);
    const byPrefix = await this.col<Building>(COLLECTIONS.buildings)
      .find({ $or: [{ 'address.norm': prefix }, { 'akas.norm': prefix }], ...PUBLISHED }, this.rec)
      .limit(limit)
      .toArray();
    if (byPrefix.length >= limit) return byPrefix;
    const text = await this.col<Building>(COLLECTIONS.buildings)
      .find({ $text: { $search: normalizedQuery }, ...PUBLISHED }, this.rec)
      .limit(limit - byPrefix.length)
      .toArray()
      .catch(() => [] as Building[]); // text index may not exist yet in a fresh dev DB
    const seen = new Set(byPrefix.map((b) => b._id));
    return [...byPrefix, ...text.filter((b) => !seen.has(b._id))];
  }

  getViolation(docId: string): Promise<Violation | null> {
    return this.col<Violation>(COLLECTIONS.violations).findOne({ _id: docId }, this.rec);
  }

  findViolationsBySourceId(sourceId: string, limit: number): Promise<Violation[]> {
    return this.col<Violation>(COLLECTIONS.violations).find({ sourceId }, this.rec).limit(limit).toArray();
  }

  getViolationCode(code: string): Promise<ViolationCode | null> {
    return this.col<ViolationCode>(COLLECTIONS.violationCodes).findOne({ _id: code }, this.opts);
  }

  findViolationCodes(code: string, limit: number): Promise<ViolationCode[]> {
    return this.col<ViolationCode>(COLLECTIONS.violationCodes)
      .find({ code: new RegExp(`^${escapeRegex(code)}$`, 'i') }, this.opts)
      .sort({ recordCount: -1 })
      .limit(limit)
      .toArray();
  }

  async listOpenViolations(bin: string, limit: number): Promise<{ items: Violation[]; total: number }> {
    const q: Filter<Violation> = {
      bin,
      $or: [
        { source: { $in: ['dob', 'dobsafety'] }, status: DOB_OPEN_STATUS },
        { source: { $in: ['ecb', 'oath'] }, status: { $not: ECB_CLOSED_STATUS } },
        { source: 'hpd', status: { $in: HPD_OPEN_STATUSES }, class: { $ne: 'VACATE' } },
      ],
    };
    return this.listWithTotal(COLLECTIONS.violations, q, { issueDate: -1, _id: 1 }, limit, { raw: 0, respondentName: 0 });
  }

  listUnclosedPermits(bin: string, limit: number): Promise<PermitJob[]> {
    return this.col<PermitJob>(COLLECTIONS.permitsJobs)
      .find({ bin, status: { $not: CLOSED_PERMIT } }, this.rec)
      .sort({ filedAt: -1, _id: 1 })
      .limit(limit)
      .toArray();
  }

  listDobComplaintsSince(bin: string, since: string, limit: number): Promise<{ items: Complaint[]; total: number }> {
    return this.listWithTotal(COLLECTIONS.complaints, { bin, source: 'dob', receivedAt: { $gte: since } }, { receivedAt: -1, _id: 1 }, limit);
  }

  /** First `limit` rows plus the exact total (the count query only runs when the page is full). */
  private async listWithTotal<T extends Document>(
    name: string,
    q: Filter<T>,
    sort: Record<string, 1 | -1>,
    limit: number,
    projection: Record<string, 0> = {},
  ) {
    const items = (await this.col<T>(name)
      .find(q, { ...this.opts, projection: { ...projection, _h: 0 } })
      .sort(sort)
      .limit(limit)
      .toArray()) as T[];
    const total = items.length < limit ? items.length : await this.col<T>(name).countDocuments(q, this.opts);
    return { items, total };
  }

  async listViolations(bin: string, filter: ViolationFilter, limit: number, cursor?: string): Promise<Page<Violation>> {
    const q: Filter<Violation> = { bin };
    if (filter.source) q.source = filter.source;
    if (filter.status) q.status = filter.status;
    if (filter.since) q.issueDate = { $gte: filter.since };
    return this.page(COLLECTIONS.violations, q, { issueDate: -1, _id: 1 }, limit, cursor, { raw: 0, respondentName: 0 });
  }

  async listPermits(bin: string, filter: PermitFilter, limit: number, cursor?: string): Promise<Page<PermitJob>> {
    const q: Filter<PermitJob> = { bin };
    if (filter.status) q.status = filter.status;
    if (filter.since) q.filedAt = { $gte: filter.since };
    return this.page(COLLECTIONS.permitsJobs, q, { filedAt: -1, _id: 1 }, limit, cursor);
  }

  private async page<T extends Document>(
    name: string,
    q: Filter<T>,
    sort: Record<string, 1 | -1>,
    limit: number,
    cursor?: string,
    projection?: Record<string, 0>,
  ): Promise<Page<T>> {
    const offset = decodeCursor(cursor);
    const rows = await this.col<T>(name)
      .find(q, { ...this.opts, projection: { ...projection, _h: 0 } })
      .sort(sort)
      .skip(offset)
      .limit(limit + 1)
      .toArray();
    const hasMore = rows.length > limit;
    return { items: rows.slice(0, limit) as T[], next: hasMore ? encodeCursor(offset + limit) : null };
  }

  listComplaints(bin: string, limit: number): Promise<Complaint[]> {
    return this.col<Complaint>(COLLECTIONS.complaints)
      .find({ bin }, this.rec)
      .sort({ receivedAt: -1 })
      .limit(limit)
      .toArray();
  }

  listCertificates(bin: string): Promise<Certificate[]> {
    return this.col<Certificate>(COLLECTIONS.certificates).find({ bin }, this.rec).sort({ issuedAt: -1 }).toArray();
  }

  listFilings(bin: string): Promise<LlFiling[]> {
    return this.col<LlFiling>(COLLECTIONS.llFilings).find({ bin }, this.rec).sort({ filedAt: -1 }).toArray();
  }

  // ---------------- orders & reports ----------------
  getOrder(id: string): Promise<Order | null> {
    return this.col<Order>(COLLECTIONS.orders).findOne({ _id: id }, this.opts);
  }

  async upsertOrder(order: Order): Promise<void> {
    const { _id, ...rest } = order;
    await this.col<Order>(COLLECTIONS.orders).updateOne({ _id }, { $set: rest }, { ...this.opts, upsert: true });
  }

  async updateOrder(id: string, patch: Partial<Order>): Promise<void> {
    const { _id: _ignored, ...rest } = patch;
    await this.col<Order>(COLLECTIONS.orders).updateOne({ _id: id }, { $set: rest }, this.opts);
  }

  getReport(id: string): Promise<Report | null> {
    return this.col<Report>(COLLECTIONS.reports).findOne({ _id: id }, this.opts);
  }

  async insertReport(report: Report): Promise<void> {
    await this.col<Report>(COLLECTIONS.reports).insertOne(report, this.opts);
  }

  async updateReport(id: string, patch: Partial<Report>): Promise<void> {
    const { _id: _ignored, ...rest } = patch;
    await this.col<Report>(COLLECTIONS.reports).updateOne({ _id: id }, { $set: rest }, this.opts);
  }

  claimReportRender(id: string, leaseMs: number): Promise<Report | null> {
    const now = new Date();
    return this.col<Report>(COLLECTIONS.reports).findOneAndUpdate(
      {
        _id: id,
        status: { $ne: 'ready' },
        $or: [{ renderLeaseUntil: { $exists: false } }, { renderLeaseUntil: { $lt: now.toISOString() } }],
      },
      { $set: { status: 'rendering', renderLeaseUntil: new Date(now.getTime() + leaseMs).toISOString() } },
      { ...this.opts, returnDocument: 'after' },
    );
  }

  findReadyReport(kind: Report['kind'], bin: string, summaryHash: string, violationId?: string): Promise<Report | null> {
    const q: Filter<Report> = { kind, bin, summaryHash, status: 'ready' };
    if (violationId) q.violationId = violationId;
    return this.col<Report>(COLLECTIONS.reports).findOne(q, { ...this.opts, sort: { generatedAt: -1 } });
  }

  async markStripeEvent(eventId: string, type: string): Promise<boolean> {
    try {
      await this.col<StripeEventDoc>(COLLECTIONS.stripeEvents).insertOne(
        { _id: eventId, type, receivedAt: new Date() },
        this.opts,
      );
      return true;
    } catch (err) {
      if (err instanceof MongoServerError && err.code === 11000) return false;
      throw err;
    }
  }

  async unmarkStripeEvent(eventId: string): Promise<void> {
    await this.col<StripeEventDoc>(COLLECTIONS.stripeEvents).deleteOne({ _id: eventId }, this.opts);
  }

  // ---------------- Watchdog ----------------
  async upsertSubscription(sub: BinSubscription): Promise<void> {
    const { _id, ...rest } = sub;
    await this.col<BinSubscription>(COLLECTIONS.binSubscriptions).updateOne(
      { _id },
      { $set: rest },
      { ...this.opts, upsert: true },
    );
  }

  async updateSubscriptionsByStripeId(stripeSubscriptionId: string, patch: Partial<BinSubscription>): Promise<number> {
    const { _id: _ignored, ...rest } = patch;
    const r = await this.col<BinSubscription>(COLLECTIONS.binSubscriptions).updateMany(
      { stripeSubscriptionId },
      { $set: rest },
      this.opts,
    );
    return r.modifiedCount;
  }

  findSubscriptionByUnsubscribeToken(token: string): Promise<BinSubscription | null> {
    return this.col<BinSubscription>(COLLECTIONS.binSubscriptions).findOne({ unsubscribeToken: token }, this.opts);
  }

  findPreview(email: string, bin: string): Promise<WatchPreview | null> {
    return this.col<WatchPreview>(COLLECTIONS.watchPreviews).findOne({ email, bin }, this.opts);
  }

  async insertPreview(preview: WatchPreview): Promise<void> {
    await this.col<WatchPreview>(COLLECTIONS.watchPreviews).insertOne(preview, this.opts);
  }

  confirmPreview(confirmToken: string): Promise<WatchPreview | null> {
    return this.col<WatchPreview>(COLLECTIONS.watchPreviews).findOneAndUpdate(
      { confirmToken },
      { $set: { confirmed: true } },
      { ...this.opts, returnDocument: 'after' },
    );
  }

  deletePreviewByUnsubscribeToken(token: string): Promise<WatchPreview | null> {
    return this.col<WatchPreview>(COLLECTIONS.watchPreviews).findOneAndDelete({ unsubscribeToken: token }, this.opts);
  }

  // ---------------- developer API ----------------
  getApiKey(keyHash: string): Promise<ApiKey | null> {
    return this.col<ApiKey>(COLLECTIONS.apiKeys).findOne({ _id: keyHash }, this.opts);
  }

  async insertApiKey(key: ApiKey): Promise<void> {
    await this.col<ApiKey>(COLLECTIONS.apiKeys).insertOne(key, this.opts);
  }

  async updateApiKeysByStripeId(stripeSubscriptionId: string, patch: Partial<ApiKey>): Promise<number> {
    const { _id: _ignored, ...rest } = patch;
    const r = await this.col<ApiKey>(COLLECTIONS.apiKeys).updateMany({ stripeSubscriptionId }, { $set: rest }, this.opts);
    return r.modifiedCount;
  }

  async incrementUsage(keyHash: string, yyyymm: string, minuteKey: string): Promise<UsageCounts> {
    const usage = this.col<UsageDoc>(COLLECTIONS.apiUsage);
    const now = new Date();
    const [monthly, minute] = await Promise.all([
      usage.findOneAndUpdate(
        { _id: `${keyHash}:${yyyymm}` },
        { $inc: { count: 1 }, $set: { lastAt: now } },
        { ...this.opts, upsert: true, returnDocument: 'after' },
      ),
      usage.findOneAndUpdate(
        { _id: `${keyHash}:m:${minuteKey}` },
        { $inc: { count: 1 }, $set: { lastAt: now, expiresAt: new Date(now.getTime() + 120_000) } },
        { ...this.opts, upsert: true, returnDocument: 'after' },
      ),
    ]);
    return { monthly: monthly?.count ?? 1, minute: minute?.count ?? 1 };
  }

  async getUsage(keyHash: string, yyyymm: string): Promise<number> {
    const doc = await this.col<UsageDoc>(COLLECTIONS.apiUsage).findOne({ _id: `${keyHash}:${yyyymm}` }, this.opts);
    return doc?.count ?? 0;
  }
}
