import { describe, expect, it } from 'vitest';
import { smallOrg } from '../chart/testFixtures.ts';
import { blankPerson, type PersonForm } from '../scenario/forms.ts';
import {
  editFormOf, exportFileName, hireBody, hireGap, istanbulDay, leaveEffects, leaveProblem, personPatch, photoProblem, PHOTO_MAX_BYTES, retentionLine,
} from './personForm.ts';

describe('personPatch: canlı kişi düzeltmesi (ad, soyad, unvan, işe başlama, özel durum)', () => {
  it('yalnız değişen alanlar, kırpılmış; değişiklik yoksa gövde null', () => {
    const p = smallOrg().people.find((x) => x.id === 'p1')!;
    const f = editFormOf(p);
    expect(f).toEqual({ firstName: 'Şükrü', lastName: 'Çağlar', title: 'Departman Müdürü', startDate: '2024-01-15', specialCase: '' });
    expect(personPatch(f, p)).toEqual({ patch: null, errors: {} });
    expect(personPatch({ ...f, title: ' Genel Müdür ', firstName: 'Şükrü ' }, p)).toEqual({ patch: { title: 'Genel Müdür' }, errors: {} });
  });
  it('özel durum boşsa null, doluysa metin; boşaltılması da değişikliktir', () => {
    const s = smallOrg();
    const p3 = s.people.find((x) => x.id === 'p3')!;
    expect(personPatch({ ...editFormOf(p3), specialCase: '  ' }, p3).patch).toEqual({ specialCase: null });
    const p1 = s.people.find((x) => x.id === 'p1')!;
    expect(personPatch({ ...editFormOf(p1), specialCase: 'Stajyer' }, p1).patch).toEqual({ specialCase: 'Stajyer' });
  });
  it('zorunlu ad/soyad, geçerli tarih, en çok 200 karakter (sunucu Zod sınırı)', () => {
    const p = smallOrg().people[0]!;
    const r = personPatch({ ...editFormOf(p), firstName: ' ', startDate: '2026-02-30', title: 'x'.repeat(201) }, p);
    expect(r.patch).toBeNull();
    expect(r.errors).toEqual({ firstName: 'person.err.required', startDate: 'person.err.date', title: 'person.err.tooLong' });
  });
});

describe('hireBody: canlıda yeni işe giriş (POST /api/people gövdesi)', () => {
  const filled = (over: Partial<PersonForm> = {}): PersonForm => ({
    ...blankPerson('2026-12-08'),
    firstName: 'Deniz', lastName: 'Yalçın', title: 'Uzman', employeeNo: 'S-900', departmentId: 'd1', unitId: 'u1',
    managerId: 'p2', payrollHospitalId: 'h1', amount: '45.000,00', ...over,
  });
  it('sunucu şemasının alanları: tutar kuruş, efor yok (sunucu kadro hastanesine %100 verir), hasPhoto/active yok', () => {
    const s = smallOrg();
    const r = hireBody(filled({ specialCase: ' Yarı zamanlı ' }), s, 'yeni-id');
    expect(r.errors).toEqual({});
    expect(r.body).toEqual({
      id: 'yeni-id', employeeNo: 'S-900', firstName: 'Deniz', lastName: 'Yalçın', title: 'Uzman', payType: 'net',
      payAmount: 4_500_000, sgkIncentive: false, specialCase: 'Yarı zamanlı', departmentId: 'd1', unitId: 'u1',
      managerId: 'p2', payrollHospitalId: 'h1', startDate: '2026-12-08',
    });
  });
  it('canlıdaki etkin sicil yinelenemez; ayrılmış çalışanın sicili Excel ile yeniden işe alma iletisi', () => {
    const s = smallOrg();
    expect(hireBody(filled({ employeeNo: 'S-p3' }), s, 'x').errors.employeeNo).toBe('person.err.employeeNoLive');
    expect(hireBody(filled({ employeeNo: 'S-p10' }), s, 'x').errors.employeeNo).toBe('opErr.employeeNoTaken');
  });
  it('doğrudan maliyette SGK teşviki gönderilmez; sicil en çok 50 karakter', () => {
    const s = smallOrg();
    expect(hireBody(filled({ payType: 'direct', sgk: true }), s, 'x').body?.sgkIncentive).toBe(false);
    expect(hireBody(filled({ employeeNo: 'S'.repeat(51) }), s, 'x').errors.employeeNo).toBe('person.err.tooLong');
  });
});

