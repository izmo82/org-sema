import { describe, expect, it } from 'vitest';
import { costPeople, rdAnnualOf, summarize } from '@os/domain';
import type { PayrollParams } from '@os/cost';
import { nodeCardData } from './cardData.ts';
import { layoutChart } from './layout.ts';
import { istanbulYear, pickPayrollParams } from './payrollYear.ts';
import { foldTr, personMatcher, searchPeople } from './search.ts';
import { departmentTones } from './tones.ts';
import { largeOrg, smallOrg } from './testFixtures.ts';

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

describe('nodeCardData', () => {
  it('departman, birim ve kök kartındaki rakamlar summarize çıktısıyla birebir aynı', () => {
    for (const s of [smallOrg(), largeOrg()]) {
      const costs = costPeople(s, P);
      const summary = summarize(s, costs);
      const { nodes } = layoutChart(s, { collapsed: new Set(), detail: 'people' });
      let checked = 0;
      for (const n of nodes) {
        const card = nodeCardData(n, s, summary, costs);
        expect(card).not.toBeNull();
        if (card!.kind === 'person') {
          const c = costs.get(n.refId!)!;
          expect(card!.annual).toBe(c.annual);
          expect(card!.monthlyAvg).toBe(c.monthlyAvg);
          continue;
        }
        const r = card!.kind === 'root' ? summary.total
          : card!.kind === 'department' ? summary.byDepartment.get(n.refId!)! : summary.byUnit.get(n.refId!)!;
        expect(card!.headcount).toBe(r.headcount);
        expect(card!.annual).toBe(r.annual);
        expect(card!.monthlyAvg).toBe(r.monthlyAvg);
        expect(card!.served.map((x) => [x.hospitalId, x.share, x.annual])).toEqual(r.servedHospitals.map((x) => [x.hospitalId, x.share, x.annual]));
        checked++;
      }
      expect(checked).toBe(1 + s.departments.length + s.units.length);
    }
  });

  it('departman kartı: açıklama, sorumlu, birim sayısı, hastane adları; payların toplamı %100', () => {
    const s = smallOrg();
    const costs = costPeople(s, P);
    const card = nodeCardData({ kind: 'department', refId: 'd1' }, s, summarize(s, costs), costs)!;
    expect(card.kind).toBe('department');
    if (card.kind !== 'department') return;
    expect(card.name).toBe('Finans');
    expect(card.description).toBe('Mali işler');
    expect(card.head).toEqual({ name: 'Şükrü Çağlar', title: 'Departman Müdürü' });
    expect(card.unitCount).toBe(2);
    expect(card.served[0]!.name).toBe('Merkez Hastanesi');
    const d2 = nodeCardData({ kind: 'department', refId: 'd2' }, s, summarize(s, costs), costs)!;
    if (d2.kind === 'person') throw new Error();
    expect(d2.served.reduce((a, x) => a + x.share, 0)).toBe(10000);
    expect(d2.served.map((x) => x.code)).toEqual(['MRK', 'KZY']); // h1: p7 + %60 p8 > h2: p6 + %40 p8
  });

  it('0 kişilik departman: kişi sayısı 0, maliyet 0, hastane yok', () => {
    const s = smallOrg();
    const costs = costPeople(s, P);
    const card = nodeCardData({ kind: 'department', refId: 'd3' }, s, summarize(s, costs), costs)!;
    if (card.kind === 'person') throw new Error();
    expect(card.headcount).toBe(0);
    expect(card.annual).toBe(0);
    expect(card.monthlyAvg).toBe(0);
    expect(card.served).toEqual([]);
    expect(card.head).toBeNull();
  });

  it('kişi kartı: görev, kadro hastanesi, efor, özel durum (maliyet yaklaşık), kap dışı yönetici', () => {
    const s = smallOrg();
    const costs = costPeople(s, P);
    const sum = summarize(s, costs);
    const p8 = nodeCardData({ kind: 'person', refId: 'p8' }, s, sum, costs)!;
    if (p8.kind !== 'person') throw new Error();
    expect(p8.payrollHospital).toBe('Kuzey Tıp Merkezi');
    expect(p8.effort.map((e) => [e.code, e.bp])).toEqual([['MRK', 6000], ['KZY', 4000]]);
    expect(p8.manager).toEqual({ name: 'Ad P7', outside: false });
    expect(p8.approximate).toBe(false);
    expect(p8.unitName).toBe('Lojistik');
    expect(p8.departmentName).toBe('Operasyon');
    const p3 = nodeCardData({ kind: 'person', refId: 'p3' }, s, sum, costs)!;
    if (p3.kind !== 'person') throw new Error();
    expect(p3.specialCase).toBe('Yarı zamanlı');
    expect(p3.approximate).toBe(true);
    const p9 = nodeCardData({ kind: 'person', refId: 'p9' }, s, sum, costs)!;
    if (p9.kind !== 'person') throw new Error();
    expect(p9.manager).toEqual({ name: 'Ad P7', outside: true });
  });

  it('"maliyet yaklaşık" yalnız net/brüt girilen özel durumlu kişide (yarı zamanlı, stajyer); SGDP ve doğrudan maliyet kesin', () => {
    const base = smallOrg();
    const s = {
      ...base,
      people: base.people.map((p) => {
        if (p.id === 'p9') return { ...p, specialCase: 'Dış kaynak' }; // direct
        if (p.id === 'p5') return { ...p, payType: 'sgdp' as const, specialCase: 'Emekli (SGDP)' };
        if (p.id === 'p4') return { ...p, specialCase: 'Stajyer' }; // gross
        return p;
      }),
    };
    const costs = costPeople(s, P);
    const sum = summarize(s, costs);
    const approx = (id: string) => {
      const c = nodeCardData({ kind: 'person', refId: id }, s, sum, costs)!;
      if (c.kind !== 'person') throw new Error();
      return c.approximate;
    };
    expect(approx('p3')).toBe(true); // net + Yarı zamanlı
    expect(approx('p4')).toBe(true); // gross + Stajyer
    expect(approx('p9')).toBe(false); // direct + özel durum
    expect(approx('p5')).toBe(false); // sgdp + özel durum
    expect(approx('p1')).toBe(false); // özel durum yok
  });

  it('bordro parametresi yokken maliyetler null, kişi sayısı yine doğru', () => {
    const s = smallOrg();
    const d1 = nodeCardData({ kind: 'department', refId: 'd1' }, s, null, null)!;
    if (d1.kind === 'person') throw new Error();
    expect(d1.headcount).toBe(6);
    expect(d1.annual).toBeNull();
    expect(d1.monthlyAvg).toBeNull();
    expect(d1.served).toEqual([]);
    const root = nodeCardData({ kind: 'root', refId: null }, s, null, null)!;
    if (root.kind === 'person') throw new Error();
    expect(root.headcount).toBe(9);
    const p1 = nodeCardData({ kind: 'person', refId: 'p1' }, s, null, null)!;
    if (p1.kind !== 'person') throw new Error();
    expect(p1.annual).toBeNull();
  });

  it('kişi kartı rdBp 0 iken ARGE satırı yok, 4000 iken var', () => {
    const base = smallOrg();
    const s = { ...base, people: base.people.map((p) => (p.id === 'p2' ? { ...p, rdBp: 4000 } : p)) };
    const costs = costPeople(s, P);
    const sum = summarize(s, costs);
    const p1 = nodeCardData({ kind: 'person', refId: 'p1' }, s, sum, costs)!;
    if (p1.kind !== 'person') throw new Error();
    expect(p1.rd).toBeNull();
    const p2 = nodeCardData({ kind: 'person', refId: 'p2' }, s, sum, costs)!;
    if (p2.kind !== 'person') throw new Error();
    expect(p2.rd).toEqual({ bp: 4000, annual: rdAnnualOf(costs.get('p2')!.annual, 4000) });
    // maliyet görünmeyen yerde ARGE maliyeti de yok; oran yine görünür
    const bare = nodeCardData({ kind: 'person', refId: 'p2' }, s, null, null)!;
    if (bare.kind !== 'person') throw new Error();
    expect(bare.rd).toEqual({ bp: 4000, annual: null });
    expect(bare.annual).toBeNull();
  });

  it('ARGE yedek yolu (özet yok): maliyeti sıfırlanan kişi kişi-yıla girmez; özet yoluyla aynı', () => {
    const base = smallOrg();
    const rd: Record<string, number> = { p2: 4000, p3: 2500 };
    const s = { ...base, people: base.people.map((p) => (rd[p.id] ? { ...p, rdBp: rd[p.id]!, ...(p.id === 'p3' ? { costZeroed: true } : {}) } : p)) };
    const u1 = nodeCardData({ kind: 'unit', refId: 'u1' }, s, null, null)!;
    if (u1.kind === 'person') throw new Error();
    expect(u1.rdBp).toBe(4000);
    const costs = costPeople(s, P);
    const withSum = nodeCardData({ kind: 'unit', refId: 'u1' }, s, summarize(s, costs), costs)!;
    if (withSum.kind === 'person') throw new Error();
    expect(withSum.rdBp).toBe(4000);
  });

  it('grup kartı ARGE kişi-yıl ve maliyet', () => {
    const base = smallOrg();
    const rd: Record<string, number> = { p2: 4000, p3: 2500, p8: 6500 };
    const s = { ...base, people: base.people.map((p) => (rd[p.id] ? { ...p, rdBp: rd[p.id]! } : p)) };
    const costs = costPeople(s, P);
    const sum = summarize(s, costs);
    const u1 = nodeCardData({ kind: 'unit', refId: 'u1' }, s, sum, costs)!;
    if (u1.kind === 'person') throw new Error();
    expect(u1.rdBp).toBe(6500);
    expect(u1.rdAnnual).toBe(sum.byUnit.get('u1')!.rdAnnual);
    expect(u1.rdAnnual).toBe(rdAnnualOf(costs.get('p2')!.annual, 4000) + rdAnnualOf(costs.get('p3')!.annual, 2500));
    const d2 = nodeCardData({ kind: 'department', refId: 'd2' }, s, sum, costs)!;
    if (d2.kind === 'person') throw new Error();
    expect(d2.rdBp).toBe(6500);
    expect(d2.rdAnnual).toBe(sum.byDepartment.get('d2')!.rdAnnual);
    const root = nodeCardData({ kind: 'root', refId: null }, s, sum, costs)!;
    if (root.kind === 'person') throw new Error();
    expect(root.rdBp).toBe(13000);
    expect(root.rdAnnual).toBe(sum.total.rdAnnual);
    // ARGE'siz grup: 0
    const u2 = nodeCardData({ kind: 'unit', refId: 'u2' }, s, sum, costs)!;
    if (u2.kind === 'person') throw new Error();
    expect(u2.rdBp).toBe(0);
    expect(u2.rdAnnual).toBe(0);
    // bordro parametresi yok: kişi-yıl görünür, ARGE maliyeti null; maliyet kartı değerleri değişmez
    const bare = nodeCardData({ kind: 'unit', refId: 'u1' }, s, null, null)!;
    if (bare.kind === 'person') throw new Error();
    expect(bare.rdBp).toBe(6500);
    expect(bare.rdAnnual).toBeNull();
    expect(bare.annual).toBeNull();
  });

  it('bilinmeyen kayıt → null', () => {
    expect(nodeCardData({ kind: 'unit', refId: 'yok' }, smallOrg(), null, null)).toBeNull();
  });
});

