// Şema testleri için sentetik durumlar (gerçek kişi yok). Küçük örnek + tohuma benzeyen ~200 kişilik üretim.
import type { Department, Hospital, OrgState, Person, Unit } from '@os/domain';

export function person(over: Partial<Person> & Pick<Person, 'id'>): Person {
  return {
    employeeNo: `S-${over.id}`,
    firstName: 'Ad',
    lastName: over.id.toUpperCase(),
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
 * Küçük örgüt: 2 hastane, 3 departman (d3 boş), 3 birim, 9 aktif + 1 ayrılmış kişi.
 *   d1: p1 (müdür, birimsiz)
 *         u1 (sorumlu p2): p2 → p3                  p2'nin yöneticisi p1 (birim dışı → kesik)
 *         u2 (sorumlu p4): p4 → p5, p9              p9'un yöneticisi p7 (başka birim, matris → kesik)
 *   d2: p6 (müdür, birimsiz)
 *         u3 (sorumlu p7): p7 → p8                  p8 eforu h1 %60 / h2 %40
 *   d3: boş departman
 *   p10: ayrılmış (çizilmez)
 */
export function smallOrg(): OrgState {
  const hospitals: Hospital[] = [
    { id: 'h1', code: 'MRK', name: 'Merkez Hastanesi', isDistributor: false, sortOrder: 1 },
    { id: 'h2', code: 'KZY', name: 'Kuzey Tıp Merkezi', isDistributor: false, sortOrder: 2 },
  ];
  const departments: Department[] = [
    { id: 'd1', name: 'Finans', description: 'Mali işler', accent: '#2e8b6a', headPersonId: 'p1' },
    { id: 'd2', name: 'Operasyon', description: 'Saha işleri', accent: '#2f6fb0', headPersonId: 'p6' },
    { id: 'd3', name: 'Kalite', description: 'Henüz kurulmadı', accent: '', headPersonId: null },
  ];
  const units: Unit[] = [
    { id: 'u1', departmentId: 'd1', name: 'Muhasebe', description: 'Kayıtlar', headPersonId: 'p2' },
    { id: 'u2', departmentId: 'd1', name: 'Bütçe', description: '', headPersonId: 'p4' },
    { id: 'u3', departmentId: 'd2', name: 'Lojistik', description: '', headPersonId: 'p7' },
  ];
  const people: Person[] = [
    person({ id: 'p1', firstName: 'Şükrü', lastName: 'Çağlar', title: 'Departman Müdürü', departmentId: 'd1' }),
    person({ id: 'p2', departmentId: 'd1', unitId: 'u1', managerId: 'p1', title: 'Birim Yöneticisi', payAmount: 7_000_000 }),
    person({ id: 'p3', departmentId: 'd1', unitId: 'u1', managerId: 'p2', specialCase: 'Yarı zamanlı' }),
    person({ id: 'p4', departmentId: 'd1', unitId: 'u2', managerId: null, payType: 'gross', payAmount: 8_000_000 }),
    person({ id: 'p5', departmentId: 'd1', unitId: 'u2', managerId: 'p4', startDate: '2019-03-01' }),
    person({ id: 'p9', departmentId: 'd1', unitId: 'u2', managerId: 'p7', payType: 'direct', payAmount: 9_000_000 }),
    person({ id: 'p6', departmentId: 'd2', payrollHospitalId: 'h2', effort: [{ hospitalId: 'h2', bp: 10000 }] }),
    person({ id: 'p7', departmentId: 'd2', unitId: 'u3', managerId: 'p6' }),
    person({
      id: 'p8', departmentId: 'd2', unitId: 'u3', managerId: 'p7', payrollHospitalId: 'h2',
      effort: [{ hospitalId: 'h1', bp: 6000 }, { hospitalId: 'h2', bp: 4000 }],
    }),
    person({ id: 'p10', departmentId: 'd1', unitId: 'u1', managerId: 'p2', active: false }),
  ];
  return { version: 3, rootName: 'Genel Müdürlük', hospitals, departments, units, people };
}

// ---- Tohuma benzeyen büyük örgüt (deterministik) ----
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 8 departman, 23 birim, `people` aktif kişi (varsayılan 200): birimlerde en çok 3 seviye yönetici ağacı, birkaç matris
 * (başka birim yöneticisi) bağı ve yöneticisiz 12 kişilik düz bir birim (ızgara bloğu sınaması için).
 */
export function largeOrg(opts: { seed?: number; flatUnit?: number } = {}): OrgState {
  const r = mulberry32(opts.seed ?? 20261207);
  const sizes: [number, number][] = [[40, 4], [15, 2], [23, 3], [16, 2], [19, 3], [29, 3], [51, 4], [13, 2]];
  const hospitals: Hospital[] = ['GM', 'MRK', 'KZY', 'GNY'].map((code, i) => ({
    id: `h${i}`, code, name: `Hastane ${code}`, isDistributor: i === 0, sortOrder: i,
  }));
  const departments: Department[] = [];
  const units: Unit[] = [];
  const people: Person[] = [];
  const unitHeads: Person[] = [];
  let seq = 0;
  const mk = (dep: string, unit: string | null, mgr: string | null, title: string): Person => {
    const p = person({
      id: `p${++seq}`, firstName: `Ad${seq}`, lastName: `Soyad${seq}`, title, departmentId: dep, unitId: unit, managerId: mgr,
      payrollHospitalId: `h${seq % 4}`, effort: [{ hospitalId: `h${seq % 4}`, bp: 10000 }],
      payAmount: 3_000_000 + Math.floor(r() * 6_000_000),
    });
    people.push(p);
    return p;
  };
  sizes.forEach(([size, unitCount], di) => {
    const dep: Department = { id: `d${di}`, name: `Departman ${di}`, description: '', accent: '', headPersonId: null };
    departments.push(dep);
    dep.headPersonId = mk(dep.id, null, null, 'Departman Müdürü').id;
    const per = Array.from({ length: unitCount }, () => 2);
    for (let left = size - 1 - 2 * unitCount; left > 0; left--) per[Math.floor(r() * unitCount)]! += 1;
    for (let ui = 0; ui < unitCount; ui++) {
      const unit: Unit = { id: `u${di}_${ui}`, departmentId: dep.id, name: `Birim ${di}.${ui}`, description: '', headPersonId: null };
      units.push(unit);
      const head = mk(dep.id, unit.id, null, 'Birim Yöneticisi');
      unit.headPersonId = head.id;
      unitHeads.push(head);
      const members: { p: Person; lvl: number }[] = [{ p: head, lvl: 1 }];
      const flat = opts.flatUnit !== undefined && di === 6 && ui === 0;
      for (let j = 1; j < per[ui]!; j++) {
        if (flat) { members.push({ p: mk(dep.id, unit.id, null, 'Uzman'), lvl: 1 }); continue; }
        const mgrs = j <= 2 ? [members[0]!] : members.filter((m) => m.lvl < 3);
        const mgr = mgrs[Math.floor(r() * mgrs.length)]!;
        members.push({ p: mk(dep.id, unit.id, mgr.p.id, 'Uzman'), lvl: mgr.lvl + 1 });
      }
    }
  });
  // matris: 5 yaprak kişi başka birimin sorumlusuna bağlanır
  const managers = new Set(people.map((p) => p.managerId).filter(Boolean));
  const leaves = people.filter((p) => p.unitId && p.managerId && !managers.has(p.id));
  for (let i = 0; i < 5; i++) {
    const p = leaves[Math.floor(r() * leaves.length)]!;
    const other = unitHeads.filter((h) => h.unitId !== p.unitId);
    p.managerId = other[Math.floor(r() * other.length)]!.id;
  }
  return { version: 1, rootName: 'Genel Müdürlük', hospitals, departments, units, people };
}
