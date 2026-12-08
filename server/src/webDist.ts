// Üretimde derlenmiş web (web/dist) API ile aynı sunucudan, aynı güvenlik başlıklarıyla (CSP, no-store) sunulur.
// Yalnız WEB_DIST_DIR verildiğinde açılır (kapsayıcı imajı verir); geliştirmede Vite 5380'de ayrı çalışır.
// Dosyalar açılışta belleğe okunur ve yalnız tam yol eşleşmesiyle verilir: diske istekten türetilen yolla erişilmez.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve, sep } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { STATIC_IMMUTABLE } from './security.ts';

declare module 'fastify' {
  interface FastifyContextConfig {
    /** Statik web dosyası rotası: oturum yüklenmez (içerik herkese açık giriş sayfası paketidir). */
    webStatic?: boolean;
  }
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

export interface WebFile { body: Buffer; type: string }

/** Klasördeki dosyalar → `/yol` anahtarlı tablo. index.html yoksa ya da tanınmayan uzantı varsa açılışta hata. */
export function loadWebDist(dir: string): Map<string, WebFile> {
  const root = resolve(dir);
  const files = new Map<string, WebFile>();
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      const type = TYPES[extname(name).toLowerCase()];
      const rel = relative(root, p).split(sep).join('/');
      // Bilinçli: bilinmeyen tür yanlış Content-Type ile sunulmaz, açılış durur (yeni varlık türü bu listeye eklenir).
      if (!type) throw new Error(`WEB_DIST_DIR: tanınmayan dosya türü (${rel}); server/src/webDist.ts TYPES listesine ekleyin`);
      files.set('/' + rel, { body: readFileSync(p), type });
    }
  };
  try {
    walk(root);
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('WEB_DIST_DIR')) throw e;
    throw new Error('WEB_DIST_DIR okunamadı');
  }
  if (!files.has('/index.html')) throw new Error('WEB_DIST_DIR içinde index.html yok');
  return files;
}

/**
 * GET (ve HEAD) `/*`: tam eşleşen dosya; uzantısız yol (istemci rotası: /sema, /yonetim/…) → index.html.
 * `/api` altı her zaman JSON 404 (API rotaları önce eşleşir; bilinmeyen uç SPA sayfası dönmez).
 * Hız sınırı yok (bellekten sunulur, DB'ye dokunmaz; aynı NAT arkasındaki hastane kullanıcıları /api kovasını tüketmesin).
 * Vite'ın karma adlı `/assets/*` dosyaları bir yıl önbelleğe alınabilir; index.html ve diğer her şey no-store.
 */
export function registerWebDist(app: FastifyInstance, dir: string): void {
  const files = loadWebDist(dir);
  const index = files.get('/index.html')!;
  app.get('/*', { config: { webStatic: true, rateLimit: false } }, async (req, reply) => {
    let path: string;
    try {
      path = decodeURIComponent((req.url ?? '/').split('?')[0]!);
    } catch {
      return reply.code(400).send({ error: 'bad_request' });
    }
    if (path === '/api' || path.startsWith('/api/')) return reply.code(404).send({ error: 'not_found' });
    const f = path === '/' ? index : files.get(path);
    if (f) {
      if (f !== index && path.startsWith('/assets/')) reply.header('cache-control', STATIC_IMMUTABLE);
      return reply.type(f.type).send(f.body);
    }
    const last = path.slice(path.lastIndexOf('/') + 1);
    if (last.includes('.')) return reply.code(404).send({ error: 'not_found' });
    return reply.type(index.type).send(index.body);
  });
}
