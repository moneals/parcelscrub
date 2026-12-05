import { useCallback, useState } from 'react';
import type { CheckoutRequest } from '@shared/types/api.js';
import { api, ApiError } from '../api';

/** Creates a Stripe Checkout Session via the api seam and redirects the browser to it. */
export function useCheckout() {
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  const start = useCallback(async (req: CheckoutRequest, key: string = req.kind) => {
    setPendingKey(key);
    setError(null);
    try {
      const { url } = await api.createCheckout(req);
      window.location.assign(url);
    } catch (err) {
      setError(ApiError.from(err));
      setPendingKey(null);
    }
  }, []);

  return { start, pendingKey, error, clearError: () => setError(null) };
}
