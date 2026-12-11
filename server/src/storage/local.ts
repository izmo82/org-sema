// Yerel dosya deposu: geliştirme ve test. Üretimde yalnız DATA_DIR mutlak yol olarak açıkça verilmişse (kalıcı disk/birim; Azure
// dışı tek sunucu kurulumu); aksi hâlde başlatılamaz (kapsayıcı diski kalıcı değil, yedeklenmez).
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import type { Config } from '../config.ts';
import { checkKey, type BlobStore } from './blob.ts';

export class LocalBlobStore implements BlobStore {
  readonly root: string;

  constructor(root: string, env: Config['env'], o: { persistent?: boolean } = {}) {
    if (env === 'production' && !o.persistent) {
      throw new Error('Yerel fotoğraf deposu üretimde yalnız kalıcı DATA_DIR (mutlak yol) ile kullanılabilir; ya da PHOTO_STORE=azure');
    }
    this.root = resolve(root);
  }

  private path(key: string): string {
    const p = join(this.root, checkKey(key));
    if (!p.startsWith(this.root + sep)) throw new Error('Geçersiz depolama anahtarı');
    return p;
  }

  async put(key: string, bytes: Buffer, _contentType: string): Promise<void> {
    const p = this.path(key);
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    const tmp = `${p}.partial`;
    await writeFile(tmp, bytes, { mode: 0o600 });
    await rename(tmp, p);
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.path(key));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  }

  async delete(key: string): Promise<void> {
    try {
      await unlink(this.path(key));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
  }
}
