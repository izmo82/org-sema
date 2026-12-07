// Azure Blob deposu: özel kapsayıcı, kimlik DefaultAzureCredential (Container Apps'te yönetilen kimlik).
// DOĞRULANMADI: gerçek Azure hesabında ya da Azurite'ta denenmedi (abonelik yok); testler yerel depoyu kullanır.
// Kapsayıcı genel erişime kapalı olmalı; API fotoğrafı kendi üzerinden (oturum + no-store) sunar, SAS bağlantısı verilmez.
import { DefaultAzureCredential } from '@azure/identity';
import { BlobServiceClient, type ContainerClient } from '@azure/storage-blob';
import { checkKey, type BlobStore } from './blob.ts';

export class AzureBlobStore implements BlobStore {
  private readonly container: ContainerClient;

  constructor(accountUrl: string, containerName: string) {
    const url = new URL(accountUrl);
    if (url.protocol !== 'https:') throw new Error('AZURE_STORAGE_ACCOUNT_URL https olmalı');
    this.container = new BlobServiceClient(url.origin, new DefaultAzureCredential()).getContainerClient(containerName);
  }

  async put(key: string, bytes: Buffer, contentType: string): Promise<void> {
    await this.container.getBlockBlobClient(checkKey(key)).uploadData(bytes, {
      blobHTTPHeaders: { blobContentType: contentType, blobCacheControl: 'private, no-store' },
    });
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      return await this.container.getBlobClient(checkKey(key)).downloadToBuffer();
    } catch (e) {
      if ((e as { statusCode?: number }).statusCode === 404) return null;
      throw e;
    }
  }

  async delete(key: string): Promise<void> {
    await this.container.getBlobClient(checkKey(key)).deleteIfExists();
  }
}
