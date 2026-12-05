/**
 * Azure client providers for the ingest jobs (selected once in the registry).
 * Development → local mongo / Azurite / optional ACS connection string.
 * Otherwise → Container Apps managed identity via DefaultAzureCredential (set AZURE_CLIENT_ID for a
 * user-assigned identity). Secrets like SOCRATA_APP_TOKEN / CLOUDFLARE_API_TOKEN come from Key Vault
 * references on the job, never from the image or the repo.
 */
import { DefaultAzureCredential, type TokenCredential } from '@azure/identity';
import { BlobServiceClient } from '@azure/storage-blob';
import { EmailClient } from '@azure/communication-email';
import { MongoClient } from 'mongodb';
import { requireSetting, type IngestConfig } from '../config.js';

let credential: TokenCredential | null = null;
export const azureCredential = (): TokenCredential => (credential ??= new DefaultAzureCredential());

export interface MongoClientProvider {
  readonly kind: 'local' | 'managed-identity';
  getClient(): MongoClient;
}

export class LocalMongoClientProvider implements MongoClientProvider {
  readonly kind = 'local' as const;
  private client: MongoClient | null = null;
  constructor(private readonly connectionString: string) {}
  getClient(): MongoClient {
    this.client ??= new MongoClient(this.connectionString, { maxPoolSize: 20 });
    return this.client;
  }
}

export class ManagedIdentityMongoClientProvider implements MongoClientProvider {
  readonly kind = 'managed-identity' as const;
  private client: MongoClient | null = null;
  constructor(private readonly host: string) {
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(host)) throw new Error(`Invalid COSMOSDB_HOST: ${host}`);
  }
  getClient(): MongoClient {
    this.client ??= new MongoClient(
      `mongodb+srv://${this.host}/?tls=true&authMechanism=MONGODB-OIDC&retrywrites=false&maxIdleTimeMS=120000`,
      {
        maxPoolSize: 20,
        authMechanismProperties: {
          OIDC_CALLBACK: async () => {
            const token = await azureCredential().getToken('https://ossrdbms-aad.database.windows.net/.default');
            if (!token) throw new Error('Failed to acquire Entra ID token for Cosmos DB');
            return {
              accessToken: token.token,
              expiresInSeconds: Math.max(0, Math.floor((token.expiresOnTimestamp - Date.now()) / 1000)),
            };
          },
          ALLOWED_HOSTS: ['*.azure.com'],
        },
      },
    );
    return this.client;
  }
}

export function createMongoClientProvider(config: IngestConfig): MongoClientProvider {
  return config.isDevelopment
    ? new LocalMongoClientProvider(requireSetting('COSMOSDB_CONNECTION_STRING', config.cosmosConnectionString))
    : new ManagedIdentityMongoClientProvider(requireSetting('COSMOSDB_HOST', config.cosmosHost));
}

export function createBlobServiceClient(config: IngestConfig): BlobServiceClient {
  if (config.isDevelopment) {
    return BlobServiceClient.fromConnectionString(requireSetting('STORAGE_CONNECTION_STRING', config.storageConnectionString));
  }
  const url = requireSetting('STORAGE_ACCOUNT_URL', config.storageAccountUrl);
  if (!/^https:\/\/[a-z0-9]+\.blob\.core\.windows\.net\/?$/.test(url)) throw new Error(`Invalid STORAGE_ACCOUNT_URL: ${url}`);
  return new BlobServiceClient(url, azureCredential());
}

/** Enhancement — null when not configured (log-only fallback). */
export function createEmailClient(config: IngestConfig): EmailClient | null {
  if (config.isDevelopment) return config.acsConnectionString ? new EmailClient(config.acsConnectionString) : null;
  return config.acsEndpoint ? new EmailClient(config.acsEndpoint, azureCredential()) : null;
}
