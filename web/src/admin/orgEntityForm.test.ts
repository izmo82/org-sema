import { describe, expect, it } from 'vitest';
import { smallOrg } from '../chart/testFixtures.ts';
import {
  ACCENTS, deptFormOf, deptPatch, hospitalFormOf, hospitalSubmit, nextSortOrder, rdHolder, searchPeople, toneImpact, unitFormOf, unitPatch,
} from './orgEntityForm.ts';

describe('deptPatch: departman düzeltmesi (ad, açıklama, aksan, sorumlu)', () => {
  it('yalnız değişen alanlar; değişiklik yoksa null', () => {
    const s = smallOrg();
    const d = s.departments[0]!;
    const f = deptFormOf(d);
    expect(f).toEqual({ name: 'Finans', description: 'Mali işler', accent: '#2e8b6a', headPersonId: 'p1' });
    expect(deptPatch(f, d, s).patch).toBeNull();
    expect(deptPatch({ ...f, description: ' Bütçe ve muhasebe ', headPersonId: '' }, d, s).patch)
      .toEqual({ description: 'Bütçe ve muhasebe', headPersonId: null });
  });
  it('ad zorunlu ve başka departmanla aynı olamaz (Türkçe büyük/küçük harf duyarsız)', () => {
    const s = smallOrg();
    const d = s.departments[0]!;
    expect(deptPatch({ ...deptFormOf(d), name: '  ' }, d, s).errors.name).toBe('person.err.required');
    expect(deptPatch({ ...deptFormOf(d), name: 'OPERASYON' }, d, s).errors.name).toBe('unit.err.deptDup');
    expect(deptPatch({ ...deptFormOf(d), name: 'finans' }, d, s).patch).toEqual({ name: 'finans' });
  });
  it('aksan yalnız paletten ya da otomatik (boş); açıklama en çok 2000', () => {
    const s = smallOrg();
    const d = s.departments[0]!;
    expect(ACCENTS).toHaveLength(8);
    expect(deptPatch({ ...deptFormOf(d), accent: ACCENTS[2]! }, d, s).patch).toEqual({ accent: ACCENTS[2] });
    expect(deptPatch({ ...deptFormOf(d), accent: '' }, d, s).patch).toEqual({ accent: '' });
    expect(deptPatch({ ...deptFormOf(d), accent: '#123456' }, d, s).errors.accent).toBe('entity.err.accent');
    expect(deptPatch({ ...deptFormOf(d), description: 'x'.repeat(2001) }, d, s).errors.description).toBe('entity.err.descriptionLong');
  });
  it('sorumlu yalnız etkin kişi', () => {
    const s = smallOrg();
    const d = s.departments[0]!;
    expect(deptPatch({ ...deptFormOf(d), headPersonId: 'p10' }, d, s).errors.headPersonId).toBe('entity.err.headInactive');
    expect(deptPatch({ ...deptFormOf(d), headPersonId: 'p6' }, d, s).patch).toEqual({ headPersonId: 'p6' });
  });
});

describe('unitPatch: birim düzeltmesi', () => {
  it('ad aynı departmanda yinelenemez; başka departmandaki aynı ad serbest', () => {
    const s = smallOrg();
    const u = s.units[0]!;
    expect(unitFormOf(u)).toEqual({ name: 'Muhasebe', description: 'Kayıtlar', headPersonId: 'p2' });
    expect(unitPatch({ ...unitFormOf(u), name: 'bütçe' }, u, s).errors.name).toBe('unit.err.nameDup');
    expect(unitPatch({ ...unitFormOf(u), name: 'Lojistik' }, u, s).patch).toEqual({ name: 'Lojistik' });
    expect(unitPatch(unitFormOf(u), u, s).patch).toBeNull();
  });
});

describe('hospitalSubmit: hastane ekle / düzenle', () => {
  it('yeni hastane: kod büyük harfe çevrilmez, kırpılır; sıra sonuncunun bir fazlası; dağıtıcı varsayılan kapalı', () => {
    const s = smallOrg();
    const f = hospitalFormOf(null);
    expect(f).toEqual({ name: '', code: '', isDistributor: false });
    const r = hospitalSubmit({ name: ' Güney Polikliniği ', code: ' GNY ', isDistributor: false }, null, s);
    expect(r).toEqual({ body: { name: 'Güney Polikliniği', code: 'GNY', isDistributor: false, sortOrder: 3 }, errors: {} });
  });
  it('kod zorunlu, en çok 20, başka hastanede yok (harf duyarsız)', () => {
    const s = smallOrg();
    expect(hospitalSubmit({ name: 'X', code: '', isDistributor: false }, null, s).errors.code).toBe('person.err.required');
    expect(hospitalSubmit({ name: 'X', code: 'mrk', isDistributor: false }, null, s).errors.code).toBe('entity.err.codeDup');
    expect(hospitalSubmit({ name: 'X', code: 'K'.repeat(21), isDistributor: false }, null, s).errors.code).toBe('entity.err.codeLong');
    expect(hospitalSubmit({ name: '', code: 'YNI', isDistributor: false }, null, s).errors.name).toBe('person.err.required');
  });
  it('düzenleme: yalnız değişenler; kendi kodu yineleme sayılmaz', () => {
    const s = smallOrg();
    const h = s.hospitals[0]!;
    expect(hospitalSubmit(hospitalFormOf(h), h, s)).toEqual({ body: null, errors: {} });
    expect(hospitalSubmit({ ...hospitalFormOf(h), name: 'Merkez', isDistributor: true }, h, s).body).toEqual({ name: 'Merkez', isDistributor: true });
  });
  it('nextSortOrder: boşsa 0, üst sınır 100000', () => {
    expect(nextSortOrder([])).toBe(0);
    expect(nextSortOrder([{ sortOrder: 4 }, { sortOrder: 9 }])).toBe(10);
    expect(nextSortOrder([{ sortOrder: 100000 }])).toBe(100000);
  });
});

