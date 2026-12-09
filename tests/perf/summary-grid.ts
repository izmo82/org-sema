// Hastane özeti hesap süresi (elle çalıştırılır, vitest'e dahil değil):
//
//   node tests/perf/summary-grid.ts [kişi sayısı=500] [tekrar=30]
//
// Sentetik yapı: largeOrg kişileri çoğaltılarak N kişiye çıkarılır, 9 hastane, kişilerin yarısı 2-3 hastaneye dağıtılmış
// eforlu. Ölçülen, sayfanın her çizimde yaptığı hesaplar (React dışı, saf modeller):
//   ilk çizim  : maliyet (costPeople) + matris (buildOverview) + tablo satırları (gridRows) + alt satır (gridFooter)
//   tek değişiklik: senaryoya bir setEffort işlemi eklenince applyOps + aynı dört hesap (canlı taraf önbellekte kabul)
// Çıktı: medyan ve p95 (ms). Maaş/maliyet değeri yazdırılmaz. Hedef: ikisi de < 100 ms.
import { applyOps, costPeople, type Hospital, type OrgState, type Person, type ScenarioOp } from '@os/domain';
import { largeOrg } from '../../web/src/chart/testFixtures.ts';
import { DEFAULT_QUERY, gridFooter, gridRows } from '../../web/src/hospitals/effortGrid.ts';
import { buildOverview } from '../../web/src/hospitals/overview.ts';
import { TEST_PARAMS } from '../../web/src/hospitals/testParams.ts';

const N = Number(process.argv[2] ?? '500');
const RUNS = Number(process.argv[3] ?? '30');

function bigOrg(n: number): OrgState {
  const base = largeOrg();
  const hospitals: Hospital[] = Array.from({ length: 9 }, (_, i) => ({ id: `h${i}`, code: `H${i}`, name: `Hastane ${i}`, isDistributor: false, sortOrder: i }));
  const people: Person[] = [];
  for (let i = 0; people.length < n; i++) {
    const src = base.people[i % base.people.length]!;
    const k = people.length;
    const own = `h${k % 9}`;
    const effort = k % 2 === 0
      ? [{ hospitalId: own, bp: 10000 }]
      : [{ hospitalId: own, bp: 5000 }, { hospitalId: `h${(k + 1) % 9}`, bp: 3000 }, { hospitalId: `h${(k + 4) % 9}`, bp: 2000 }];
    people.push({ ...src, id: `q${k}`, managerId: null, payrollHospitalId: own, effort });
  }
  for (const d of base.departments) d.headPersonId = null;
  for (const u of base.units) u.headPersonId = null;
  return { ...base, hospitals, people };
}

function compute(s: OrgState) {
  const costs = costPeople(s, TEST_PARAMS);
  const m = buildOverview(s, costs);
  const rows = gridRows(s, costs, DEFAULT_QUERY);
  const foot = gridFooter(rows, s.hospitals);
  return m.total.people + rows.length + foot.size;
}

const stats = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return { median: s[Math.floor(s.length / 2)]!, p95: s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)]! };
};

const live = bigOrg(N);
const target = live.people[1]!;
for (let i = 0; i < 5; i++) compute(live); // ısınma

const first: number[] = [];
const change: number[] = [];
for (let i = 0; i < RUNS; i++) {
  let t = performance.now();
  compute(live);
  first.push(performance.now() - t);

  const op: ScenarioOp = {
    id: `op${i}`, createdAt: '2099-01-01T00:00:00Z', createdBy: 'perf',
    body: { kind: 'setEffort', personId: target.id, effort: [{ hospitalId: target.payrollHospitalId, bp: 6000 }, { hospitalId: 'h5', bp: 4000 }] },
  };
  t = performance.now();
  const { state } = applyOps(live, [op]);
  compute(state);
  change.push(performance.now() - t);
}

const f = stats(first);
const c = stats(change);
const fmt = (x: number) => x.toFixed(1);
console.log(`kişi: ${live.people.length}, hastane: ${live.hospitals.length}, tekrar: ${RUNS}`);
console.log(`ilk çizim hesabı   : medyan ${fmt(f.median)} ms, p95 ${fmt(f.p95)} ms`);
console.log(`tek değişiklik      : medyan ${fmt(c.median)} ms, p95 ${fmt(c.p95)} ms`);
console.log(f.p95 < 100 && c.p95 < 100 ? 'hedef (< 100 ms) tutuldu' : 'HEDEF AŞILDI (< 100 ms)');
