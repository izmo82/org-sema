// Elle dağıtım görünüm modeli (2026-12-22).
import { describe, expect, it } from 'vitest';
import type { AnnualCost } from '@os/cost';
import type { CostMap, EffortShare, Hospital, OrgState, Person, ScenarioOp } from '@os/domain';
import { describeOps } from '../scenario/model.ts';
import { distributionCells, hasActiveManualSplit, setSplitText, splitForm, splitStatus, toSplit } from './manualSplit.ts';

const ac = (annual: number): AnnualCost => ({ months: null, annual, monthlyAvg: Math.round(annual / 12) });
const costsOf = (o: Record<string, number>): CostMap => new Map(Object.entries(o).map(([k, v]) => [k, ac(v)]));
const person = (id: string, effort: [string, number][], rdBp = 0): Person => ({
  id, employeeNo: id, firstName: 'Ad', lastName: id, title: '', payType: 'net', payAmount: 1, sgkIncentive: false, specialCase: null,
  departmentId: 'd', unitId: null, managerId: null, payrollHospitalId: 'D', startDate: null, hasPhoto: false, active: true,
  effort: effort.map(([hospitalId, bp]) => ({ hospitalId, bp })), rdBp,
});
function org(rule?: EffortShare[], people: Person[] = []): OrgState {
  const hospitals: Hospital[] = ['D', 'A', 'B', 'C', 'E', 'R'].map((id, i) => ({ id, code: id, name: `H${id}`, isDistributor: id === 'D', sortOrder: i }));
  hospitals[5]!.isRd = true;
  if (rule) hospitals[0]!.manualSplit = rule;
  return { version: 1, rootName: 'X', hospitals, departments: [{ id: 'd', name: 'BT', description: '', accent: '', headPersonId: null }], units: [], people };
}
// p: dışarı A 40 / B 30 / C 20 / E 10 (toplam 100000), q: ARGE %20
const PEOPLE = [person('p', [['A', 4000], ['B', 3000], ['C', 2000], ['E', 1000]]), person('q', [['D', 8000]], 2000)];
const COSTS = costsOf({ p: 100_000, q: 50_000 });

describe('distributionCells', () => {
  it('dağıtıcı başına hücre: dağıtılan (ARGE dahil), ARGE, ilk üç pay büyükten küçüğe ve kalan sayısı', () => {
    const [c, ...rest] = distributionCells(org(undefined, PEOPLE), COSTS);
    expect(rest).toEqual([]);
    expect(c!.hospital.id).toBe('D');
    expect(c!.distributed).toBe(110_000);
    expect(c!.rd).toBe(10_000);
    expect(c!.top.map((x) => [x.hospital.id, x.bp])).toEqual([['A', 4000], ['B', 3000], ['C', 2000]]);
    expect(c!.more).toBe(1);
    expect(c!.manual).toBe(false);
  });

  it('kural etkinken paylar kurala uyar ve manual true', () => {
    const [c] = distributionCells(org([{ hospitalId: 'E', bp: 7000 }, { hospitalId: 'A', bp: 3000 }], PEOPLE), COSTS);
    expect(c!.top.map((x) => [x.hospital.id, x.bp])).toEqual([['E', 7000], ['A', 3000]]);
    expect(c!.more).toBe(0);
    expect(c!.manual).toBe(true);
    expect(c!.distributed).toBe(110_000);
  });

  it('dağıtıcı yoksa boş; hasActiveManualSplit', () => {
    const s = org();
    s.hospitals[0]!.isDistributor = false;
    expect(distributionCells(s, COSTS)).toEqual([]);
    expect(hasActiveManualSplit(org())).toBe(false);
    expect(hasActiveManualSplit(org([{ hospitalId: 'A', bp: 10000 }]))).toBe(true);
  });
});

describe('splitForm', () => {
  it('kuralsız başlangıç: otomatik paylar, hedefler dağıtıcı dışı bütün hastaneler (hastane sırası)', () => {
    const rows = splitForm(org(undefined, PEOPLE), COSTS, 'D');
    expect(rows.map((r) => r.hospital.id)).toEqual(['A', 'B', 'C', 'E', 'R']);
    expect(rows.map((r) => r.bp)).toEqual([4000, 3000, 2000, 1000, 0]);
    expect(rows.map((r) => r.text)).toEqual(['40', '30', '20', '10', '0']);
    expect(rows.map((r) => r.annual)).toEqual([40_000, 30_000, 20_000, 10_000, 0]);
    expect(splitStatus(rows)).toEqual({ sumBp: 10000, diffBp: 0, valid: true });
  });

  it('kurallı başlangıç: kuraldan', () => {
    const rows = splitForm(org([{ hospitalId: 'C', bp: 3333 }, { hospitalId: 'B', bp: 6667 }], PEOPLE), COSTS, 'D');
    expect(rows.map((r) => r.bp)).toEqual([0, 6667, 3333, 0, 0]);
    expect(rows.find((r) => r.hospital.id === 'C')!.text).toBe('33,33');
  });

  it('dağıtılan yoksa başlangıç hepsi 0 (geçersiz, kaydedilemez)', () => {
    const rows = splitForm(org(), COSTS, 'D');
    expect(splitStatus(rows)).toEqual({ sumBp: 0, diffBp: -10000, valid: false });
  });

  it('setSplitText: Türkçe iki ondalık; geçersiz metin bp null ve valid false; eksik/fazla', () => {
    let rows = splitForm(org(undefined, PEOPLE), COSTS, 'D');
    rows = setSplitText(rows, 'A', '33,33');
    expect(rows[0]!.bp).toBe(3333);
    expect(splitStatus(rows)).toEqual({ sumBp: 9333, diffBp: -667, valid: false });
    rows = setSplitText(rows, 'B', '36,67');
    expect(splitStatus(rows)).toEqual({ sumBp: 10000, diffBp: 0, valid: true });
    expect(toSplit(rows)).toEqual([{ hospitalId: 'A', bp: 3333 }, { hospitalId: 'B', bp: 3667 }, { hospitalId: 'C', bp: 2000 }, { hospitalId: 'E', bp: 1000 }]);
    rows = setSplitText(rows, 'R', 'abc');
    expect(rows[4]!.bp).toBeNull();
    expect(splitStatus(rows).valid).toBe(false);
    rows = setSplitText(rows, 'R', '5');
    expect(splitStatus(rows)).toEqual({ sumBp: 10500, diffBp: 500, valid: false });
  });
});

describe('değişiklik listesi', () => {
  it('kural ve otomatiğe dönüş metinleri', () => {
    const op = (id: string, split: EffortShare[] | null): ScenarioOp => ({ id, createdAt: '2026-12-22T10:00:00Z', createdBy: 'u', body: { kind: 'setManualSplit', hospitalId: 'D', split } });
    const rows = describeOps(org(), [op('o1', [{ hospitalId: 'A', bp: 10000 }]), op('o2', null)]);
    expect(rows.map((r) => r.text)).toEqual(['Manuel dağıtım: HD', 'Otomatik dağıtıma dönüldü: HD']);
  });
});
