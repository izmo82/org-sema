import type { AnnualCost } from '@os/cost';
import { allocate, inAllocationScope, isUndistributable, type CostMap, type OrgState, type Person } from '@os/domain';
import { describe, expect, it } from 'vitest';
import { buildAllocationView, defaultSources, sanitizeScope, sourceOptions, sourcesLabel, unitOptions } from './model.ts';

const ac = (annual: number): AnnualCost => ({ months: null, annual, monthlyAvg: Math.round(annual / 12) });

/** Kişi: kadro A, efor verilen paylar (boş = efor girilmemiş). */
function person(id: string, departmentId: string, unitId: string | null, effort: [string, number][], over: Partial<Person> = {}): Person {
  return {
    id, employeeNo: `S-${id}`, firstName: id, lastName: 'Test', title: 'Uzman', payType: 'net', payAmount: 1, sgkIncentive: false,
    specialCase: null, departmentId, unitId, managerId: null, payrollHospitalId: 'A', startDate: '2024-01-01', hasPhoto: false,
    active: true, effort: effort.map(([hospitalId, bp]) => ({ hospitalId, bp })), rdBp: 0, ...over,
  };
}

/**
 * Hastaneler sıra: B, A (dağıtıcı), C, D (dağıtıcı), E. Departmanlar ik, bt (bu sırayla). Birimler: bt-ağ, bt-yazılım, ik-bordro.
 * Kaynak A:
 *   bt / birimsiz: x  A 50 / B 30 / C 20   (1000)  → kalan 500, B 300, C 200
 *   bt / ağ:      y  A 0? yok → B 100            (400)   → B 400
 *   bt / yazılım: z  A 100 (varsayılan)          (250)   → dağıtılamayan
 *   ik / bordro:  w  C 60 / E 40                 (500)   → C 300, E 200
 *   ik / birimsiz: v efor boş                    (90)    → dağıtılamayan
 *   bt / ağ:      q  pasif (maliyet yok)
 *   kadro B:      r  B 50 / A 50                 (999)   → kapsam dışı
 */
function org(): { s: OrgState; costs: CostMap } {
  const s: OrgState = {
    version: 1,
    rootName: 'Grup',
    hospitals: [
      { id: 'B', code: 'B', name: 'Batı', isDistributor: false, sortOrder: 0 },
      { id: 'A', code: 'A', name: 'Genel', isDistributor: true, sortOrder: 1 },
      { id: 'C', code: 'C', name: 'Merkez', isDistributor: false, sortOrder: 2 },
      { id: 'D', code: 'D', name: 'Destek', isDistributor: true, sortOrder: 3 },
      { id: 'E', code: 'E', name: 'Doğu', isDistributor: false, sortOrder: 4 },
    ],
    departments: [
      { id: 'ik', name: 'İnsan Kaynakları', description: '', accent: '#000', headPersonId: null },
      { id: 'bt', name: 'Bilgi Teknolojileri', description: '', accent: '#000', headPersonId: null },
    ],
    units: [
      { id: 'bt-yaz', departmentId: 'bt', name: 'Yazılım', description: '', headPersonId: null },
      { id: 'bt-ag', departmentId: 'bt', name: 'Ağ', description: '', headPersonId: null },
      { id: 'ik-bordro', departmentId: 'ik', name: 'Bordro', description: '', headPersonId: null },
    ],
    people: [
      person('x', 'bt', null, [['A', 5000], ['B', 3000], ['C', 2000]]),
      person('y', 'bt', 'bt-ag', [['B', 10000]]),
      person('z', 'bt', 'bt-yaz', [['A', 10000]]),
      person('w', 'ik', 'ik-bordro', [['C', 6000], ['E', 4000]]),
      person('v', 'ik', null, []),
      person('q', 'bt', 'bt-ag', [['B', 10000]], { active: false }),
      person('r', 'bt', 'bt-ag', [['B', 5000], ['A', 5000]], { payrollHospitalId: 'B' }),
    ],
  };
  const costs: CostMap = new Map([['x', 1000], ['y', 400], ['z', 250], ['w', 500], ['v', 90], ['r', 999]].map(([k, v]) => [k as string, ac(v as number)]));
  return { s, costs };
}

const ALL = { departmentId: null, unitId: null };

