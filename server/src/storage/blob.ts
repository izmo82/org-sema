// Fotoğraf deposu arayüzü. Anahtarı uygulama üretir (kişi kimliği); yine de her uygulama anahtarı denetler.
import type { Config } from '../config.ts';

export interface BlobStore {
  put(key: string, bytes: Buffer, contentType: string): Promise<void>;
  /** Yoksa null. */
  get(key: string): Promise<Buffer | null>;
  /** Yoksa sessizce geçer. */
  delete(key: string): Promise<void>;
}

/** Düz anahtar: harf, rakam, nokta, tire, alt çizgi; dizin ayracı ve `..` yok. */
export function checkKey(key: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(key) || key.includes('..')) throw new Error('Geçersiz depolama anahtarı');
  return key;
}

/** Kişi fotoğrafının anahtarı. */
export const photoKey = (personId: string): string => checkKey(`${personId}.webp`);

/** Yapılandırmaya göre depo: yerel (`dataDir/photos`; üretimde yalnız kalıcı DATA_DIR ile) ya da Azure Blob (özel kapsayıcı). */
export async function createBlobStore(config: Config): Promise<BlobStore> {
  if (config.photoStore === 'azure') {
    if (!config.azureBlob) throw new Error('PHOTO_STORE=azure için AZURE_STORAGE_ACCOUNT_URL gerekli');
    const { AzureBlobStore } = await import('./azure.ts');
    return new AzureBlobStore(config.azureBlob.accountUrl, config.azureBlob.container);
  }
  const { LocalBlobStore } = await import('./local.ts');
  const { join } = await import('node:path');
  return new LocalBlobStore(join(config.dataDir, 'photos'), config.env, { persistent: config.dataDirPersistent });
}

/**
 * İlk kullanımda kurulan depo (buildApp'e depo verilmediğinde). main.ts depoyu açılışta kurar: üretimde yanlış
 * yapılandırma (ör. yerel depo) sunucu başlamadan hata verir.
 */
export function lazyBlobStore(config: Config): BlobStore {
  let p: Promise<BlobStore> | null = null;
  const store = () => (p ??= createBlobStore(config).catch((e: unknown) => { p = null; throw e; }));
  return {
    put: async (key, bytes, contentType) => (await store()).put(key, bytes, contentType),
    get: async (key) => (await store()).get(key),
    delete: async (key) => (await store()).delete(key),
  };
}
