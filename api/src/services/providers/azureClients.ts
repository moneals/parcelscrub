/**
 * Azure client providers — selected ONCE in the registry (composition root).
 *   Development  → emulator-backed clients (mongo:7 replica set, Azurite) from local connection strings.
 *   Anything else → Entra ID / managed identity (DefaultAzureCredential) against Azure resource endpoints.
 * No production fallback to connection strings, account keys or emulators.
 *
 * In Azure the api runs on a Flex Consumption Function App with a user-assigned managed identity; DefaultAzureCredential
 * resolves it through ManagedIdentityCredential using the AZURE_CLIENT_ID app setting (set by infra/).
 */
import { DefaultAzureCredential, type TokenCredential } from '@azure/identity';
import { BlobServiceClient } from '@azure/storage-blob';
import { EmailClient } from '@azure/communication-email';
import { MongoClient } from 'mongodb';
import { requireSetting, type AppConfig } from '../config.js';

let credential: TokenCredential | null = null;
function azureCredential(): TokenCredential {
  credential ??= new DefaultAzureCredential();
  return credential;
}

// ---------------- Cosmos DB for MongoDB vCore ----------------
export interface MongoClientProvider {
  readonly kind: 'local' | 'entra-id';
  getClient(): MongoClient;
}

export class LocalMongoClientProvider implements MongoClientProvider {
  readonly kind = 'local' as const;
  private client: MongoClient | null = null;
  constructor(private readonly connectionString: string) {}
  getClient(): MongoClient {
    this.client ??= new MongoClient(this.connectionString, { maxPoolSize: 20, serverSelectionTimeoutMS: 5000 });
    return this.client;
  }
}

/** Cosmos DB for MongoDB vCore with Microsoft Entra ID (MONGODB-OIDC) — no connection-string secret. */
export class EntraIdMongoClientProvider implements MongoClientProvider {
  readonly kind = 'entra-id' as const;
  private client: MongoClient | null = null;
  constructor(private readonly host: string) {
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(host)) throw new Error(`Invalid COSMOSDB_HOST: ${host}`);
  }
  getClient(): MongoClient {
    this.client ??= new MongoClient(
      `mongodb+srv://${this.host}/?tls=true&authMechanism=MONGODB-OIDC&retrywrites=false&maxIdleTimeMS=120000`,
      {
        maxPoolSize: 20,
        serverSelectionTimeoutMS: 10_000,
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

export function createMongoClientProvider(config: AppConfig): MongoClientProvider {
  if (config.isDevelopment) {
    return new LocalMongoClientProvider(requireSetting('COSMOSDB_CONNECTION_STRING', config.cosmosConnectionString));
  }
  return new EntraIdMongoClientProvider(requireSetting('COSMOSDB_HOST', config.cosmosHost));
}

// ---------------- Blob Storage ----------------
export interface BlobClientProvider {
  readonly kind: 'azurite' | 'managed-identity';
  getClient(): BlobServiceClient;
}

export class AzuriteBlobClientProvider implements BlobClientProvider {
  readonly kind = 'azurite' as const;
  private client: BlobServiceClient | null = null;
  constructor(private readonly connectionString: string) {}
  getClient(): BlobServiceClient {
    this.client ??= BlobServiceClient.fromConnectionString(this.connectionString);
    return this.client;
  }
}

export class ManagedIdentityBlobClientProvider implements BlobClientProvider {
  readonly kind = 'managed-identity' as const;
  private client: BlobServiceClient | null = null;
  constructor(private readonly accountUrl: string) {
    if (!/^https:\/\/[a-z0-9]+\.blob\.core\.windows\.net\/?$/.test(accountUrl)) {
      throw new Error(`Invalid STORAGE_ACCOUNT_URL: ${accountUrl}`);
    }
  }
  getClient(): BlobServiceClient {
    this.client ??= new BlobServiceClient(this.accountUrl, azureCredential());
    return this.client;
  }
}

export function createBlobClientProvider(config: AppConfig): BlobClientProvider {
  if (config.isDevelopment) {
    return new AzuriteBlobClientProvider(requireSetting('STORAGE_CONNECTION_STRING', config.storageConnectionString));
  }
  return new ManagedIdentityBlobClientProvider(requireSetting('STORAGE_ACCOUNT_URL', config.storageAccountUrl));
}

// ---------------- Azure Communication Services Email (Enhancement) ----------------
/** Returns null when not configured — the registry substitutes a log-only email service. */
export function createEmailClient(config: AppConfig): EmailClient | null {
  if (config.isDevelopment) {
    return config.acsConnectionString ? new EmailClient(config.acsConnectionString) : null;
  }
  if (!config.acsEndpoint) return null;
  return new EmailClient(config.acsEndpoint, azureCredential());
}
