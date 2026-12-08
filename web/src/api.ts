// API istemcisi: aynı köken, çerezli oturum; güvenli olmayan yöntemlerde CSRF başlığı.
// Yanıt gövdeleri (maaş/maliyet içerebilir) hiçbir yerde günlüğe, URL'ye ya da tarayıcı deposuna yazılmaz.
import { hasKey, t } from './i18n/tr.ts';

export type Method = 'POST' | 'PATCH' | 'PUT' | 'DELETE';

/** Sunucunun `{ error: kod, ...ek }` yanıtı. `message` her zaman Türkçe ve değer içermez. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly extra: Record<string, unknown>;
  constructor(status: number, code: string, extra: Record<string, unknown> = {}) {
    super(errorMessage(code));
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

/** Sunucu hata kodu → Türkçe ileti; bilinmeyen kod için genel ileti (ham kod asla gösterilmez). */
export function errorMessage(code: string): string {
  const key = `err.${code}`;
  return hasKey(key) ? t(key) : t('err.generic');
}

/** Senaryo işlem hata kodu (OpError) → Türkçe ileti. */
export function opErrorMessage(code: string): string {
  const key = `opErr.${code}`;
  return hasKey(key) ? t(key) : t('opErr.generic');
}

/** Herhangi bir hatayı kullanıcıya gösterilecek metne çevirir. */
export function describeError(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  return t('err.generic');
}

let csrfToken = '';
/** Oturum yüklenince `session.tsx` ayarlar; yalnız bellekte tutulur. */
export function setCsrf(token: string): void {
  csrfToken = token;
}

export const LOGIN_PATH = '/giris';
let onUnauthorized: () => void = () => {
  if (window.location.pathname !== LOGIN_PATH) window.location.assign(LOGIN_PATH);
};
/** Oturum katmanı 401'de yapılacak işi değiştirebilir (ör. önbelleği temizleyip yönlendirme). */
export function setUnauthorizedHandler(fn: () => void): void {
  onUnauthorized = fn;
}

async function fetchOk(method: 'GET' | Method, path: string, body?: unknown, opts: { quiet401?: boolean; headers?: Record<string, string> } = {}): Promise<Response> {
  const headers: Record<string, string> = { ...opts.headers, accept: 'application/json' };
  let payload: BodyInit | undefined;
  if (method !== 'GET') {
    headers['x-csrf-token'] = csrfToken;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) {
      headers['content-type'] = 'application/json';
      payload = JSON.stringify(body);
    }
  }
  let res: Response;
  try {
    res = await fetch(path, { method, headers, body: payload, credentials: 'same-origin', cache: 'no-store' });
  } catch {
    throw new ApiError(0, 'network');
  }
  if (res.status === 401 && !opts.quiet401) onUnauthorized();
  if (!res.ok) {
    let code = 'generic';
    let extra: Record<string, unknown> = {};
    try {
      const j = (await res.json()) as { error?: unknown } & Record<string, unknown>;
      if (typeof j.error === 'string') {
        code = j.error;
        const { error: _e, ...rest } = j;
        extra = rest;
      }
    } catch { /* gövdesiz hata */ }
    throw new ApiError(res.status, code, extra);
  }
  return res;
}

async function request<T>(method: 'GET' | Method, path: string, body?: unknown, opts: { quiet401?: boolean; headers?: Record<string, string> } = {}): Promise<T> {
  const res = await fetchOk(method, path, body, opts);
  if (res.status === 204) return undefined as T;
  const type = res.headers.get('content-type') ?? '';
  return (type.includes('application/json') ? await res.json() : await res.blob()) as T;
}

export const api = {
  get<T>(path: string): Promise<T> {
    return request<T>('GET', path);
  },
  /** `headers`: ek istek başlıkları (ör. bordro parametresi sürümü `x-params-revision`). */
  send<T>(method: Method, path: string, body?: unknown, headers?: Record<string, string>): Promise<T> {
    return request<T>(method, path, body, headers ? { headers } : {});
  },
  /** Oturum yoklaması: 401 yönlendirme tetiklemez (giriş sayfası da kullanır). */
  probe<T>(path: string): Promise<T> {
    return request<T>('GET', path, undefined, { quiet401: true });
  },
  /**
   * Dosya indirme (ör. Excel): gövde Blob olarak bellekte kalır, dosya adı Content-Disposition'dan (sunucu yalnız
   * ASCII ad verir). Gövde günlüğe ya da depoya yazılmaz.
   */
  async download(path: string): Promise<{ blob: Blob; filename: string | null }> {
    const res = await fetchOk('GET', path);
    const m = /filename="?([^";]+)"?/i.exec(res.headers.get('content-disposition') ?? '');
    return { blob: await res.blob(), filename: m ? m[1]! : null };
  },
  /**
   * Sayfa kapanırken (pagehide) gönderilen gövdesiz POST (ör. içe aktarma önizlemesini iptal): keepalive, yanıt
   * beklenmez, hata yutulur (önizleme sunucuda 24 saatte zaten kapanır).
   */
  sendKeepalive(path: string): void {
    try {
      void fetch(path, { method: 'POST', headers: { accept: 'application/json', 'x-csrf-token': csrfToken }, credentials: 'same-origin', cache: 'no-store', keepalive: true }).catch(() => undefined);
    } catch { /* tarayıcı keepalive'ı reddetti */ }
  },
  /** Giriş/çıkış gibi yönlendirmesiz POST. */
  sendQuiet<T>(method: Method, path: string, body?: unknown): Promise<T> {
    return request<T>(method, path, body, { quiet401: true });
  },
};

