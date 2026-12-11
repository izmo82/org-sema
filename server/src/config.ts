import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { z } from 'zod';

export interface Config {
  env: 'development' | 'test' | 'production';
  /**
   * Yerel geliştirme girişi (dev-login) yalnız NODE_ENV açıkça development ya da test verildiyse.
   * Boş NODE_ENV `env` için development sayılır ama bu bayrağı açmaz (unutulan NODE_ENV üretimde uç açmasın).
   */
  devLoginAllowed: boolean;
  databaseUrl: string;
  /** Net ücret sütununu şifreleyen AES-256-GCM anahtarı (32 bayt). */
  payEncKey: Buffer;
  publicUrl: string;
  cookieSecure: boolean;
  entra: { tenantId: string; clientId: string; clientSecret: string } | null;
  photoStore: 'local' | 'azure';
  /** PHOTO_STORE=azure: hesap adresi (https://<hesap>.blob.core.windows.net) ve özel kapsayıcı adı. */
  azureBlob: { accountUrl: string; container: string } | null;
  dataDir: string;
  /**
   * DATA_DIR açıkça mutlak yol olarak verildi mi. Üretimde yerel fotoğraf deposu yalnız bu durumda açılır (kalıcı disk/birim
   * bağlandığı varsayılır; Azure dışı tek sunucu kurulumu). Azure kurulumu PHOTO_STORE=azure kullanır.
   */
  dataDirPersistent: boolean;
  trustProxyHops: number;
  /** Derlenmiş web klasörü (WEB_DIST_DIR); verilirse API onu da sunar (kapsayıcı). Yoksa null: yalnız /api. */
  webDistDir: string | null;
  /**
   * Azure Front Door profil kimliği (FRONT_DOOR_ID, GUID, küçük harf). Verilirse yalnız `X-Azure-FDID` başlığı bu değere eşit
   * istekler kabul edilir (GET /api/health hariç): kaynağa doğrudan gelen istek WAF'ı atlayamaz. Yoksa null: denetim yok.
   */
  frontDoorId: string | null;
}

const frontDoorIdSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

export const repoRoot = resolve(import.meta.dirname, '../..');
export const DEFAULT_DATABASE_URL = 'postgres://localhost:5432/org_sema';

/** YALNIZ geliştirme/test: PAY_ENC_KEY yokken kullanılan sabit anahtar. Üretimde reddedilir. */
export const DEV_ONLY_PAY_ENC_KEY: Buffer = createHash('sha256').update('org-sema:DEV-ONLY-INSECURE-PAY-KEY').digest();

function parseKey(raw: string): Buffer | null {
  const b = Buffer.from(raw, 'base64');
  return b.length === 32 ? b : null;
}

function isLocalDbUrl(url: string): boolean {
  if (/^[a-z]+:\/\/([^@/]*@)?\//.test(url)) return true; // ana bilgisayar yok: unix soket
  try {
    const h = new URL(url).hostname.replace(/^\[|\]$/g, '');
    return h === '' || h === 'localhost' || h === '127.0.0.1' || h === '::1';
  } catch {
    return false;
  }
}

/** Ortam değişkenleri (ve varsa kök .env). Hata iletileri gizli değer içermez. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const envFile = join(repoRoot, '.env');
  if (env === process.env && existsSync(envFile)) process.loadEnvFile(envFile);

  const rawMode = env.NODE_ENV?.trim() ?? '';
  if (rawMode !== '' && rawMode !== 'development' && rawMode !== 'test' && rawMode !== 'production') {
    throw new Error('NODE_ENV development, test ya da production olmalı');
  }
  const mode: Config['env'] = rawMode === '' ? 'development' : rawMode;
  const prod = mode === 'production';

  let payEncKey: Buffer;
  const rawKey = env.PAY_ENC_KEY?.trim();
  if (rawKey) {
    const k = parseKey(rawKey);
    if (!k) throw new Error('PAY_ENC_KEY geçersiz: base64 kodlu 32 bayt olmalı');
    if (prod && k.equals(DEV_ONLY_PAY_ENC_KEY)) throw new Error('PAY_ENC_KEY geliştirme anahtarı olamaz');
    payEncKey = k;
  } else if (prod) {
    throw new Error('PAY_ENC_KEY üretimde zorunlu (base64 kodlu 32 bayt)');
  } else {
    payEncKey = DEV_ONLY_PAY_ENC_KEY;
  }

  const e = { tenantId: env.ENTRA_TENANT_ID?.trim() ?? '', clientId: env.ENTRA_CLIENT_ID?.trim() ?? '', clientSecret: env.ENTRA_CLIENT_SECRET?.trim() ?? '' };
  const given = [e.tenantId, e.clientId, e.clientSecret].filter(Boolean).length;
  if (given !== 0 && given !== 3) throw new Error('ENTRA_TENANT_ID, ENTRA_CLIENT_ID ve ENTRA_CLIENT_SECRET ya hep birlikte ya hiç verilmeli');
  if (prod && given === 0) throw new Error('ENTRA_* değişkenleri üretimde zorunlu');

  const photoStore = env.PHOTO_STORE ?? 'local';
  if (photoStore !== 'local' && photoStore !== 'azure') throw new Error('PHOTO_STORE local ya da azure olmalı');

  const azureUrl = env.AZURE_STORAGE_ACCOUNT_URL?.trim() ?? '';
  const azureBlob = azureUrl ? { accountUrl: azureUrl, container: env.AZURE_PHOTO_CONTAINER?.trim() || 'photos' } : null;

  const hopsRaw = env.TRUST_PROXY_HOPS?.trim() || '0';
  const trustProxyHops = Number(hopsRaw);
  if (!/^\d+$/.test(hopsRaw) || !Number.isSafeInteger(trustProxyHops)) throw new Error('TRUST_PROXY_HOPS negatif olmayan tamsayı olmalı');

  const fdRaw = env.FRONT_DOOR_ID?.trim() ?? '';
  const fd = fdRaw === '' ? null : frontDoorIdSchema.safeParse(fdRaw.toLowerCase());
  if (fd && !fd.success) throw new Error('FRONT_DOOR_ID GUID olmalı (Front Door profilinin frontDoorId değeri)');

  const databaseUrl = env.DATABASE_URL?.trim() || (prod ? '' : DEFAULT_DATABASE_URL);
  if (!databaseUrl) throw new Error('DATABASE_URL üretimde zorunlu');
  if (payEncKey.equals(DEV_ONLY_PAY_ENC_KEY) && !isLocalDbUrl(databaseUrl)) {
    throw new Error('Geliştirme şifreleme anahtarı yalnız yerel veritabanıyla kullanılabilir; PAY_ENC_KEY verin');
  }

  return {
    env: mode,
    devLoginAllowed: rawMode === 'development' || rawMode === 'test',
    databaseUrl,
    payEncKey,
    publicUrl: (env.PUBLIC_URL?.trim() || 'http://localhost:5380').replace(/\/+$/, ''),
    cookieSecure: env.COOKIE_SECURE === '1',
    entra: given === 3 ? e : null,
    photoStore,
    azureBlob,
    dataDir: resolve(repoRoot, env.DATA_DIR?.trim() || 'data'),
    dataDirPersistent: Boolean(env.DATA_DIR?.trim()) && isAbsolute(env.DATA_DIR!.trim()),
    trustProxyHops,
    webDistDir: env.WEB_DIST_DIR?.trim() ? resolve(repoRoot, env.WEB_DIST_DIR.trim()) : null,
    frontDoorId: fd ? fd.data : null,
  };
}