describe('işten ayrılış', () => {
  it('varsayılan ayrılış günü İstanbul saatine göre bugün', () => {
    expect(istanbulDay(new Date('2026-12-07T22:30:00Z'))).toBe('2026-12-08');
    expect(istanbulDay(new Date('2026-12-07T20:59:00Z'))).toBe('2026-12-07');
  });
  it('tarih geçerli olmalı ve işe başlamadan önce olamaz', () => {
    expect(leaveProblem('2026-12-08', '2024-01-15')).toBeNull();
    expect(leaveProblem('2024-01-15', '2024-01-15')).toBeNull();
    expect(leaveProblem('2024-01-14', '2024-01-15')).toBe('leave.err.beforeStart');
    expect(leaveProblem('2026-13-01', '2024-01-15')).toBe('person.err.date');
  });
  it('sonuçlar: ekip yöneticiye geçer, sorumlu olduğu birim/departman sorumlusuz kalır', () => {
    const s = smallOrg();
    expect(leaveEffects(s, 'p2')).toEqual({ reports: 1, managerName: 'Şükrü Çağlar', headOf: ['Muhasebe'] });
    expect(leaveEffects(s, 'p1')).toEqual({ reports: 1, managerName: null, headOf: ['Finans'] });
    expect(leaveEffects(s, 'p3')).toEqual({ reports: 0, managerName: 'Ad P2', headOf: [] });
  });
  it('saklama kuralı ayarlardan: kapalıysa silinmez, açıksa gün sayısıyla', () => {
    expect(retentionLine(null)).toEqual({ key: 'leave.retentionOff' });
    expect(retentionLine(365)).toEqual({ key: 'leave.retentionOn', days: 365 });
    expect(retentionLine(undefined)).toEqual({ key: 'leave.retentionUnknown' });
  });
});

describe('KVKK m.11 dosya adı ve fotoğraf denetimi', () => {
  it('dosya adında ad yok: sicil + tarih, yalnız güvenli ASCII', () => {
    expect(exportFileName('S-104', '2026-12-08')).toBe('kvkk-S-104-2026-12-08.json');
    expect(exportFileName('Ö/12 3', '2026-12-08')).toBe('kvkk-_12_3-2026-12-08.json');
  });
  it('yalnız JPEG, PNG, WebP; en çok 3 MB; boş dosya reddedilir', () => {
    expect(PHOTO_MAX_BYTES).toBe(3 * 1024 * 1024);
    expect(photoProblem({ type: 'image/png', size: 1000 })).toBeNull();
    expect(photoProblem({ type: 'image/webp', size: 1000 })).toBeNull();
    expect(photoProblem({ type: 'image/jpeg', size: PHOTO_MAX_BYTES })).toBeNull();
    expect(photoProblem({ type: 'image/gif', size: 1000 })).toBe('photo.err.type');
    expect(photoProblem({ type: 'image/png', size: PHOTO_MAX_BYTES + 1 })).toBe('photo.err.size');
    expect(photoProblem({ type: 'image/png', size: 0 })).toBe('photo.err.empty');
  });
});

