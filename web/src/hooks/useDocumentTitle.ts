import { useEffect } from 'react';

const SUFFIX = 'parcelscrub';

/** Keeps `document.title` in sync on client-side navigation (SSR sets it for the first paint). */
export function useDocumentTitle(title: string | null | undefined): void {
  useEffect(() => {
    if (!title) return;
    document.title = title.includes(SUFFIX) ? title : `${title} · ${SUFFIX}`;
  }, [title]);
}
