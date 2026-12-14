import type { PayrollParams } from '@os/cost';
import { allocate, applyOps, costPeople, summarize, zeroedCosts, type OpResult, type ScenarioOp } from '@os/domain';
import { describe, expect, it } from 'vitest';
import { smallOrg } from '../chart/testFixtures.ts';
import { buildBoard, customEffort, effortKeptPeople, groupsOpenByDefault, OPEN_LIMIT } from './board.ts';

// Sentetik bordro parametreleri (gerçek yıl değeri değil).
const P: PayrollParams = {
  year: 2099,
  minWageGross: 1_000_000,
  sgkCeilingMultiplier: 9,
  employee: { sgk: 0.14, unemployment: 0.01 },
  employer: { sgk: 0.2075, incentivePoints: 0.05, unemployment: 0.02 },
  sgdp: { employee: 0.075, employer: 0.2475 },
  stampTaxRate: 0,
  incomeTaxBrackets: [{ upTo: 10_000_000, rate: 0.15 }, { upTo: null, rate: 0.2 }],
  minWageExemption: false,
  verified: false,
  sourceNote: 'test: sentetik',
};

describe('buildBoard', () => {
  const s = smallOrg();
  const costs = costPeople(s, P);
  const board = buildBoard(s, costs, summarize(s, costs));
  it('hastane sırasıyla bir sütun; kadro = o hastanedeki etkin kişiler', () => {
    expect(board.map((c) => c.hospital.id)).toEqual(['h1', 'h2']);
    expect(board.map((c) => c.headcount)).toEqual([7, 2]);
  });
  it('gruplar departman → birim (birimsizler önce), satırlar soyada göre; ayrılmış kişi yok', () => {
    const h1 = board[0]!;
    expect(h1.departments.map((d) => [d.departmentId, d.groups.map((g) => g.key)])).toEqual([
      ['d1', ['dep:d1', 'u2', 'u1']], // Bütçe < Muhasebe
      ['d2', ['u3']],
    ]);
    expect(h1.departments[0]!.count).toBe(6);
    expect(h1.departments[0]!.groups.find((g) => g.key === 'u1')!.rows.map((r) => r.person.id)).toEqual(['p2', 'p3']);
  });
  it('başlık rakamları özetten: kadro maliyeti byPayrollHospital, efor payı maliyeti byEffortHospital', () => {
    const sum = summarize(s, costs);
    expect(board[1]!.payrollAnnual).toBe(sum.byPayrollHospital.get('h2')!.annual);
    expect(board[1]!.effortAnnual).toBe(sum.byEffortHospital.get('h2')!.annual);
    // p8: h2 kadrosunda, eforunun %60'ı h1'de → h2'nin efor payı kadro maliyetinden az
    expect(board[1]!.effortAnnual!).toBeLessThan(board[1]!.payrollAnnual!);
  });
  it('hastane ARGE payı = byEffortHospital.rdAnnual', () => {
    // p8: h2 kadrosunda, eforu h1 %60 / h2 %40, ARGE %50; p6: h2 %100, ARGE %20
    const s2 = { ...s, people: s.people.map((p) => (p.id === 'p8' ? { ...p, rdBp: 5000 } : p.id === 'p6' ? { ...p, rdBp: 2000 } : p)) };
    const c2 = costPeople(s2, P);
    const sum = summarize(s2, c2);
    const b = buildBoard(s2, c2, sum);
    expect(b[0]!.effortRdAnnual).toBe(sum.byEffortHospital.get('h1')!.rdAnnual);
    expect(b[1]!.effortRdAnnual).toBe(sum.byEffortHospital.get('h2')!.rdAnnual);
    expect(b[0]!.effortRdAnnual! + b[1]!.effortRdAnnual!).toBe(sum.total.rdAnnual);
    expect(b[0]!.effortRdAnnual!).toBeGreaterThan(0);
    // kadro maliyeti ARGE'den etkilenmez; efor payı ARGE payı kadar azalır (efor + ARGE = önceki efor payı; kullanıcı 2026-12-11)
    expect(b.map((c) => c.payrollAnnual)).toEqual(board.map((c) => c.payrollAnnual));
    expect(b.map((c) => c.effortAnnual! + c.effortRdAnnual!)).toEqual(board.map((c) => c.effortAnnual));
    // ARGE yokken 0, maliyet yokken null
    expect(board.map((c) => c.effortRdAnnual)).toEqual([0, 0]);
    expect(buildBoard(s2, null, null).map((c) => c.effortRdAnnual)).toEqual([null, null]);
  });
  it('efor payı ARGE payını içermez: ARGE hastanesinde ARGE ayrı satırda; efor + ARGE toplamı genel toplam (kullanıcı 2026-12-11)', () => {
    // h2 ARGE hastanesi; p8 (h2 kadrosu, h1 %60 / h2 %40) ARGE %50 → eforu %30 / %20
    const s3 = {
      ...s,
      hospitals: s.hospitals.map((h) => (h.id === 'h2' ? { ...h, isRd: true } : h)),
      people: s.people.map((p) => (p.id === 'p8' ? { ...p, rdBp: 5000, effort: [{ hospitalId: 'h1', bp: 3000 }, { hospitalId: 'h2', bp: 2000 }] } : p)),
    };
    const c3 = costPeople(s3, P);
    const sum = summarize(s3, c3);
    const b = buildBoard(s3, c3, sum);
    for (const c of b) expect(c.effortAnnual).toBe(sum.byEffortHospital.get(c.hospital.id)!.annual - sum.byEffortHospital.get(c.hospital.id)!.rdAnnual);
    expect(b[1]!.effortRdAnnual).toBe(sum.total.rdAnnual);
    expect(b.reduce((a, c) => a + c.effortAnnual! + c.effortRdAnnual!, 0)).toBe(sum.total.annual);
  });
  it('sıfırlanan maliyet: sıfırlanan kişi yoksa null; varsa hastane başına summarize.zeroedByHospital (efor bölüşümü), yoksa 0', () => {
    expect(board.map((c) => c.zeroedAnnual)).toEqual([null, null]);
    expect(buildBoard(s, null, null).map((c) => c.zeroedAnnual)).toEqual([null, null]);
    const s4 = { ...s, people: s.people.map((p) => (p.id === 'p3' ? { ...p, costZeroed: true } : p)) }; // p3: h1 %100
    const c4 = costPeople(s4, P);
    const sum = summarize(s4, c4, zeroedCosts(s4, P));
    const b = buildBoard(s4, c4, sum);
    expect(b[0]!.zeroedAnnual).toBe(sum.zeroedTotal);
    expect(b[0]!.zeroedAnnual!).toBeGreaterThan(0);
    expect(b[1]!.zeroedAnnual).toBe(0);
  });
  it('fatura tutarları (2026-12-14): dağıtıcı yoksa ikisi de null (satır çizilmez)', () => {
    expect(board.map((c) => [c.billableAnnual, c.incomingAnnual])).toEqual([[null, null], [null, null]]);
  });
  it('fatura edilebilir: yalnız dağıtıcıda, tek kaynak dağıtılanı; gelecek: kendisi dışında dağıtıcı varsa, dağıtıcılardan düşen', () => {
    // h2 dağıtıcı; p8 (h2 kadrosu) eforunun %60'ı h1'de → h2 bunu h1'e fatura eder
    const s5 = { ...s, hospitals: s.hospitals.map((h) => ({ ...h, isDistributor: h.id === 'h2' })) };
    const b = buildBoard(s5, costs, summarize(s5, costs));
    const out = allocate(s5, costs, 'h2').rows.reduce((n, r) => n + r.annual, 0);
    expect(out).toBeGreaterThan(0);
    expect(b[1]!.billableAnnual).toBe(out);
    expect(b[0]!.billableAnnual).toBeNull();
    expect(b[0]!.incomingAnnual).toBe(out);
    expect(b[1]!.incomingAnnual).toBeNull(); // h2'ye fatura kesebilecek başka dağıtıcı yok
    // ikisi de dağıtıcı: her biri hem keser hem alır
    const s6 = { ...s, hospitals: s.hospitals.map((h) => ({ ...h, isDistributor: true })) };
    const b6 = buildBoard(s6, costs, summarize(s6, costs));
    expect(b6[0]!.incomingAnnual).toBe(b6[1]!.billableAnnual);
    expect(b6[1]!.incomingAnnual).toBe(b6[0]!.billableAnnual);
    // maliyet yokken null
    expect(buildBoard(s5, null, null).map((c) => [c.billableAnnual, c.incomingAnnual])).toEqual([[null, null], [null, null]]);
  });
  it('maliyet yoksa rakamlar null', () => {
    const b = buildBoard(s, null, null);
    expect(b[0]!.payrollAnnual).toBeNull();
    expect(b[0]!.effortAnnual).toBeNull();
    expect(b[0]!.headcount).toBe(7);
  });
});

