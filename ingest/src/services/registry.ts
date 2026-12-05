/** Composition root for the ingest jobs. */
import type { BlobServiceClient } from '@azure/storage-blob';
import type { Db, MongoClient } from 'mongodb';
import type { Logger } from 'pino';
import { loadConfig, type IngestConfig } from '../config.js';
import { createBlobServiceClient, createEmailClient, createMongoClientProvider } from './providers.js';
import { AcsEmailSender, LogOnlyEmailSender, type IEmailSender } from './email.js';
import { CloudflarePurger, NoopPurger, type ICdnPurger } from '../cdn/purge.js';
import { getLogger } from './logger.js';

export interface IngestServices {
  config: IngestConfig;
  log: Logger;
  mongo: MongoClient;
  db: Db;
  blob: BlobServiceClient;
  email: IEmailSender;
  cdn: ICdnPurger;
}

let services: IngestServices | null = null;

export function initializeServices(): IngestServices {
  const config = loadConfig();
  const log = getLogger();
  const mongo = createMongoClientProvider(config).getClient();
  const blob = createBlobServiceClient(config);

  let email: IEmailSender;
  try {
    const client = createEmailClient(config);
    email = client ? new AcsEmailSender(client, config.acsEmailSender, getLogger('email')) : new LogOnlyEmailSender(getLogger('email'));
  } catch (err) {
    log.warn({ err }, 'ACS unavailable — log-only email');
    email = new LogOnlyEmailSender(getLogger('email'));
  }

  const cdn: ICdnPurger =
    config.cloudflareApiToken && config.cloudflareZoneId
      ? new CloudflarePurger(config.cloudflareApiToken, config.cloudflareZoneId, getLogger('cdn'))
      : new NoopPurger(getLogger('cdn'));

  return { config, log, mongo, db: mongo.db(config.cosmosDatabase), blob, email, cdn };
}

export function getServices(): IngestServices {
  services ??= initializeServices();
  return services;
}

export function registerServices(s: IngestServices): void {
  services = s;
}

export async function closeServices(): Promise<void> {
  if (services) await services.mongo.close();
  services = null;
}
