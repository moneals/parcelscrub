/**
 * Service registry — the ONLY composition root. Reads config once, selects Azure client providers
 * (Development → emulators; otherwise Entra ID / managed identity), and constructs concrete services.
 * `getServices()` auto-initializes on first use; tests call `registerServices()` with mocks first.
 */
import type { Logger } from 'pino';
import { loadConfig, requireSetting, type AppConfig } from './config.js';
import type { IDatabaseService } from './interfaces/IDatabaseService.js';
import type { IStorageService } from './interfaces/IStorageService.js';
import type { IPaymentService } from './interfaces/IPaymentService.js';
import type { IEmailService } from './interfaces/IEmailService.js';
import type { ISigningService } from './interfaces/ISigningService.js';
import type { IReportRenderer } from './interfaces/IReportRenderer.js';
import { createBlobClientProvider, createEmailClient, createMongoClientProvider } from './providers/azureClients.js';
import { MongoDatabaseService } from './mongo.js';
import { BlobStorageService } from './blob.js';
import { StripePaymentService } from './stripe.js';
import { AcsEmailService, LogOnlyEmailService } from './email.js';
import { HmacSigningService } from './signing.js';
import { ReactPdfReportRenderer } from './reportRenderer.js';
import { getLogger } from '../utils/logger.js';

export interface ServiceRegistry {
  config: AppConfig;
  log: Logger;
  database: IDatabaseService; // Essential
  storage: IStorageService; // Essential
  payments: IPaymentService; // Essential
  signing: ISigningService; // Essential
  reports: IReportRenderer; // Essential (lazy PDF import)
  email: IEmailService; // Enhancement (log-only fallback)
}

let services: ServiceRegistry | null = null;

export function initializeServices(): ServiceRegistry {
  const config = loadConfig();
  const log = getLogger('registry');

  const database = new MongoDatabaseService(createMongoClientProvider(config), config.cosmosDatabase);
  const storage = new BlobStorageService(createBlobClientProvider(config));
  // Missing / placeholder Stripe key → payment routes return 503 and health reports payments:false,
  // but free pages and the read API keep working (never crash the composition root over Stripe).
  const payments = new StripePaymentService(config.stripeSecretKey, config.stripeWebhookSecret);
  if (!payments.configured) log.warn('STRIPE_SECRET_KEY missing or placeholder — payment routes will return 503');
  const signing = new HmacSigningService(
    config.isDevelopment
      ? (config.reportSigningKey ?? 'local-dev-signing-key')
      : requireSetting('REPORT_SIGNING_KEY', config.reportSigningKey),
  );
  const reports = new ReactPdfReportRenderer();

  // Enhancement: constructor failures must never crash handlers.
  let email: IEmailService;
  try {
    const client = createEmailClient(config);
    email = client ? new AcsEmailService(client, config.acsEmailSender, getLogger('email')) : new LogOnlyEmailService(getLogger('email'));
  } catch (err) {
    log.warn({ err }, 'ACS email unavailable — using log-only fallback');
    email = new LogOnlyEmailService(getLogger('email'));
  }

  log.info({ environment: config.environment }, 'services initialized');
  return { config, log: getLogger(), database, storage, payments, signing, reports, email };
}

export function registerServices(registry: ServiceRegistry): void {
  services = registry;
}

export function getServices(): ServiceRegistry {
  services ??= initializeServices();
  return services;
}

export function clearServices(): void {
  services = null;
}