describe('groupsOpenByDefault', () => {
  it(`küçük sütunda gruplar açık, ${OPEN_LIMIT} kişiden kalabalıkta kapalı`, () => {
    expect(groupsOpenByDefault(8)).toBe(true);
    expect(groupsOpenByDefault(OPEN_LIMIT)).toBe(true);
    expect(groupsOpenByDefault(OPEN_LIMIT + 1)).toBe(false);
  });
});

describe('customEffort', () => {
  it('efor kadro hastanesinde %100 değilse elle girilmiştir', () => {
    const s = smallOrg();
    expect(customEffort(s.people.find((p) => p.id === 'p8')!)).toBe(true);
    expect(customEffort(s.people.find((p) => p.id === 'p3')!)).toBe(false);
  });
});

describe('effortKeptPeople', () => {
  const s = smallOrg();
  const op = (id: string, body: ScenarioOp['body']): ScenarioOp => ({ id, createdAt: '', createdBy: '', body });
  const run = (ops: ScenarioOp[]) => {
    const r = applyOps(s, ops);
    return effortKeptPeople(r.state, ops, r.results);
  };
  it('effortKept uyarılı taşımada yalnız elle eforlu kişiler', () => {
    // u3 grubu: p7 (h1, varsayılan efor) ve p8 (h2, elle efor) h1'e: yalnız p8 rozet alır
    expect([...run([op('a', { kind: 'setPayrollHospital', personIds: ['p7', 'p8'], hospitalId: 'h2' })])]).toEqual([]);
    expect([...run([op('a', { kind: 'setPayrollHospital', personIds: ['p8', 'p3'], hospitalId: 'h1' })])]).toEqual(['p8']);
  });
  it('sonradan eforu düzenlenen kişi rozeti kaybeder; başarısız işlem rozet vermez', () => {
    const ops = [
      op('a', { kind: 'setPayrollHospital', personIds: ['p8'], hospitalId: 'h1' }),
      op('b', { kind: 'setEffort', personId: 'p8', effort: [{ hospitalId: 'h1', bp: 10000 }] }),
    ];
    expect([...run(ops)]).toEqual([]);
    const results: OpResult[] = [{ opId: 'a', ok: false, error: 'inactive' }];
    expect([...effortKeptPeople(s, [ops[0]!], results)]).toEqual([]);
  });
});

