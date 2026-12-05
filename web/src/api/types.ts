import type {
  BuildingResponse,
  CheckoutRequest,
  CheckoutResponse,
  CodeResponse,
  ErrorCode,
  ErrorResponse,
  HomeResponse,
  IssueResponse,
  OrderResponse,
  PortalRequest,
  ResendReportRequest,
  SearchResponse,
  SentResponse,
  V1Usage,
  WatchPreviewRequest,
  WatchPreviewResponse,
} from '@shared/types/api.js';
import { ERROR_CODES } from '@shared/types/api.js';

/**
 * The load-bearing seam between UI and data. Every page/hook/component talks to `api`
 * (src/api/index.ts), never to mocks or fetch directly.
 */
export interface ApiClient {
  getHome(): Promise<HomeResponse>;
  search(q: string): Promise<SearchResponse>;
  getBuilding(bin: string): Promise<BuildingResponse>;
  getIssue(violationId: string): Promise<IssueResponse>;
  getCode(code: string): Promise<CodeResponse>;
  createCheckout(req: CheckoutRequest): Promise<CheckoutResponse>;
  getOrder(sessionId: string): Promise<OrderResponse>;
  resendReport(req: ResendReportRequest): Promise<SentResponse>;
  watchPreview(req: WatchPreviewRequest): Promise<WatchPreviewResponse>;
  openPortal(req: PortalRequest): Promise<SentResponse>;
  getDevUsage(apiKey: string): Promise<V1Usage>;
}

/** Error thrown by every ApiClient implementation; mirrors `{ error: { code, message, details } }`. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details?: unknown;

  constructor(status: number, code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  static from(err: unknown): ApiError {
    if (err instanceof ApiError) return err;
    if (err instanceof Error) return new ApiError(0, 'INTERNAL_ERROR', err.message);
    return new ApiError(0, 'INTERNAL_ERROR', 'Something went wrong');
  }
}

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && (ERROR_CODES as readonly string[]).includes(value);
}

export function isErrorResponse(value: unknown): value is ErrorResponse {
  if (typeof value !== 'object' || value === null || !('error' in value)) return false;
  const inner = (value as { error: unknown }).error;
  return typeof inner === 'object' && inner !== null && 'code' in inner && 'message' in inner;
}
