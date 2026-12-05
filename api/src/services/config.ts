/**
 * Flat configuration. Read the environment ONCE here (composition root); the rest of the codebase
 * receives interfaces from the registry and never inspects process.env.
 *
 * Environment selection: ONLY `AZURE_FUNCTIONS_ENVIRONMENT === 'Development'` selects emulator-backed
 * providers. Missing / other values → production (managed identity / Entra ID) providers.
 */

export interface AppConfig {
  environment: string;
  isDevelopment: boolean;
  logLevel: string;
  publicBaseUrl: string;
  /** Where the renderer fetches the built index.html: the SWA origin, bypassing the CDN in front of the public host. */
  templateBaseUrl: string;
  indexHtmlPath: string | undefined;
  /** Development only: Vite dev-server index.html (HMR) used by the SSR renderer when reachable. */
  indexHtmlUrl: string | undefined;

  // Cosmos DB for MongoDB vCore
  cosmosConnectionString: string | undefined; // Development only (local mongo:7)
  cosmosHost: string | undefined; // Production: <cluster>.global.mongocluster.cosmos.azure.com (Entra ID / OIDC)
  cosmosDatabase: string;

  // Blob Storage
  storageConnectionString: string | undefined; // Development only (Azurite)
  storageAccountUrl: string | undefined; // Production: https://<account>.blob.core.windows.net (managed identity)

  // Stripe (external, Essential) — secrets come from SWA app settings / Key Vault references, never the repo
  stripeSecretKey: string | undefined;
  stripeWebhookSecret: string | undefined;

  // Report link signing (Essential)
  reportSigningKey: string | undefined;

  // Enhancements (optional)
  acsConnectionString: string | undefined; // Development only
  acsEndpoint: string | undefined; // Production: https://<acs>.communication.azure.com (managed identity)
  acsEmailSender: string;
  rapidApiProxySecret: string | undefined;
  /** Maps Embed API key (public by design, HTTP-referrer restricted). Unset → Street View opens Google Maps instead. */
  googleMapsEmbedKey: string | undefined;
  appInsightsConnectionString: string | undefined;
}

export function requireSetting(name: string, value: string | undefined): string {
  if (!value || value.trim() === '') {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

const opt = (name: string): string | undefined => {
  const v = process.env[name];
  return v && v.trim() !== '' ? v.trim() : undefined;
};

export function loadConfig(): AppConfig {
  const environment = opt('AZURE_FUNCTIONS_ENVIRONMENT') ?? 'Production';
  const publicBaseUrl = (opt('PUBLIC_BASE_URL') ?? 'https://www.parcelscrub.com').replace(/\/+$/, '');
  return {
    environment,
    isDevelopment: environment === 'Development',
    logLevel: opt('LOG_LEVEL') ?? 'info',
    publicBaseUrl,
    templateBaseUrl: (opt('SWA_ORIGIN_URL') ?? publicBaseUrl).replace(/\/+$/, ''),
    indexHtmlPath: opt('SWA_INDEX_HTML_PATH'),
    indexHtmlUrl: environment === 'Development' ? opt('SWA_INDEX_HTML_URL') : undefined,
    cosmosConnectionString: opt('COSMOSDB_CONNECTION_STRING'),
    cosmosHost: opt('COSMOSDB_HOST'),
    cosmosDatabase: opt('COSMOSDB_DATABASE') ?? 'parcelscrub',
    storageConnectionString: opt('STORAGE_CONNECTION_STRING'),
    storageAccountUrl: opt('STORAGE_ACCOUNT_URL'),
    stripeSecretKey: opt('STRIPE_SECRET_KEY'),
    stripeWebhookSecret: opt('STRIPE_WEBHOOK_SECRET'),
    reportSigningKey: opt('REPORT_SIGNING_KEY'),
    acsConnectionString: opt('ACS_CONNECTION_STRING'),
    acsEndpoint: opt('ACS_ENDPOINT'),
    acsEmailSender: opt('ACS_EMAIL_SENDER') ?? 'alerts@parcelscrub.com',
    rapidApiProxySecret: opt('RAPIDAPI_PROXY_SECRET'),
    googleMapsEmbedKey: opt('GOOGLE_MAPS_EMBED_KEY'),
    appInsightsConnectionString: opt('APPLICATIONINSIGHTS_CONNECTION_STRING'),
  };
}
