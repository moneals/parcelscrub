import { useCallback, useEffect, useRef, useState } from 'react';
import type { InitialData, InitialDataPage } from '@shared/types/api.js';
import { ApiError } from '../api';

type DataByPage = { [K in InitialData as K['page']]: K['data'] };
export type DataFor<P extends InitialDataPage> = DataByPage[P];

export type LoadState<T> =
  | { status: 'loading'; data: null; error: null }
  | { status: 'error'; data: null; error: ApiError }
  | { status: 'data'; data: T; error: null };

export interface LoadResult<T> {
  state: LoadState<T>;
  retry: () => void;
}

function readInitial<P extends InitialDataPage>(page: P, matches: (data: DataFor<P>) => boolean): DataFor<P> | undefined {
  const initial = window.__INITIAL_DATA__;
  if (!initial || initial.page !== page) return undefined;
  const data = initial.data as DataFor<P>;
  return matches(data) ? data : undefined;
}

/**
 * Hydrates from `window.__INITIAL_DATA__` (injected by the SSR-lite renderer) when it matches the
 * current route — synchronously, so first paint has no spinner — then deletes it so subsequent
 * client-side navigations fetch through the `api` seam.
 *
 * @param key re-fetch whenever this changes (e.g. the route param).
 */
export function useInitialData<P extends InitialDataPage>(
  page: P,
  matches: (data: DataFor<P>) => boolean,
  fetcher: () => Promise<DataFor<P>>,
  key: string = page,
): LoadResult<DataFor<P>> {
  const [state, setState] = useState<LoadState<DataFor<P>>>(() => {
    const initial = readInitial(page, matches);
    return initial !== undefined
      ? { status: 'data', data: initial, error: null }
      : { status: 'loading', data: null, error: null };
  });
  const hydratedKey = useRef<string | null>(state.status === 'data' ? key : null);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (hydratedKey.current === key && nonce === 0) {
      // Initial data consumed — drop it so the next navigation goes through the api.
      if (window.__INITIAL_DATA__?.page === page) delete window.__INITIAL_DATA__;
      return;
    }
    hydratedKey.current = null;
    let cancelled = false;
    setState({ status: 'loading', data: null, error: null });
    fetcherRef.current().then(
      (data) => {
        if (!cancelled) setState({ status: 'data', data, error: null });
      },
      (err: unknown) => {
        if (!cancelled) setState({ status: 'error', data: null, error: ApiError.from(err) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [key, nonce, page]);

  const retry = useCallback(() => setNonce((n) => n + 1), []);
  return { state, retry };
}

/** Same four-state loader for data that never arrives via SSR (e.g. search results, orders). */
export function useApiQuery<T>(fetcher: (() => Promise<T>) | null, key: string): LoadResult<T> & { idle: boolean } {
  const [state, setState] = useState<LoadState<T>>({ status: 'loading', data: null, error: null });
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const [nonce, setNonce] = useState(0);
  const idle = fetcher === null;

  useEffect(() => {
    const run = fetcherRef.current;
    if (!run) return;
    let cancelled = false;
    setState({ status: 'loading', data: null, error: null });
    run().then(
      (data) => {
        if (!cancelled) setState({ status: 'data', data, error: null });
      },
      (err: unknown) => {
        if (!cancelled) setState({ status: 'error', data: null, error: ApiError.from(err) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [key, nonce, idle]);

  const retry = useCallback(() => setNonce((n) => n + 1), []);
  return { state, retry, idle };
}
