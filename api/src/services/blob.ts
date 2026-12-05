import type { Readable } from 'node:stream';
import type { BlobClientProvider } from './providers/azureClients.js';
import type { BlobContainer, BlobDownload, IStorageService } from './interfaces/IStorageService.js';

/** Concrete IStorageService over Azure Blob Storage (Azurite locally). */
export class BlobStorageService implements IStorageService {
  private readonly ensured = new Set<string>();
  constructor(private readonly provider: BlobClientProvider) {}

  private async container(name: BlobContainer) {
    const c = this.provider.getClient().getContainerClient(name);
    if (!this.ensured.has(name)) {
      await c.createIfNotExists();
      this.ensured.add(name);
    }
    return c;
  }

  async upload(container: BlobContainer, path: string, data: Buffer | string, contentType: string): Promise<string> {
    const c = await this.container(container);
    const body = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
    await c.getBlockBlobClient(path).uploadData(body, { blobHTTPHeaders: { blobContentType: contentType } });
    return `${container}/${path}`;
  }

  async download(container: BlobContainer, path: string): Promise<BlobDownload | null> {
    const c = await this.container(container);
    const blob = c.getBlobClient(path);
    try {
      const res = await blob.download();
      if (!res.readableStreamBody) return null;
      return {
        stream: res.readableStreamBody as Readable,
        contentType: res.contentType,
        contentLength: res.contentLength,
      };
    } catch (err) {
      if ((err as { statusCode?: number }).statusCode === 404) return null;
      throw err;
    }
  }

  async exists(container: BlobContainer, path: string): Promise<boolean> {
    const c = await this.container(container);
    return c.getBlobClient(path).exists();
  }

  async healthCheck(): Promise<boolean> {
    try {
      const iter = this.provider.getClient().listContainers().byPage({ maxPageSize: 1 });
      await iter.next();
      return true;
    } catch {
      return false;
    }
  }
}