describe('buildAllocationView: özdeşlik ve toplamlar', () => {
  const { s, costs } = org();
  const v = buildAllocationView(s, costs, 'A', ALL)!;

  it('kaynak toplam = kaynakta kalan + dağıtılamayan + dağıtılan (Σ satır); allocate ile aynı sayılar', () => {
    const a = allocate(s, costs, 'A');
    expect(v.total).toBe(a.total);
    expect(v.retained).toBe(a.retained);
    expect(v.undistributable).toBe(a.undistributable);
    expect(v.distributed).toBe(a.rows.reduce((n, r) => n + r.annual, 0));
    expect(v.total).toBe(v.retained + v.undistributable + v.distributed);
    expect([v.total, v.retained, v.undistributable, v.distributed]).toEqual([2240, 500, 340, 1400]);
  });

  it('toplamlar satırı: sütun toplamları Σ departman = Σ birim satırı; son sütun = dağıtılan', () => {
    const cols = v.targets.map((_, i) => v.departments.reduce((n, d) => n + d.byTarget[i]!, 0));
    expect(v.columnTotals).toEqual(cols);
    expect(v.columnTotals.reduce((a, b) => a + b, 0)).toBe(v.distributed);
    for (const d of v.departments) {
      expect(d.total).toBe(d.byTarget.reduce((a, b) => a + b, 0));
      v.targets.forEach((_, i) => expect(d.byTarget[i]).toBe(d.lines.reduce((n, l) => n + l.byTarget[i]!, 0)));
      for (const l of d.lines) expect(l.total).toBe(l.byTarget.reduce((a, b) => a + b, 0));
    }
  });
});

describe('buildAllocationView: gruplama ve sıralama', () => {
  const { s, costs } = org();
  const v = buildAllocationView(s, costs, 'A', ALL)!;

  it('sütunlar: kaynak dışındaki bütün hastaneler hastane sırasıyla (Excel ile aynı); payı olmayan sütun 0', () => {
    expect(v.source.id).toBe('A');
    expect(v.targets.map((h) => h.id)).toEqual(['B', 'C', 'D', 'E']);
    expect(v.columnTotals).toEqual([700, 500, 0, 200]);
  });

  it('satırlar departman sırasıyla, içinde birimsizler önce sonra birim sırası; dağıtımı olmayan grup gizli ve sayılır', () => {
    expect(v.departments.map((d) => [d.departmentId, d.name])).toEqual([['ik', 'İnsan Kaynakları'], ['bt', 'Bilgi Teknolojileri']]);
    expect(v.departments[0]!.lines.map((l) => [l.unitId, l.name])).toEqual([['ik-bordro', 'Bordro']]);
    expect(v.departments[1]!.lines.map((l) => [l.unitId, l.name])).toEqual([[null, null], ['bt-ag', 'Ağ']]);
    expect(v.departments[1]!.lines[0]!.byTarget).toEqual([300, 200, 0, 0]);
    expect(v.departments[1]!.lines[1]!.byTarget).toEqual([400, 0, 0, 0]);
    // ik/birimsiz (v: efor yok) ve bt/yazılım (z: yalnız kaynakta) kapsamda ama dağıtımı yok
    expect(v.hiddenGroups).toBe(2);
  });

  // Fix 1 (D6): başlık "tutara göre azalan" idi; sıra artık hastane sırası. Bu kurgu iki sırada aynı olduğu için iddialar
  // değişmedi; sıranın tutardan bağımsız olduğunu aşağıdaki yeni test sınar.
  it('akış şeritleri: yalnız payı olan hedefler, hastane sırasıyla; paylar kaynak toplamına göre', () => {
    expect(v.flows.map((f) => [f.hospital.id, f.annual])).toEqual([['B', 700], ['C', 500], ['E', 200]]);
    const all = [...v.flows.map((f) => f.shareBp), v.shares.retained, v.shares.undistributable];
    expect(all.reduce((a, b) => a + b, 0)).toBe(10000);
    expect(v.flows.map((f) => f.shareBp)).toEqual([3125, 2232, 893]);
    expect(v.shares.distributed).toBe(3125 + 2232 + 893);
    // kaynak çubuğundaki yer: öncekilerin payları toplamı
    expect(v.flows.map((f) => f.offsetBp)).toEqual([0, 3125, 5357]);
  });

  it('eşit tutarda hastane sırası', () => {
    const t = org();
    const p = t.s.people.find((x) => x.id === 'w')!;
    t.s.people[t.s.people.indexOf(p)] = { ...p, effort: [{ hospitalId: 'E', bp: 5000 }, { hospitalId: 'C', bp: 5000 }] };
    const people = [...t.s.people.filter((x) => x.id === 'w')];
    const vv = buildAllocationView({ ...t.s, people }, t.costs, 'A', ALL)!;
    expect(vv.flows.map((f) => f.hospital.id)).toEqual(['C', 'E']);
  });

  it('akış sırası tutardan bağımsız: hastane sırası (matris sütunları ve Excel ile aynı)', () => {
    const t = org();
    const y = t.s.people.find((x) => x.id === 'y')!;
    // y'nin payı E'ye: E (200 + 400) en büyük olur, sıra yine B, C, E
    t.s.people[t.s.people.indexOf(y)] = { ...y, effort: [{ hospitalId: 'E', bp: 10000 }] };
    const vv = buildAllocationView(t.s, t.costs, 'A', ALL)!;
    expect(vv.flows.map((f) => [f.hospital.id, f.annual])).toEqual([['B', 300], ['C', 500], ['E', 600]]);
    expect(vv.flows.map((f) => f.offsetBp)).toEqual([0, vv.flows[0]!.shareBp, vv.flows[0]!.shareBp + vv.flows[1]!.shareBp]);
  });

  it('kişi sayıları alan modelinin kuralından (isUndistributable, inAllocationScope)', () => {
    const n = s.people.filter((p) => inAllocationScope(p, costs, 'A')).length;
    const u = s.people.filter((p) => inAllocationScope(p, costs, 'A') && isUndistributable(p, 'A')).length;
    expect(v.people).toEqual({ inScope: n, undistributable: u });
  });

  it('kişi sayıları: kapsamdaki maliyetli kişiler ve dağıtılamayanlar', () => {
    expect(v.people).toEqual({ inScope: 5, undistributable: 2 });
  });
});