describe('hireGap: yapı eksikken işe giriş formu (fix round 2 Z4)', () => {
  it('yapı tamsa engel yok', () => {
    expect(hireGap(smallOrg())).toBeNull();
  });
  // fix round 3 M2: neden metni gerçek engeli söyler (round 2'deki ortak 'hire.gap.noUnits' yerine departman / departman+hastane);
  // yollar ve gönderim kapalılığı değişmedi
  it('departman yoksa: departman gerektiği söylenir; senaryo ve içe aktarma yolu, gönderim kapalı', () => {
    const s = { ...smallOrg(), departments: [], units: [] };
    expect(hireGap(s)).toEqual({ reason: 'hire.gap.noDepartment', blocking: true, routes: ['scenario', 'import'] });
  });
  it('boş kuruluş: departman ve hastane gerektiği söylenir; hastane ekleme yolu da sunulur', () => {
    const s = { ...smallOrg(), departments: [], units: [], hospitals: [] };
    expect(hireGap(s)).toEqual({ reason: 'hire.gap.noDepartmentHospital', blocking: true, routes: ['scenario', 'import', 'addHospital'] });
  });
  it('departman var, birim yok: neden ve yollar görünür ama kişi birimsiz eklenebilir (sunucu unitId null kabul eder)', () => {
    const s = { ...smallOrg(), units: [] };
    expect(hireGap(s)).toEqual({ reason: 'hire.gap.unitOptional', blocking: false, routes: ['scenario', 'import'] });
  });
  it('departman var, hastane yok: kadro hastanesi gerekir', () => {
    const s = { ...smallOrg(), hospitals: [] };
    expect(hireGap(s)).toEqual({ reason: 'hire.gap.noHospital', blocking: true, routes: ['addHospital', 'import'] });
  });
});

describe('hireGap metin seçimi (fix round 3 M2): her durumda gerçek engel', () => {
  const base = smallOrg();
  const keyOf = (o: Partial<typeof base>) => hireGap({ ...base, ...o })?.reason ?? null;
  it('departman / hastane / ikisi / yalnız birim / hiçbiri', () => {
    expect(keyOf({ departments: [], units: [] })).toBe('hire.gap.noDepartment');
    expect(keyOf({ hospitals: [] })).toBe('hire.gap.noHospital');
    expect(keyOf({ departments: [], units: [], hospitals: [] })).toBe('hire.gap.noDepartmentHospital');
    expect(keyOf({ units: [] })).toBe('hire.gap.unitOptional');
    expect(keyOf({})).toBeNull();
  });
});

// Final fix wave F-A3: üst sınır bugün + 366 gün (sunucuyla aynı); alt sınır işe başlama (mevcut).
describe('leaveProblem: üst sınır (F-A3)', () => {
  it('bugün + 366 kabul, + 367 reddedilir', () => {
    expect(leaveProblem('2027-12-10', '2024-01-15', '2026-12-09')).toBeNull();
    expect(leaveProblem('2027-12-11', '2024-01-15', '2026-12-09')).toBe('leave.err.tooFar');
  });
});

describe('işe başlama tarihi bilinmeyebilir (kullanıcı kararı 2026-12-09)', () => {
  it('tarihsiz kişinin formu boş tarihle açılır; boş bırakmak değişiklik değildir', () => {
    const p = { ...smallOrg().people[0]!, startDate: null };
    const f = editFormOf(p);
    expect(f.startDate).toBe('');
    expect(personPatch(f, p)).toEqual({ patch: null, errors: {} });
  });
  it('tarihi silmek null yazar; tarih girmek tarihi yazar', () => {
    const p = smallOrg().people.find((x) => x.id === 'p1')!;
    expect(personPatch({ ...editFormOf(p), startDate: '' }, p).patch).toEqual({ startDate: null });
    const q = { ...p, startDate: null };
    expect(personPatch({ ...editFormOf(q), startDate: '2021-05-03' }, q).patch).toEqual({ startDate: '2021-05-03' });
  });
  it('tarihsiz kişide ayrılış yalnız gelecek sınırına bakar', () => {
    expect(leaveProblem('2000-01-01', null, '2026-12-09')).toBeNull();
    expect(leaveProblem('2028-12-09', null, '2026-12-09')).toBe('leave.err.tooFar');
  });
});
