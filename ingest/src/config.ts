/**
 * Ingest configuration — read once. `INGEST_ENVIRONMENT === 'Development'` selects local emulators
 * (mongo:7 replica set + Azurite); anything else selects Entra ID / managed identity providers.
 */
export interface IngestConfig {
  environment: string;
  isDevelopment: boolean;
  logLevel: string;
  publicBaseUrl: string;
  cosmosConnectionString?: string;
  cosmosHost?: string;
  cosmosDatabase: string;
  storageConnectionString?: string;
  storageAccountUrl?: string;
  socrataAppToken?: string;
  socrataDomain: string;
  acsConnectionString?: string;
  acsEndpoint?: string;
  acsEmailSender: string;
  cloudflareApiToken?: string;
  cloudflareZoneId?: string;
  batchSize: number;
  /** Pause after each bulk write (ms); set on backfill runs to throttle load on the shared cluster. */
  writePauseMs: number;
  recomputeBatchSize: number;
  /** Recompute pause = ratio × each batch's duration (0 disables); limits CPU spikes on the shared cluster. */
  recomputePauseRatio: number;
  /** Max stored records (bin_summaries.recordCount) per recompute batch; 0 disables. */
  recomputeMaxRecords: number;
}

const opt = (name: string): string | undefined => {
  const v = process.env[name];
  return v && v.trim() !== '' ? v.trim() : undefined;
};

export function requireSetting(name: string, value: string | undefined): string {
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

export function loadConfig(): IngestConfig {
  const environment = opt('INGEST_ENVIRONMENT') ?? 'Production';
  return {
    environment,
    isDevelopment: environment === 'Development',
    logLevel: opt('LOG_LEVEL') ?? 'info',
    publicBaseUrl: (opt('PUBLIC_BASE_URL') ?? 'https://www.parcelscrub.com').replace(/\/+$/, ''),
    cosmosConnectionString: opt('COSMOSDB_CONNECTION_STRING'),
    cosmosHost: opt('COSMOSDB_HOST'),
    cosmosDatabase: opt('COSMOSDB_DATABASE') ?? 'parcelscrub',
    storageConnectionString: opt('STORAGE_CONNECTION_STRING'),
    storageAccountUrl: opt('STORAGE_ACCOUNT_URL'),
    socrataAppToken: opt('SOCRATA_APP_TOKEN'),
    socrataDomain: opt('SOCRATA_DOMAIN') ?? 'data.cityofnewyork.us',
    acsConnectionString: opt('ACS_CONNECTION_STRING'),
    acsEndpoint: opt('ACS_ENDPOINT'),
    acsEmailSender: opt('ACS_EMAIL_SENDER') ?? 'alerts@parcelscrub.com',
    cloudflareApiToken: opt('CLOUDFLARE_API_TOKEN'),
    cloudflareZoneId: opt('CLOUDFLARE_ZONE_ID'),
    batchSize: Number(opt('INGEST_BATCH_SIZE') ?? 1000),
    writePauseMs: Number(opt('INGEST_WRITE_PAUSE_MS') ?? 0),
    recomputeBatchSize: Number(opt('RECOMPUTE_BATCH_SIZE') ?? 100),
    recomputePauseRatio: Number(opt('RECOMPUTE_PAUSE_RATIO') ?? 2),
    recomputeMaxRecords: Number(opt('RECOMPUTE_MAX_RECORDS') ?? 5000),
  };
}
