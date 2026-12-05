import type { Readable } from 'node:stream';

export type BlobContainer = 'raw' | 'reports' | 'sitemaps' | 'images';

export interface BlobDownload {
  stream: Readable;
  contentType?: string;
  contentLength?: number;
}

/** Blob Storage access. Handlers never import `@azure/storage-blob`. */
export interface IStorageService {
  upload(container: BlobContainer, path: string, data: Buffer | string, contentType: string): Promise<string>;
  download(container: BlobContainer, path: string): Promise<BlobDownload | null>;
  exists(container: BlobContainer, path: string): Promise<boolean>;
  healthCheck(): Promise<boolean>;
}
