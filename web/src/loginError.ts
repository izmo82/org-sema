// Sunucu Entra başlangıcı/dönüşü tamamlanamayınca tarayıcıyı /giris?hata=<kod> adresine yönlendirir
// (server/src/routes/auth.ts: LOGIN_DENIED, LOGIN_FAILED, LOGIN_NOT_CONFIGURED). Ham kod ekrana çıkmaz.
import type { TrKey } from './i18n/tr.ts';

const LOGIN_ERRORS = new Map<string, TrKey>([
  ['yetkisiz', 'login.error.yetkisiz'],
  ['giris', 'login.error.giris'],
  ['entra_yok', 'login.error.entra_yok'],
]);

export function loginErrorKey(code: string | null): TrKey | undefined {
  return code ? LOGIN_ERRORS.get(code) : undefined;
}

/** Entra bu ortamda yapılandırılmamışsa Microsoft düğmesi birincil (bordo) gösterilmez. */
export function microsoftAvailable(code: string | null): boolean {
  return code !== 'entra_yok';
}

/** Geliştirme girişi: gönderince denetlenir (düğme hep etkin). Geçersizse ileti anahtarı. */
export function devEmailError(email: string): TrKey | null {
  return /^[^\s@]+@[^\s@]+$/.test(email.trim()) ? null : 'login.devEmailInvalid';
}
