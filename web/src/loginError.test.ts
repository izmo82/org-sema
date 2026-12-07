import { describe, expect, it } from 'vitest';
import { t } from './i18n/tr.ts';
import { devEmailError, loginErrorKey, microsoftAvailable } from './loginError.ts';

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

describe('Microsoft düğmesi', () => {
  it('Entra yapılandırılmamışsa (hata=entra_yok) birincil değil', () => {
    expect(microsoftAvailable('entra_yok')).toBe(false);
    expect(microsoftAvailable(null)).toBe(true);
    expect(microsoftAvailable('giris')).toBe(true);
    expect(microsoftAvailable('yetkisiz')).toBe(true);
  });
});

describe('geliştirme girişi e-posta denetimi (gönderince)', () => {
  it('boş ya da biçimsiz e-postada ileti anahtarı', () => {
    expect(devEmailError('')).toBe('login.devEmailInvalid');
    expect(devEmailError('   ')).toBe('login.devEmailInvalid');
    expect(devEmailError('ab')).toBe('login.devEmailInvalid');
    expect(devEmailError('kisi@')).toBe('login.devEmailInvalid');
    expect(devEmailError('kisi @ornek.local')).toBe('login.devEmailInvalid');
    expect(t('login.devEmailInvalid')).toBe('Geçerli bir e-posta adresi yazın.');
  });
  it('geçerli e-postada null (boşluklar kırpılır)', () => {
    expect(devEmailError('kisi@ornek.local')).toBeNull();
    expect(devEmailError('  kisi@ornek.local ')).toBeNull();
  });
});
