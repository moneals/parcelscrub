/**
 * Product catalog — single source of truth for prices, plan caps and quotas.
 * Decisions (plan R12): Stripe Tax ON; Watchdog BIN caps 1/10/50; dev-API quotas 10k/100k/500k per month.
 */
import type { DevApiTier, DossierTier, WatchdogPlan } from '../types/entities.js';

export const BUILDING_DOSSIER_PRICE_USD = 49;

export const VIOLATION_DOSSIER_TIERS: Record<DossierTier, { name: string; includes: string[] }> = {
  19: { name: 'Basic', includes: ['Plain-English explanation', 'Cure steps', 'Penalty & balance status'] },
  29: { name: 'With hearing history', includes: ['Everything in Basic', 'OATH hearing history', 'Default/appeal options'] },
  39: {
    name: 'With lien & SWO analysis',
    includes: ['Everything in hearing tier', 'Lien / judgment exposure', 'Stop-work & vacate cross-check'],
  },
};

export interface WatchdogPlanDef {
  plan: WatchdogPlan;
  name: string;
  priceUsd: number;
  binCap: number;
  includes: string[];
}

export const WATCHDOG_PLANS: Record<WatchdogPlan, WatchdogPlanDef> = {
  single: {
    plan: 'single',
    name: 'Single',
    priceUsd: 29,
    binCap: 1,
    includes: ['Daily diff alerts', 'Local Law 60/30-day reminders'],
  },
  pro: { plan: 'pro', name: 'Pro', priceUsd: 99, binCap: 10, includes: ['Everything in Single', 'Weekly digest', 'CSV export'] },
  portfolio: {
    plan: 'portfolio',
    name: 'Portfolio',
    priceUsd: 249,
    binCap: 50,
    includes: ['Everything in Pro', 'Portfolio dashboard email', 'Priority support'],
  },
};

export const WATCHDOG_BUMP_TRIAL_DAYS = 30;

export interface DevApiTierDef {
  tier: DevApiTier;
  name: string;
  priceUsd: number;
  quotaMonthly: number;
  ratePerMin: number;
}

export const DEV_API_TIERS: Record<DevApiTier, DevApiTierDef> = {
  starter: { tier: 'starter', name: 'Starter', priceUsd: 49, quotaMonthly: 10_000, ratePerMin: 10 },
  growth: { tier: 'growth', name: 'Growth', priceUsd: 199, quotaMonthly: 100_000, ratePerMin: 60 },
  scale: { tier: 'scale', name: 'Scale', priceUsd: 499, quotaMonthly: 500_000, ratePerMin: 300 },
};

/** Signed report links live 30 days (default, plan R12). */
export const REPORT_LINK_TTL_DAYS = 30;

/** Stripe Tax is ON for every Checkout Session (plan R12). */
export const STRIPE_AUTOMATIC_TAX = true;
