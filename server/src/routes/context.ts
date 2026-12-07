import type { Config } from '../config.ts';
import type { Db } from '../db.ts';
import type { Entra } from '../auth/entra.ts';

export { requireAdmin, requireSession, requireUser } from '../auth/guards.ts';
export type { AuthContext, AuthUser } from '../auth/session.ts';

/** Rota modüllerine verilen bağlam. */
export interface AppCtx {
  db: Db;
  config: Config;
  /** Entra yapılandırılmamışsa null. */
  entra: Entra | null;
}