describe('buildAllocationView: kapsam', () => {
  const { s, costs } = org();

  it('departman filtresi', () => {
    const v = buildAllocationView(s, costs, 'A', { departmentId: 'ik', unitId: null })!;
    expect([v.total, v.retained, v.undistributable, v.distributed]).toEqual([590, 0, 90, 500]);
    expect(v.departments.map((d) => d.departmentId)).toEqual(['ik']);
  });

  it('birim filtresi allocate\'e gider: yalnız o birim', () => {
    const v = buildAllocationView(s, costs, 'A', { departmentId: 'bt', unitId: 'bt-ag' })!;
    expect(v.total).toBe(400);
    expect(v.departments.flatMap((d) => d.lines.map((l) => l.unitId))).toEqual(['bt-ag']);
    expect(v.hiddenGroups).toBe(0);
  });

  it('toplam 0 iken paylar 0 (bölme yok)', () => {
    const v = buildAllocationView(s, costs, 'C', ALL)!;
    expect(v.total).toBe(0);
    expect(v.flows).toEqual([]);
    expect(v.shares).toEqual({ distributed: 0, retained: 0, undistributable: 0 });
  });

  it('bilinmeyen kaynak null', () => {
    expect(buildAllocationView(s, costs, 'yok', ALL)).toBeNull();
  });

  it('sanitizeScope: bilinmeyen kimlik düşer; birim departmanda değilse düşer; yalnız birim verilirse departman birimden gelir', () => {
    expect(sanitizeScope(s, { departmentId: 'yok', unitId: null })).toEqual(ALL);
    expect(sanitizeScope(s, { departmentId: 'ik', unitId: 'bt-ag' })).toEqual({ departmentId: 'ik', unitId: null });
    expect(sanitizeScope(s, { departmentId: null, unitId: 'bt-ag' })).toEqual({ departmentId: 'bt', unitId: 'bt-ag' });
    expect(sanitizeScope(s, { departmentId: 'bt', unitId: 'yok' })).toEqual({ departmentId: 'bt', unitId: null });
  });
});

describe('seçenekler', () => {
  const { s } = org();
  it('kaynak: dağıtıcılar önce (hastane sırasıyla), sonra diğerleri; kadrodaki etkin kişi sayısı', () => {
    expect(sourceOptions(s).map((o) => [o.hospital.id, o.headcount])).toEqual([['A', 5], ['D', 0], ['B', 1], ['C', 0], ['E', 0]]);
  });
  it('birim: departman seçiliyse yalnız onun birimleri, durum sırasıyla', () => {
    expect(unitOptions(s, 'bt').map((u) => u.id)).toEqual(['bt-yaz', 'bt-ag']);
    expect(unitOptions(s, null).map((u) => u.id)).toEqual(['bt-yaz', 'bt-ag', 'ik-bordro']);
  });
});

