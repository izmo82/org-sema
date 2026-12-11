import { describe, expect, it } from 'vitest';
import { deptLabel, fromDepartments, sortedOptions, toDepartments } from './deptScopeModel.ts';

const opts = [{ id: 'b', name: 'İnsan Kaynakları' }, { id: 'a', name: 'Bilgi Teknolojileri' }, { id: 'c', name: 'Çağrı Merkezi' }];

describe('deptLabel', () => {
  it('yönetici, tüm departmanlar, seçili ve boş', () => {
    expect(deptLabel('admin', ['a'], opts)).toBe('Tüm departmanlar (yönetici)');
    expect(deptLabel('user', 'all', opts)).toBe('Tüm departmanlar');
    expect(deptLabel('user', ['b', 'a'], opts)).toBe('Bilgi Teknolojileri, İnsan Kaynakları');
    expect(deptLabel('user', ['c', 'a'], opts)).toBe('Bilgi Teknolojileri, Çağrı Merkezi');
    expect(deptLabel('user', [], opts)).toBe('Departman yok (hiçbir şey görmez)');
    expect(deptLabel('user', ['silinmis'], opts)).toBe('Departman yok (hiçbir şey görmez)');
  });
});

describe('toDepartments / fromDepartments', () => {
  it('tek, birden çok ve tümü; seçili kipte boş seçim gönderilemez', () => {
    expect(toDepartments('all', ['a'])).toBe('all');
    expect(toDepartments('some', ['a'])).toEqual(['a']);
    expect(toDepartments('some', ['a', 'b'])).toEqual(['a', 'b']);
    expect(toDepartments('some', [])).toBeNull();
  });
  it('kayıtlıdan başlangıç; artık olmayan departman düşer', () => {
    expect(fromDepartments('all', opts)).toEqual({ mode: 'all', selected: [] });
    expect(fromDepartments(['a', 'yok'], opts)).toEqual({ mode: 'some', selected: ['a'] });
  });
  it('sıralama Türkçe', () => {
    expect(sortedOptions(opts).map((o) => o.id)).toEqual(['a', 'c', 'b']);
  });
});
