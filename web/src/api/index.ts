import type { ApiClient } from './types';
import { httpClient } from './httpClient';

/** Live backend (Azure Functions under /api — SWA in prod, `swa start` :4280 or the Vite proxy → :7071 locally). */
export const api: ApiClient = httpClient;
export type { ApiClient } from './types';
export { ApiError } from './types';