describe('buildAllocationView: maliyeti sıfırlanan kişi (senaryoda çıkış)', () => {
  it('₺0 kişi dağıtılamayan sayılmaz, kapsama da girmez; tutarlar ve diğer sayılar değişmez', () => {
    const t = org();
    const base = buildAllocationView(t.s, t.costs, 'A', ALL)!;
    // z: kadro A, %100 kaynakta (normalde dağıtılamayan). Sıfırlanınca maliyeti 0 ve bayraklı.
    const z = t.s.people.find((p) => p.id === 'z')!;
    t.s.people[t.s.people.indexOf(z)] = { ...z, costZeroed: true };
    t.costs.set('z', ac(0));
    const v = buildAllocationView(t.s, t.costs, 'A', ALL)!;
    expect(base.people).toEqual({ inScope: 5, undistributable: 2 });
    expect(v.people).toEqual({ inScope: 4, undistributable: 1 });
    expect(v.undistributable).toBe(base.undistributable - 250);
    expect(v.total).toBe(base.total - 250);
    expect(v.retained).toBe(base.retained);
    expect(v.distributed).toBe(base.distributed);
  });
});

describe('çoklu kaynak (2026-12-14)', () => {
  const { s, costs } = org();

  it('iki kaynak: tutarlar kaynakların toplamı; sütunlar bütün hastaneler; aralarındaki pay dağıtılan', () => {
    const a = buildAllocationView(s, costs, 'A', ALL)!;
    const b = buildAllocationView(s, costs, 'B', ALL)!;
    const v = buildAllocationView(s, costs, ['A', 'B'], ALL)!;
    expect(v.sources.map((h) => h.id)).toEqual(['B', 'A']); // hastane sırası
    expect(v.source.id).toBe('B');
    expect(v.targets.map((h) => h.id)).toEqual(['B', 'A', 'C', 'D', 'E']);
    expect(v.total).toBe(a.total + b.total);
    expect(v.retained).toBe(a.retained + b.retained);
    expect(v.undistributable).toBe(a.undistributable + b.undistributable);
    expect(v.distributed).toBe(a.distributed + b.distributed);
    expect(v.total).toBe(v.retained + v.undistributable + v.distributed);
    // r (kadro B) eforunun yarısı A'da: A sütununda görünür
    expect(v.columnTotals[1]).toBe(b.columnTotals[b.targets.findIndex((h) => h.id === 'A')]);
    expect(v.people.inScope).toBe(a.people.inScope + b.people.inScope);
    expect(v.flows.reduce((n, f) => n + f.shareBp, 0) + v.shares.retained + v.shares.undistributable).toBe(10000);
  });

  it('tek elemanlı liste tek kimlikle aynı; boş ya da bilinmeyen liste null', () => {
    expect(buildAllocationView(s, costs, ['A'], ALL)).toEqual(buildAllocationView(s, costs, 'A', ALL));
    expect(buildAllocationView(s, costs, [], ALL)).toBeNull();
    expect(buildAllocationView(s, costs, ['Z'], ALL)).toBeNull();
  });

  it('varsayılan seçim: bütün dağıtıcılar; dağıtıcı yoksa ilk hastane; hastane yoksa boş', () => {
    expect(defaultSources(sourceOptions(s))).toEqual(['A', 'D']);
    const none = { ...s, hospitals: s.hospitals.map((h) => ({ ...h, isDistributor: false })) };
    expect(defaultSources(sourceOptions(none))).toEqual(['B']);
    expect(defaultSources([])).toEqual([]);
  });

  it('kaynak adı: üçe kadar adlar, fazlası sayı', () => {
    expect(sourcesLabel(['Genel'])).toBe('Genel');
    expect(sourcesLabel(['Genel', 'Batı'])).toBe('Genel ve Batı');
    expect(sourcesLabel(['Genel', 'Batı', 'Doğu'])).toBe('Genel, Batı ve Doğu');
    expect(sourcesLabel(['a', 'b', 'c', 'd'])).toBe('4 hastane');
  });
});
