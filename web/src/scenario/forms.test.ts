import { applyOps } from '@os/domain';
import { describe, expect, it } from 'vitest';
import { smallOrg } from '../chart/testFixtures.ts';
import { blankPerson, blankUnit, defaultsFor, validatePerson, validateUnit, type PersonForm } from './forms.ts';

const filled = (over: Partial<PersonForm> = {}): PersonForm => ({
  ...blankPerson('2026-12-08'),
  firstName: 'Deniz',
  lastName: 'Yalçın',
  title: 'Uzman',
  employeeNo: 'S-900',
  departmentId: 'd1',
  unitId: 'u1',
  managerId: 'p2',
  payrollHospitalId: 'h1',
  amount: '45.000,00',
  ...over,
});

describe('validatePerson: senaryoya kişi ekleme formu', () => {
  it('geçerli form addPerson gövdesi üretir; tutar kuruş, efor kadro hastanesine %100', () => {
    const s = smallOrg();
    const r = validatePerson(filled(), s, s, 'new-id');
    expect(r.errors).toEqual({});
    expect(r.body).not.toBeNull();
    const p = r.body!.kind === 'addPerson' ? r.body!.person : null;
    expect(p).toMatchObject({ id: 'new-id', payAmount: 4_500_000, unitId: 'u1', managerId: 'p2', active: true, hasPhoto: false, specialCase: null });
    expect(p!.effort).toEqual([{ hospitalId: 'h1', bp: 10000 }]);
    expect(applyOps(s, [{ id: 'o', createdAt: '', createdBy: '', body: r.body! }]).results[0]!.ok).toBe(true);
  });
  it('zorunlu alanlar ve tutar biçimi', () => {
    const s = smallOrg();
    const r = validatePerson(filled({ firstName: ' ', employeeNo: '', amount: '12,345' }), s, s, 'x');
    expect(r.body).toBeNull();
    expect(r.errors).toMatchObject({ firstName: 'person.err.required', employeeNo: 'person.err.required', amount: 'person.err.amount' });
  });
  it('etkin kişide kullanılan sicil reddedilir; ayrılmış çalışanın sicili Excel ile yeniden işe alma iletisi verir', () => {
    const s = smallOrg();
    const active = s.people.find((p) => p.active)!;
    expect(validatePerson(filled({ employeeNo: active.employeeNo }), s, s, 'x').errors.employeeNo).toBe('person.err.employeeNoDup');
    const left = s.people.find((p) => !p.active)!;
    expect(validatePerson(filled({ employeeNo: ` ${left.employeeNo} ` }), s, s, 'x').errors.employeeNo).toBe('opErr.employeeNoTaken');
  });
  it('birim seçilen departmanda değilse birimsiz sayılır; özel durum doluysa saklanır', () => {
    const s = smallOrg();
    const r = validatePerson(filled({ departmentId: 'd2', unitId: 'u1', managerId: '', specialCase: ' Yarı zamanlı ' }), s, s, 'x');
    const p = r.body!.kind === 'addPerson' ? r.body!.person : null;
    expect(p!.unitId).toBeNull();
    expect(p!.managerId).toBeNull();
    expect(p!.specialCase).toBe('Yarı zamanlı');
  });
  it('geçersiz tarih', () => {
    const s = smallOrg();
    expect(validatePerson(filled({ startDate: '2026-02-30' }), s, s, 'x').errors.startDate).toBe('person.err.date');
  });
});

describe('defaultsFor: seçili düğümden ön doldurma', () => {
  it('birim seçiliyse departman, birim ve yönetici (birim sorumlusu)', () => {
    expect(defaultsFor(smallOrg(), 'unit:u2')).toEqual({ departmentId: 'd1', unitId: 'u2', managerId: 'p4', payrollHospitalId: 'h1' });
  });
  it('kişi seçiliyse onun altına', () => {
    expect(defaultsFor(smallOrg(), 'per:p7')).toEqual({ departmentId: 'd2', unitId: 'u3', managerId: 'p7', payrollHospitalId: 'h1' });
  });
  it('departman seçiliyse birimsiz, yönetici departman müdürü; seçim yoksa ilk departman', () => {
    expect(defaultsFor(smallOrg(), 'dep:d2')).toEqual({ departmentId: 'd2', unitId: '', managerId: 'p6', payrollHospitalId: 'h2' });
    expect(defaultsFor(smallOrg(), null).departmentId).toBe('d1');
  });
});

