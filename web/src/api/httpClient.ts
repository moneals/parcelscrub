import type {
  BuildingResponse,
  CheckoutRequest,
  CheckoutResponse,
  CodeResponse,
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
import { ApiError, isErrorCode, isErrorResponse, type ApiClient } from './types';

const BASE = '/api';

function statusToCode(status: number): ApiError['code'] {
  switch (status) {
    case 400:
      return 'BAD_REQUEST';
    case 401:
      return 'UNAUTHORIZED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 410:
      return 'GONE';
    case 422:
      return 'VALIDATION_ERROR';
    case 429:
      return 'RATE_LIMITED';
    case 503:
      return 'SERVICE_UNAVAILABLE';
    default:
      return 'INTERNAL_ERROR';
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set('Accept', 'application/json');
  if (init?.body) headers.set('Content-Type', 'application/json');

  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { ...init, headers });
  } catch (err) {
    throw new ApiError(0, 'SERVICE_UNAVAILABLE', err instanceof Error ? err.message : 'Network error');
  }

  const text = await res.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }

  if (!res.ok) {
    if (isErrorResponse(body)) {
      const code = isErrorCode(body.error.code) ? body.error.code : statusToCode(res.status);
      throw new ApiError(res.status, code, body.error.message, body.error.details);
    }
    throw new ApiError(res.status, statusToCode(res.status), res.statusText || `Request failed (${res.status})`);
  }
  return body as T;
}

const post = <T>(path: string, body: unknown): Promise<T> =>
  request<T>(path, { method: 'POST', body: JSON.stringify(body) });

const enc = encodeURIComponent;

export const httpClient: ApiClient = {
  getHome: () => request<HomeResponse>('/buildings/high-risk'),
  search: (q) => request<SearchResponse>(`/search?q=${enc(q)}`),
  getBuilding: (bin) => request<BuildingResponse>(`/buildings/${enc(bin)}`),
  getIssue: (violationId) => request<IssueResponse>(`/issues/${enc(violationId)}`),
  getCode: (code) => request<CodeResponse>(`/codes/${enc(code)}`),
  createCheckout: (req: CheckoutRequest) => post<CheckoutResponse>('/checkout', req),
  getOrder: (sessionId) => request<OrderResponse>(`/orders/${enc(sessionId)}`),
  resendReport: (req: ResendReportRequest) => post<SentResponse>('/reports/resend', req),
  watchPreview: (req: WatchPreviewRequest) => post<WatchPreviewResponse>('/watch/preview', req),
  openPortal: (req: PortalRequest) => post<SentResponse>('/portal', req),
  getDevUsage: (apiKey) => request<V1Usage>('/v1/usage', { headers: { 'X-API-Key': apiKey } }),
};