describe('payroll yılı', () => {
  it('İstanbul saatine göre yıl', () => {
    expect(istanbulYear(new Date('2026-12-31T20:59:00Z'))).toBe(2026);
    expect(istanbulYear(new Date('2026-12-31T21:30:00Z'))).toBe(2027);
  });
  const row = (year: number) => ({ year, params: { ...P, year } });
  it('bu yılın parametresi; yoksa bu yıldan önceki en son yıl; yoksa null', () => {
    const now = new Date('2026-06-01T12:00:00Z');
    expect(pickPayrollParams([row(2025), row(2026), row(2027)], now)!.year).toBe(2026);
    expect(pickPayrollParams([row(2027), row(2024), row(2025)], now)!.year).toBe(2025);
    expect(pickPayrollParams([row(2027)], now)).toBeNull();
    expect(pickPayrollParams([], now)).toBeNull();
  });
});

describe('arama', () => {
  it('Türkçe harfler katlanır', () => {
    expect(foldTr('ŞÜKRÜ Çağlar')).toBe('sukru caglar');
    expect(foldTr('IŞIK İlker')).toBe('isik ilker');
    expect(foldTr('  Ömer  ')).toBe('omer');
  });
  it('ad, soyad, görev ve sicilde arar; boş sorgu eşleştirici vermez', () => {
    const s = smallOrg();
    const p1 = s.people.find((p) => p.id === 'p1')!;
    expect(personMatcher('sukru')!(p1)).toBe(true);
    expect(personMatcher('çağ')!(p1)).toBe(true);
    expect(personMatcher('müdür')!(p1)).toBe(true);
    expect(personMatcher('S-p1')!(p1)).toBe(true);
    expect(personMatcher('xyz')!(p1)).toBe(false);
    expect(personMatcher('   ')).toBeUndefined();
  });
  it('sonuçlar: yalnız aktif, ad başı eşleşen önce, sınırlı', () => {
    const s = smallOrg();
    expect(searchPeople(s, 'ad', 3)).toHaveLength(3);
    expect(searchPeople(s, 'p10', 10)).toHaveLength(0); // ayrılmış
    const r = searchPeople(s, 'çağlar', 10);
    expect(r[0]!.id).toBe('p1');
  });
});

describe('departmentTones', () => {
  it('aksan rengine en yakın boş ton; her departman ayrı ton', () => {
    const tones = departmentTones([
      { id: 'a', accent: '#2f6fb0' }, { id: 'b', accent: '#2e8b6a' }, { id: 'c', accent: '#1f5fa8' }, { id: 'd', accent: '' },
    ]);
    expect(tones.get('a')).toBe(2);
    expect(tones.get('b')).toBe(1);
    expect(tones.get('c')).not.toBe(2);
    expect(new Set(tones.values()).size).toBe(4);
    expect(tones.get('d')).toBeGreaterThanOrEqual(1);
  });
  it('8den fazla departmanda tonlar döner', () => {
    const deps = Array.from({ length: 10 }, (_, i) => ({ id: `d${i}`, accent: '' }));
    const t = departmentTones(deps);
    expect([...t.values()]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 1, 2]);
  });
});
