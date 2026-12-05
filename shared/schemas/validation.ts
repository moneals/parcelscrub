/**
 * Zod schemas — one per endpoint input (body, query, or path params).
 * Shared by api handlers (server-side validation) and web forms (client-side validation).
 */
import { z } from 'zod';

export const binSchema = z
  .string()
  .trim()
  .regex(/^[1-5]\d{6}$/, 'BIN must be 7 digits starting with the borough code (1–5)');

export const bblSchema = z
  .string()
  .trim()
  .regex(/^[1-5]\d{9}$/, 'BBL must be 10 digits');

/** URL-safe violation id: `${source}-${sourceId}` e.g. `ecb-35912345X`. */
export const violationIdSchema = z
  .string()
  .trim()
  .regex(/^(dob|ecb|oath|hpd|dobsafety)-[A-Za-z0-9*._-]{1,40}$/, 'Invalid violation id');

export const localLawSchema = z.enum(['ll11', 'll126', 'll152', 'll97']);
/** Violation code key from `codeKey`, e.g. `ecb-B8F`, `hpd-568`, `dob-LL11_98`. */
export const violationCodeSchema = z
  .string()
  .trim()
  .regex(/^(dob|ecb|oath|hpd|dobsafety)-[A-Za-z0-9._-]{1,40}$/, 'Invalid code');

export const emailSchema = z.string().trim().toLowerCase().email().max(254);

// Route 5 / 17 / 20
export const binParamsSchema = z.object({ bin: binSchema });
// Route 2 — /building/{bin}/{slug?}
export const renderBuildingParamsSchema = z.object({ bin: binSchema, slug: z.string().max(200).optional() });
// Route 3 / 7 / 22
export const violationParamsSchema = z.object({ violationId: violationIdSchema });
// Route 8
export const codeParamsSchema = z.object({ code: z.union([localLawSchema, violationCodeSchema]) });
// Route 4
export const sitemapParamsSchema = z.object({
  name: z.string().regex(/^(index|sitemap\.xml|(building|issue|code)-\d{1,5}\.xml\.gz)$/, 'Unknown sitemap'),
});

// Route 6 / 21
export const searchQuerySchema = z.object({
  q: z.string().trim().min(2, 'Enter at least 2 characters').max(120),
  limit: z.coerce.number().int().min(1).max(25).default(10),
});

// Route 9
export const checkoutRequestSchema = z
  .object({
    kind: z.enum(['building', 'violation', 'watchdog', 'devapi']),
    bin: binSchema.optional(),
    violationId: violationIdSchema.optional(),
    tier: z.union([z.literal(19), z.literal(29), z.literal(39)]).optional(),
    plan: z.enum(['single', 'pro', 'portfolio']).optional(),
    devTier: z.enum(['starter', 'growth', 'scale']).optional(),
    watchdogBump: z.boolean().optional().default(false),
    email: emailSchema.optional(),
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'building' && !v.bin) ctx.addIssue({ code: 'custom', path: ['bin'], message: 'bin is required' });
    if (v.kind === 'violation') {
      if (!v.violationId) ctx.addIssue({ code: 'custom', path: ['violationId'], message: 'violationId is required' });
      if (!v.tier) ctx.addIssue({ code: 'custom', path: ['tier'], message: 'tier is required' });
    }
    if (v.kind === 'watchdog' && !v.plan) ctx.addIssue({ code: 'custom', path: ['plan'], message: 'plan is required' });
    if (v.kind === 'devapi' && !v.devTier)
      ctx.addIssue({ code: 'custom', path: ['devTier'], message: 'devTier is required' });
  });
export type CheckoutRequestInput = z.infer<typeof checkoutRequestSchema>;

// Route 11
export const orderParamsSchema = z.object({ sessionId: z.string().regex(/^cs_(test|live)_[A-Za-z0-9]{10,120}$/) });

// Route 12
export const reportDownloadParamsSchema = z.object({
  token: z.string().min(20).max(400),
  format: z.enum(['pdf', 'csv', 'json']),
});

// Route 13
export const resendReportSchema = z.object({ email: emailSchema, orderId: z.string().min(5).max(200) });

// Route 14
export const watchPreviewSchema = z.object({ email: emailSchema, bin: binSchema });
export type WatchPreviewInput = z.infer<typeof watchPreviewSchema>;

// Route 15
export const tokenParamsSchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{16,128}$/) });

// Route 16
export const portalRequestSchema = z.object({ email: emailSchema });

// Route 18 / 19
export const v1ViolationsQuerySchema = z.object({
  source: z.enum(['dob', 'ecb', 'oath', 'hpd', 'dobsafety']).optional(),
  status: z.string().max(40).optional(),
  since: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'since must be YYYY-MM-DD').optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  cursor: z.string().max(200).optional(),
});
export const v1PermitsQuerySchema = z.object({
  status: z.string().max(40).optional(),
  since: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'since must be YYYY-MM-DD').optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  cursor: z.string().max(200).optional(),
});
