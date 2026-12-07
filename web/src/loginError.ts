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