describe('hospitalBarCommands (fix round 1 Z1): boş kuruluşta hastane eklenebilir', async () => {
  const { hospitalBarCommands } = await import('./board.ts');
  it('çalışan yokken yöneticide "Hastane ekle" görünür; aç/daralt gizli', () => {
    expect(hospitalBarCommands(0, true)).toEqual({ bar: true, toggle: false, addHospital: true });
    expect(hospitalBarCommands(0, false)).toEqual({ bar: false, toggle: false, addHospital: false });
  });
  it('çalışan varken önceki eylemler değişmez', () => {
    expect(hospitalBarCommands(3, false)).toEqual({ bar: true, toggle: true, addHospital: false });
    expect(hospitalBarCommands(3, true)).toEqual({ bar: true, toggle: true, addHospital: true });
  });
});

describe('hastane kadroları boş durumu (fix round 2 N2): hastane yoksa "Henüz hastane yok"', async () => {
  const { hospitalsEmptyState } = await import('./board.ts');
  it('hastane yok: yöneticide Hastane ekle + Excel içe aktarma; kullanıcıda salt okunur açıklama', () => {
    expect(hospitalsEmptyState({ hospitals: 0, isAdmin: true, canAdd: true }))
      .toEqual({ title: 'hospitals.noHospitalsTitle', body: 'hospitals.noHospitalsBodyAdmin', actions: ['addHospital', 'import'] });
    expect(hospitalsEmptyState({ hospitals: 0, isAdmin: false, canAdd: false }))
      .toEqual({ title: 'hospitals.noHospitalsTitle', body: 'hospitals.noHospitalsBodyUser', actions: [] });
  });
  it('hastane varsa boş durum yok: kişi olmasa da sütunlar (ve sütun ⋮ Hastaneyi düzenle) çizilir', () => {
    expect(hospitalsEmptyState({ hospitals: 2, isAdmin: true, canAdd: true })).toBeNull();
  });
});
