import type { OrgState, Person } from './types.ts';

export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

export function makePerson(over: Partial<Person> & Pick<Person, 'id'>): Person {
  return {
    employeeNo: `S-${over.id}`,
    firstName: 'Ad',
    lastName: 'Soyad',
    title: 'Uzman',
    payType: 'net',
    payAmount: 5_000_000,
    sgkIncentive: false,
    specialCase: null,
    departmentId: 'd1',
    unitId: null,
    managerId: null,
    payrollHospitalId: 'h1',
    startDate: '2024-01-15',
    hasPhoto: false,
    active: true,
    effort: [{ hospitalId: over.payrollHospitalId ?? 'h1', bp: 10000 }],
    rdBp: 0,
    ...over,
  };
}

/**
 * Küçük örgüt: 2 hastane (h2 dağıtıcı), 2 departman, 3 birim, 8 kişi.
 *   d1: p1 (departman müdürü, birimsiz)
 *         u1 (sorumlu p2): p2 -> p3          (p1 > p2 > p3 zinciri)
 *         u2 (sorumlu p4): p4 -> p5
 *   d2: p6 (departman müdürü, birimsiz)
 *         u3 (sorumlu p7): p7 -> p8          (p8 eforu elle: h1 6000 / h2 4000)
 * Her çağrıda yeni, derin dondurulmuş bir nesne döner.
 */
export function makeOrg(): OrgState {
  return deepFreeze({
    version: 7,
    rootName: 'Genel Müdürlük',
    hospitals: [
      { id: 'h1', code: 'MRK', name: 'Merkez Hastanesi', isDistributor: false, sortOrder: 1 },
      { id: 'h2', code: 'DAG', name: 'Dağıtıcı Hastane', isDistributor: true, sortOrder: 2 },
    ],
    departments: [
      { id: 'd1', name: 'Finans', description: 'Mali işler', accent: '#2f6f9f', headPersonId: 'p1' },
      { id: 'd2', name: 'Operasyon', description: 'Saha işleri', accent: '#9f6f2f', headPersonId: 'p6' },
    ],
    units: [
      { id: 'u1', departmentId: 'd1', name: 'Muhasebe', description: '', headPersonId: 'p2' },
      { id: 'u2', departmentId: 'd1', name: 'Bütçe', description: '', headPersonId: 'p4' },
      { id: 'u3', departmentId: 'd2', name: 'Lojistik', description: '', headPersonId: 'p7' },
    ],
    people: [
      makePerson({ id: 'p1', employeeNo: '1001', departmentId: 'd1', unitId: null, managerId: null }),
      makePerson({ id: 'p2', employeeNo: '1002', departmentId: 'd1', unitId: 'u1', managerId: 'p1' }),
      makePerson({ id: 'p3', employeeNo: '1003', departmentId: 'd1', unitId: 'u1', managerId: 'p2' }),
      makePerson({ id: 'p4', employeeNo: '1004', departmentId: 'd1', unitId: 'u2', managerId: 'p1' }),
      makePerson({ id: 'p5', employeeNo: '1005', departmentId: 'd1', unitId: 'u2', managerId: 'p4' }),
      makePerson({ id: 'p6', employeeNo: '1006', departmentId: 'd2', unitId: null, managerId: null }),
      makePerson({ id: 'p7', employeeNo: '1007', departmentId: 'd2', unitId: 'u3', managerId: 'p6' }),
      makePerson({
        id: 'p8',
        employeeNo: '1008',
        departmentId: 'd2',
        unitId: 'u3',
        managerId: 'p7',
        payrollHospitalId: 'h2',
        effort: [
          { hospitalId: 'h1', bp: 6000 },
          { hospitalId: 'h2', bp: 4000 },
        ],
      }),
    ],
  });
}
