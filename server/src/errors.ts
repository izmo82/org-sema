/**
 * Uygulama hatası: yanıt gövdesi `{ error: code, ...extra }`. `extra` yalnız istemcinin bilmesi gereken,
 * kişisel veri ve maaş içermeyen alanlar taşır (ör. `{ revision: 3 }`).
 */
export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly extra: Record<string, unknown>;
  constructor(status: number, code: string, extra: Record<string, unknown> = {}) {
    super(code);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
  body(): Record<string, unknown> {
    return { ...this.extra, error: this.code };
  }
}

export const unauthorized = (): AppError => new AppError(401, 'unauthorized');
export const forbidden = (): AppError => new AppError(403, 'forbidden');
export const notFound = (): AppError => new AppError(404, 'not_found');

/** Fastify/eklenti 4xx hataları için sabit kodlar (ileti istemciye gönderilmez). */
export function clientErrorCode(status: number): string {
  switch (status) {
    case 401: return 'unauthorized';
    case 403: return 'forbidden';
    case 404: return 'not_found';
    case 405: return 'method_not_allowed';
    case 413: return 'payload_too_large';
    case 415: return 'unsupported_media_type';
    case 429: return 'rate_limited';
    default: return 'bad_request';
  }
}

/** İletideki tırnaklı değerleri, e-posta adreslerini ve 3+ haneli sayıları maskeler (kişisel veri / tutar sızmasın). */
export function scrub(s: string): string {
  return s
    .replace(/"[^"\n]*"/g, '"?"')
    .replace(/'[^'\n]*'/g, "'?'")
    .replace(/\(([^()\n]*)\)=\(([^()\n]*)\)/g, '(?)=(?)')
    .replace(/[^\s"'()<>@]+@[^\s"'()<>@]+/g, '?@?')
    .replace(/\d{3,}/g, '#')
    .slice(0, 500);
}

/**
 * Sunucu günlüğü için hata özeti: ad, kod, maskeli ileti ve yığın çerçeveleri.
 * pg'nin `detail`, `where`, `parameters` gibi değer taşıyan alanları ve hata nesnesinin diğer özellikleri alınmaz.
 */
export interface LoggedError {
  [key: string]: unknown;
  type: string;
  message: string;
  stack: string;
}

export function errorForLog(err: unknown): LoggedError {
  if (!(err instanceof Error)) return { type: typeof err, message: '', stack: '' };
  const e = err as Error & { code?: unknown; statusCode?: unknown };
  const frames = (e.stack ?? '').split('\n').slice(1).map((l) => l.trim()).filter((l) => l.startsWith('at ')).slice(0, 15);
  return {
    type: e.name,
    ...(typeof e.code === 'string' || typeof e.code === 'number' ? { code: e.code } : {}),
    ...(typeof e.statusCode === 'number' ? { statusCode: e.statusCode } : {}),
    message: scrub(e.message ?? ''),
    stack: frames.join('\n'), // yalnız 'at ...' çerçeveleri: ileti satırı (ilk satır) alınmaz
  };
}
