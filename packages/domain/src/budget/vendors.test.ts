import { describe, expect, it } from 'vitest';
import { normName } from './match.ts';
import { resolveVendor, vendorFromOpex } from './vendors.ts';

describe('vendorFromOpex', () => {
  it('firma kuralı Diğer → metin, boş → tedarikçi, ikisi boş → null', () => {
    expect(vendorFromOpex('Turkcell', null, 'Başka', null)).toBe('Turkcell');
    expect(vendorFromOpex('Diğer', 'Küçük Firma', 'Başka', null)).toBe('Küçük Firma');
    expect(vendorFromOpex('DIĞER', ' Küçük Firma ', null, null)).toBe('Küçük Firma');
    expect(vendorFromOpex('diger', 'X', null, null)).toBe('X');
    expect(vendorFromOpex(null, null, 'Tedarikçi A', null)).toBe('Tedarikçi A');
    expect(vendorFromOpex('  ', null, 'Tedarikçi A', null)).toBe('Tedarikçi A');
    expect(vendorFromOpex('Diğer', '', 'Tedarikçi A', null)).toBe('Tedarikçi A');
    expect(vendorFromOpex(null, null, 'Diğer', 'Tedarikçi B')).toBe('Tedarikçi B');
    expect(vendorFromOpex('', null, '', null)).toBeNull();
    expect(vendorFromOpex('Diğer', null, 'Diğer', '  ')).toBeNull();
  });
});

describe('resolveVendor', () => {
  const aliases = new Map([[normName('Turkcell Iletisim Hizmetleri A.S.'), 'Turkcell']]);
  it('eşanlam', () => {
    expect(resolveVendor('Turkcell Iletisim Hizmetleri A.S.', aliases)).toBe('Turkcell');
    expect(resolveVendor('  TURKCELL İLETİŞİM HİZMETLERİ A.Ş. ', aliases)).toBe('Turkcell');
  });
  it('eşanlam yoksa kırpılmış metin; boşsa null', () => {
    expect(resolveVendor('  Vodafone ', aliases)).toBe('Vodafone');
    expect(resolveVendor('   ', aliases)).toBeNull();
    expect(resolveVendor('', aliases)).toBeNull();
    expect(resolveVendor(null, aliases)).toBeNull();
  });
});
