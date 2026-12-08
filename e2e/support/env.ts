// Uçtan uca test ortamı sabitleri. Geliştirme sunucularından (4380/5380) ayrı portlar: e2e açık bir geliştirme oturumunu
// bozmaz. Veritabanı e2e'nin kendi veritabanıdır (org_sema_e2e; yapılandırma açar, koşu sonunda siler): vitest'in
// org_sema_test'iyle aynı anda koşabilir. Her spec dosyası ihtiyaç duyduğu tohumu kendisi yükler.
import { resolve } from 'node:path';

export const ROOT = resolve(import.meta.dirname, '../..');

/** Geliştirme kipindeki API (dev-login açık) ve önündeki Vite sunucusu. */
export const API_PORT = 4390;
export const WEB_PORT = 5390;
export const BASE = `http://localhost:${WEB_PORT}`;

/** Üretim kipindeki API: derlenmiş web/dist'i gerçek CSP ile sunar; giriş yalnız Entra (sahte sağlayıcıyla). */
export const PROD_PORT = 4391;
export const PROD_BASE = `http://localhost:${PROD_PORT}`;
/** Sahte Entra'nın tarayıcı adımı (yetkilendirme kodu üretir); yalnız 127.0.0.1. */
export const OIDC_HELPER_PORT = 4392;

export const DB_URL = process.env.E2E_DATABASE_URL ?? 'postgres://localhost:5432/org_sema_e2e';

/**
 * Üretim sunucusunun ücret şifreleme anahtarı (yalnız e2e; geliştirme anahtarı üretimde reddedilir). Sabit, gizli değil:
 * yalnız test veritabanındaki sentetik tohum verisini şifreler.
 */
export const PROD_PAY_KEY = Buffer.from('e2e-uretim-anahtari-yalniz-test!').toString('base64');

export const USERS = {
  admin: { email: 'gelistirme.yonetici@ornek.local', name: 'Şükrü Çağlar' },
  user: { email: 'gelistirme.kullanici@ornek.local', name: 'Gülşen Ilıcak' },
} as const;

/** Üretim sunucusunda Entra ile giren kullanıcılar (sahte kiracı, sabit oid). */
export const PROD_TENANT = '7c1d2e3f-0000-4000-8000-00000000a001';
export const PROD_USERS = {
  admin: { email: 'uretim.yonetici@ornek.local', oid: 'e2e-uretim-yonetici', name: 'Üretim Yönetici' },
  user: { email: 'uretim.kullanici@ornek.local', oid: 'e2e-uretim-kullanici', name: 'Üretim Kullanıcı' },
} as const;

export type Role = 'admin' | 'user';
