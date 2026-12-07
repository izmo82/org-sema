import { describe, expect, it } from 'vitest';
import { t } from './i18n/tr.ts';
import { loginErrorKey } from './loginError.ts';

describe('loginErrorKey (?hata= → Türkçe ileti)', () => {
  it('sunucunun giriş ekranına döndüğü her kodun iletisi var', () => {
    expect(loginErrorKey('yetkisiz')).toBe('login.error.yetkisiz');
    expect(loginErrorKey('giris')).toBe('login.error.giris');
    expect(loginErrorKey('entra_yok')).toBe('login.error.entra_yok');
    expect(t('login.error.entra_yok')).toBe('Microsoft ile giriş bu ortamda yapılandırılmadı. Uygulama yöneticisine başvurun.');
  });
  it('bilinmeyen ya da boş kod ileti göstermez (ham kod ekrana çıkmaz)', () => {
    expect(loginErrorKey(null)).toBeUndefined();
    expect(loginErrorKey('')).toBeUndefined();
    expect(loginErrorKey('baska')).toBeUndefined();
    expect(loginErrorKey('toString')).toBeUndefined();
  });
});