describe('toneImpact: seçilen aksanın şemadaki sonucu', () => {
  it('seçilen ton departmana verilir; başka departmanın tonu değişiyorsa listelenir', () => {
    const s = smallOrg();
    const now = toneImpact(s.departments, 'd1', s.departments[0]!.accent);
    expect(now.changed).toEqual([]);
    // d2'nin aksanına en yakın ton (2) d1'e seçilince d2 başka tona geçer
    const r = toneImpact(s.departments, 'd1', ACCENTS[1]!);
    expect(r.tone).toBe(2);
    expect(r.changed.map((c) => c.name)).toContain('Operasyon');
  });
});

describe('searchPeople: sorumlu kişi arama (canlı, etkin)', () => {
  it('ad, soyad, unvan ya da sicil ile; Türkçe harf duyarsız; ayrılmış kişi yok; ada göre sıralı', () => {
    const s = smallOrg();
    expect(searchPeople(s.people, 'şükrü').map((p) => p.id)).toEqual(['p1']);
    expect(searchPeople(s.people, 'ŞÜKRÜ ÇAĞ').map((p) => p.id)).toEqual(['p1']);
    expect(searchPeople(s.people, 'S-p3').map((p) => p.id)).toEqual(['p3']);
    expect(searchPeople(s.people, 'p10')).toEqual([]);
    expect(searchPeople(s.people, '').length).toBe(9);
    expect(searchPeople(s.people, '', 3).length).toBe(3);
  });
});

describe('hospitalSubmit: ARGE hastanesi işareti (isRd)', () => {
  it('form işareti yalnız açık hastanede taşır (kapalı = alan yok); yeni hastanede kapalı', () => {
    const s = smallOrg();
    expect(hospitalFormOf(s.hospitals[0]!)).not.toHaveProperty('isRd');
    expect(hospitalFormOf({ ...s.hospitals[0]!, isRd: true })).toEqual({ name: s.hospitals[0]!.name, code: s.hospitals[0]!.code, isDistributor: false, isRd: true });
  });
  it('yeni hastane: işaret açıksa gövdede isRd true; kapalıysa gövdede yok (sunucu varsayılanı kapalı)', () => {
    const s = smallOrg();
    expect(hospitalSubmit({ name: 'Teknopark', code: 'TP', isDistributor: false, isRd: true }, null, s).body)
      .toEqual({ name: 'Teknopark', code: 'TP', isDistributor: false, sortOrder: 3, isRd: true });
    expect(hospitalSubmit({ name: 'Teknopark', code: 'TP', isDistributor: false, isRd: false }, null, s).body)
      .toEqual({ name: 'Teknopark', code: 'TP', isDistributor: false, sortOrder: 3 });
  });
  it('düzenleme: işaret değişirse gövdede (açma ve kapama); değişmezse yok', () => {
    const s = smallOrg();
    const h = s.hospitals[1]!;
    expect(hospitalSubmit({ ...hospitalFormOf(h), isRd: true }, h, s).body).toEqual({ isRd: true });
    expect(hospitalSubmit({ ...hospitalFormOf(h), isRd: false }, h, s).body).toBeNull();
    const on = { ...h, isRd: true };
    expect(hospitalSubmit(hospitalFormOf(on), on, s).body).toBeNull();
    expect(hospitalSubmit({ ...hospitalFormOf(on), isRd: false }, on, s).body).toEqual({ isRd: false });
  });
  it('rdHolder: işareti başka hastanede açık olan (açınca orada kalkar); yoksa null', () => {
    const s = smallOrg();
    const [a, b] = [s.hospitals[0]!, s.hospitals[1]!];
    expect(rdHolder(s.hospitals, a.id)).toBeNull();
    const marked = s.hospitals.map((h) => (h.id === b.id ? { ...h, isRd: true } : h));
    expect(rdHolder(marked, a.id)?.id).toBe(b.id);
    expect(rdHolder(marked, b.id)).toBeNull();
    expect(rdHolder(marked, null)?.id).toBe(b.id);
  });
});
