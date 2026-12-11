import type { Config } from '../config.ts';
import type { Db } from '../db.ts';
import type { Entra } from '../auth/entra.ts';
import type { BlobStore } from '../storage/blob.ts';

export { requireAdmin, requireAllDepartments, requireSession, requireUser } from '../auth/guards.ts';
export type { AuthContext, AuthUser } from '../auth/session.ts';

/** Rota modüllerine verilen bağlam. */
export interface AppCtx {
  db: Db;
  config: Config;
  /** Entra yapılandırılmamışsa null. */
  entra: Entra | null;
  /** Fotoğraf deposu (yerel ya da Azure Blob). */
  blobs: BlobStore;
}
