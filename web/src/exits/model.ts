// Çıkışı planlananlar özeti (2026-12-14): açık taslaklarda "Maliyeti sıfırla (çıkış)" ile işaretlenen kişiler.
// Saf görünüm modeli; taslaklar canlıya uygulanmış olarak (scenarioSide) gelir. Tutar kuruş tamsayı; bilinmiyorsa null.
import { hospitalOrder, type CostMap, type Department, type Hospital, type Id, type OrgState, type Person, type Unit } from '@os/domain';

/** Bir taslak: canlıya uygulanmış durumu ve sıfırlanan (çıkış) kişilerin o senaryodaki maliyeti. */
export interface ExitSource {
  id: string;
  name: string;
  raisePct: number;
  side: { state: OrgState; zeroed: CostMap | null };
}

export interface ExitScenario { id: string; name: string; raisePct: number; count: number; annual: number | null }

export interface ExitCard {
  person: Person;
  unit: Unit | null;
  hospital: Hospital | null;
  annual: number | null;
  /** Kişinin çıktığı taslaklar (liste sırasıyla). */
  scenarios: { id: string; name: string }[];
}

export interface ExitGroup { department: Department; count: number; annual: number | null; people: ExitCard[] }

export interface ExitView {
  /** Daraltılan senaryo; null: bütün taslaklar. */
  selected: ExitScenario | null;
  /** Çıkışı olan taslaklar (süzgeçten bağımsız; seçim için). */
  scenarios: ExitScenario[];
  /** live: kişinin bugünkü (canlı, artışsız) maliyeti; scenario: seçili senaryonun parametre yılı ve artışıyla. */
  basis: 'live' | 'scenario';
  count: number;
  annual: number | null;
  byHospital: { hospital: Hospital; count: number; annual: number | null }[];
  groups: ExitGroup[];
}

const collator = new Intl.Collator('tr');

/** Toplam: biri bilinmiyorsa toplam da bilinmez (eksik tutarla yanlış toplam gösterilmez). */
function sum(values: Iterable<number | null>): number | null {
  let s = 0;
  for (const v of values) {
    if (v === null) return null;
    s += v;
  }
  return s;
}

function exitsOf(src: ExitSource): Person[] {
  return src.side.state.people.filter((p) => p.active && p.costZeroed);
}

export function buildExitView(o: {
  live: OrgState;
  liveCosts: CostMap | null;
  sources: readonly ExitSource[];
  selected: string | null;
}): ExitView {
  const scenarios: ExitScenario[] = [];
  for (const src of o.sources) {
    const people = exitsOf(src);
    if (!people.length) continue;
    const z = src.side.zeroed;
    scenarios.push({
      id: src.id, name: src.name, raisePct: src.raisePct, count: people.length,
      annual: sum(people.map((p) => (z ? (z.get(p.id)?.annual ?? null) : null))),
    });
  }
  const selected = scenarios.find((s) => s.id === o.selected) ?? null;
  const used = selected ? o.sources.filter((s) => s.id === selected.id) : o.sources.filter((s) => scenarios.some((x) => x.id === s.id));

  // Kişi başına bir kart; ilk bulunduğu taslağın durumu (görev, birim, kadro) gösterilir.
  const cards = new Map<Id, ExitCard & { state: OrgState }>();
  const liveActive = new Set(o.live.people.filter((p) => p.active).map((p) => p.id));
  for (const src of used) {
    for (const p of exitsOf(src)) {
      const ref = { id: src.id, name: src.name };
      const had = cards.get(p.id);
      if (had) { had.scenarios.push(ref); continue; }
      const st = src.side.state;
      const scenarioAnnual = src.side.zeroed?.get(p.id)?.annual ?? null;
      const annual = selected || !liveActive.has(p.id)
        ? scenarioAnnual
        : (o.liveCosts?.get(p.id)?.annual ?? null);
      cards.set(p.id, {
        person: p,
        unit: p.unitId ? (st.units.find((u) => u.id === p.unitId) ?? null) : null,
        hospital: st.hospitals.find((h) => h.id === p.payrollHospitalId) ?? null,
        annual,
        scenarios: [ref],
        state: st,
      });
    }
  }

  const groupsById = new Map<Id, ExitGroup>();
  for (const c of cards.values()) {
    const dept = c.state.departments.find((d) => d.id === c.person.departmentId);
    if (!dept) continue;
    let g = groupsById.get(dept.id);
    if (!g) groupsById.set(dept.id, (g = { department: dept, count: 0, annual: 0, people: [] }));
    const { state: _s, ...card } = c;
    g.people.push(card);
  }
  const groups = [...groupsById.values()].sort((a, b) => collator.compare(a.department.name, b.department.name));
  for (const g of groups) {
    g.people.sort((a, b) => collator.compare(a.person.lastName, b.person.lastName) || collator.compare(a.person.firstName, b.person.firstName));
    g.count = g.people.length;
    g.annual = sum(g.people.map((c) => c.annual));
  }
  const all = groups.flatMap((g) => g.people);

  const order = hospitalOrder(o.live);
  const byHospitalId = new Map<Id, { hospital: Hospital; cards: ExitCard[] }>();
  for (const c of all) {
    if (!c.hospital) continue;
    const e = byHospitalId.get(c.hospital.id) ?? { hospital: c.hospital, cards: [] };
    e.cards.push(c);
    byHospitalId.set(c.hospital.id, e);
  }
  const byHospital = [...byHospitalId.values()]
    .sort((a, b) => order(a.hospital.id) - order(b.hospital.id))
    .map((e) => ({ hospital: e.hospital, count: e.cards.length, annual: sum(e.cards.map((c) => c.annual)) }));

  return {
    selected,
    scenarios,
    basis: selected ? 'scenario' : 'live',
    count: all.length,
    annual: all.length ? sum(all.map((c) => c.annual)) : 0,
    byHospital,
    groups,
  };
}
