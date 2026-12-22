// Hastane özeti matrisi elle dağıtım kuralıyla (2026-12-22, son inceleme C1): kural, kişinin eforu olmayan hedeflere de
// tutar gönderir; matris bu tutarı kaybetmemeli, sütun seçimi de o kişiyi bulmalı.
import type { AnnualCost } from '@os/cost';
import { summarize, type CostMap, type Hospital, type OrgState, type Person } from '@os/domain';
import { describe, expect, it } from 'vitest';
import { buildOverview, cellKey, matchesPick } from './overview.ts';

const ac = (annual: number): AnnualCost => ({ months: null, annual, monthlyAvg: Math.round(annual / 12) });
const person = (id: string, payroll: string, effort: [string, number][]): Person => ({
  id, employeeNo: id, firstName: 'Ad', lastName: id, title: '', payType: 'net', payAmount: 1, sgkIncentive: false, specialCase: null,
  departmentId: 'd', unitId: null, managerId: null, payrollHospitalId: payroll, startDate: null, hasPhoto: false, active: true,
  effort: effort.map(([hospitalId, bp]) => ({ hospitalId, bp })), rdBp: 0,
});
// D dağıtıcı; p: kadro D, efor D %40 / A %60; q: kadro A, efor A %100. Kural: B %75, C %25.
function org(): OrgState {
  const hospitals: Hospital[] = ['D', 'A', 'B', 'C'].map((id, i) => ({ id, code: id, name: `H${id}`, isDistributor: id === 'D', sortOrder: i }));
  hospitals[0]!.manualSplit = [{ hospitalId: 'B', bp: 7500 }, { hospitalId: 'C', bp: 2500 }];
  return {
    version: 1, rootName: 'X', hospitals, units: [],
    departments: [{ id: 'd', name: 'BT', description: '', accent: '', headPersonId: null }],
    people: [person('p', 'D', [['D', 4000], ['A', 6000]]), person('q', 'A', [['A', 10000]])],
  };
}
const COSTS: CostMap = new Map([['p', ac(100_000)], ['q', ac(50_000)]]);

describe('Hastane özeti matrisi: elle dağıtım kuralı', () => {
  it('kural etkinken sütunlar summarize ile aynı; hücreler satıra ve sütuna eşit (kuruş kaybı yok)', () => {
    const s = org();
    const sum = summarize(s, COSTS);
    const m = buildOverview(s, COSTS);
    expect([...'DABC'].map((h) => m.col.get(h)!.annual)).toEqual([40_000, 50_000, 45_000, 15_000]);
    for (const h of s.hospitals) {
      expect(m.col.get(h.id)!.annual, h.code).toBe(sum.byEffortHospital.get(h.id)?.annual ?? 0);
      const rowCells = s.hospitals.reduce((a, c) => a + (m.cells.get(cellKey(h.id, c.id))!.annual ?? 0), 0);
      expect(rowCells, h.code).toBe(m.row.get(h.id)!.annual);
      const colCells = s.hospitals.reduce((a, r) => a + (m.cells.get(cellKey(r.id, h.id))!.annual ?? 0), 0);
      expect(colCells, h.code).toBe(m.col.get(h.id)!.annual);
    }
    expect(m.cells.get(cellKey('D', 'B'))!.people).toBe(1);
  });

  it('kural hedefinin sütun ve hücre seçimi, o hedefe tutar düşen kişiyi bulur; durum verilmezse eski davranış', () => {
    const s = org();
    const p = s.people[0]!;
    expect(matchesPick(p, { kind: 'col', servedId: 'B' }, null, s)).toBe(true);
    expect(matchesPick(p, { kind: 'cell', payrollId: 'D', servedId: 'C' }, null, s)).toBe(true);
    expect(matchesPick(p, { kind: 'col', servedId: 'B' }, null)).toBe(false);
    expect(matchesPick(s.people[1]!, { kind: 'col', servedId: 'B' }, null, s)).toBe(false);
  });
});