describe('validateUnit: birim / departman ekleme', () => {
  it('birim: addUnit gövdesi; aynı departmanda aynı ad (büyük/küçük harf duyarsız) reddedilir', () => {
    const s = smallOrg();
    const ok = validateUnit({ ...blankUnit(), kind: 'unit', name: 'Raporlama', departmentId: 'd1', headPersonId: 'p3' }, s, 'nu', '#000000');
    expect(ok.body).toEqual({ kind: 'addUnit', unit: { id: 'nu', departmentId: 'd1', name: 'Raporlama', description: '', headPersonId: 'p3' } });
    const dup = validateUnit({ ...blankUnit(), kind: 'unit', name: 'muhasebe', departmentId: 'd1' }, s, 'nu', '#000000');
    expect(dup.errors.name).toBe('unit.err.nameDup');
  });
  it('departman: addDepartment gövdesi verilen aksanla; aynı ad reddedilir', () => {
    const s = smallOrg();
    const ok = validateUnit({ ...blankUnit(), kind: 'department', name: 'Hukuk', description: 'Sözleşmeler' }, s, 'nd', '#4b45a6');
    expect(ok.body).toEqual({ kind: 'addDepartment', department: { id: 'nd', name: 'Hukuk', description: 'Sözleşmeler', accent: '#4b45a6', headPersonId: null } });
    expect(validateUnit({ ...blankUnit(), kind: 'department', name: 'FİNANS' }, s, 'nd', '#4b45a6').errors.name).toBe('unit.err.deptDup');
  });
  it('ad zorunlu; birimde departman zorunlu', () => {
    const r = validateUnit({ ...blankUnit(), kind: 'unit', name: '', departmentId: '' }, smallOrg(), 'nu', '#000000');
    expect(r.errors).toMatchObject({ name: 'person.err.required', departmentId: 'person.err.required' });
  });
});

// Final fix wave F-A2: senaryo formları sunucunun (domain) alan sınırlarını önceden söyler; sunucu zaten reddeder.
describe('senaryo formları: sunucuyla aynı alan sınırları (F-A2)', () => {
  it('kişi: ad/unvan 200, sicil 50, ücret tavanı 1 milyar ₺', () => {
    const s = smallOrg();
    const r = validatePerson(filled({ firstName: 'a'.repeat(201), title: 'u'.repeat(201), employeeNo: 'S'.repeat(51), amount: '1.000.000.000,01' }), s, s, 'x');
    expect(r.body).toBeNull();
    expect(r.errors).toMatchObject({ firstName: 'person.err.tooLong', title: 'person.err.tooLong', employeeNo: 'person.err.tooLong', amount: 'person.err.amountMax' });
    const ok = validatePerson(filled({ firstName: 'a'.repeat(200), employeeNo: 'S'.repeat(50), amount: '1.000.000.000,00' }), s, s, 'y');
    expect(ok.errors).toEqual({});
  });
  it('birim / departman: ad 200, açıklama 2000', () => {
    const s = smallOrg();
    const r = validateUnit({ ...blankUnit(), kind: 'department', name: 'd'.repeat(201), description: 'x'.repeat(2001) }, s, 'nd', '');
    expect(r.body).toBeNull();
    expect(r.errors).toMatchObject({ name: 'person.err.tooLong', description: 'entity.err.descriptionLong' });
    expect(validateUnit({ ...blankUnit(), kind: 'department', name: 'd'.repeat(200), description: 'x'.repeat(2000) }, s, 'nd', '').errors).toEqual({});
  });
});
