// Maliyet dağıtımı ekranının görünüm modeli (saf; birim testli). Hesap alan modelinin `allocate`'idir: ekran, Excel
// dosyası (/api/excel/allocation) ile aynı girdilerden aynı sayıları üretir. Burada yalnız gösterim için gruplanır:
//   - üst rakamlar: kaynak toplam = kaynakta kalan + dağıtılamayan + dağıtılan (Σ satır);
//   - akış şeritleri: payı olan hedefler, tutara göre azalan; pay kaynak toplamına göre baz puan (en büyük kalan,
//     kaynakta kalan ve dağıtılamayanla birlikte tam 10000);
//   - matris: departman → birim (birimsizler önce) × hedef hastaneler (kaynak dışındakilerin hepsi, hastane sırasıyla;
//     Excel'in sütunlarıyla aynı), son sütun toplam, altta toplamlar satırı. Dağıtımı olmayan gruplar gösterilmez,
//     sayısı `hiddenGroups`'ta.
// Para kuruş tamsayı; hiçbir tutar URL'ye, depoya ya da günlüğe yazılmaz.
import { allocate, splitByBp, type CostMap, type Hospital, type Id, type OrgState, type Person, type Unit } from '@os/domain';

export interface AllocationScope { departmentId: Id | null; unitId: Id | null }

export const ALL_SCOPE: AllocationScope = Object.freeze({ departmentId: null, unitId: null }) as AllocationScope;

/** Matris satırı: bir birim (ya da departmanın birimsizleri, `unitId`/`name` null). `byTarget` sütun sırasıyla. */
export interface MatrixLine { key: string; unitId: Id | null; name: string | null; byTarget: number[]; total: number }
export interface MatrixDepartment { departmentId: Id; name: string; byTarget: number[]; total: number; lines: MatrixLine[] }
/** Kaynaktan bir hedefe akış: tutar, kaynak toplamına göre pay ve kaynak çubuğundaki başlangıcı (baz puan). */
export interface Flow { hospital: Hospital; annual: number; shareBp: number; offsetBp: number }

export interface AllocationView {
  source: Hospital;
  /** Matris sütunları: kaynak dışındaki bütün hastaneler, hastane sırasıyla. */
  targets: Hospital[];
  total: number;
  retained: number;
  undistributable: number;
  /** Σ satır (hedeflere giden). */
  distributed: number;
  /** Kaynak toplamına göre baz puan; payı olan akışlarla birlikte toplam 10000 (toplam 0 iken hepsi 0). */
  shares: { distributed: number; retained: number; undistributable: number };
  flows: Flow[];
  departments: MatrixDepartment[];
  columnTotals: number[];
  /** Kapsamdaki maliyetli kişiler ve eforu girilmemiş (tamamı kaynakta) olanlar. */
  people: { inScope: number; undistributable: number };
  /** Kapsamda kişisi olan ama hedefe hiç dağıtımı olmayan departman/birim grupları (matriste gösterilmez). */
  hiddenGroups: number;
}

const groupKey = (departmentId: Id, unitId: Id | null) => `${departmentId}\u0000${unitId ?? ''}`;

/** `allocate` ile aynı kapsam: kaynak kadrosunda, maliyeti olan (etkin) ve filtreye uyan kişi. */
function inScope(p: Person, costs: CostMap, sourceId: Id, scope: AllocationScope): boolean {
  if (!costs.has(p.id) || p.payrollHospitalId !== sourceId) return false;
  if (scope.departmentId !== null && p.departmentId !== scope.departmentId) return false;
  return scope.unitId === null || p.unitId === scope.unitId;
}

/** `allocate`'in dağıtılamayan kuralı: efor yok ya da tamamı kaynakta. */
const onlySource = (p: Person, sourceId: Id) =>
  p.effort.length === 0 || (p.effort.length === 1 && p.effort[0]!.hospitalId === sourceId && p.effort[0]!.bp === 10000);

export function buildAllocationView(s: OrgState, costs: CostMap, sourceId: Id, scope: AllocationScope): AllocationView | null {
  const source = s.hospitals.find((h) => h.id === sourceId);
  if (!source) return null;
  const filter = scope.departmentId === null && scope.unitId === null
    ? undefined
    : { ...(scope.departmentId !== null ? { departmentId: scope.departmentId } : {}), ...(scope.unitId !== null ? { unitId: scope.unitId } : {}) };
  const a = allocate(s, costs, sourceId, filter);
  const targets = s.hospitals.filter((h) => h.id !== sourceId);
  const col = new Map(targets.map((h, i) => [h.id, i]));
  const zeros = () => targets.map(() => 0);

  // Satırlar allocate'ten departman → birim (birimsizler önce) → hedef sırasıyla gelir
  const deptName = new Map(s.departments.map((d) => [d.id, d.name]));
  const unitName = new Map(s.units.map((u) => [u.id, u.name]));
  const departments: MatrixDepartment[] = [];
  const lines = new Map<string, MatrixLine>();
  const columnTotals = zeros();
  let distributed = 0;
  for (const r of a.rows) {
    const i = col.get(r.targetHospitalId);
    if (i === undefined) continue;
    let d = departments.at(-1);
    if (!d || d.departmentId !== r.departmentId) {
      d = { departmentId: r.departmentId, name: deptName.get(r.departmentId) ?? '', byTarget: zeros(), total: 0, lines: [] };
      departments.push(d);
    }
    const key = groupKey(r.departmentId, r.unitId);
    let line = lines.get(key);
    if (!line) {
      line = { key, unitId: r.unitId, name: r.unitId === null ? null : unitName.get(r.unitId) ?? '', byTarget: zeros(), total: 0 };
      lines.set(key, line);
      d.lines.push(line);
    }
    line.byTarget[i]! += r.annual;
    line.total += r.annual;
    d.byTarget[i]! += r.annual;
    d.total += r.annual;
    columnTotals[i]! += r.annual;
    distributed += r.annual;
  }

  // Akışlar: payı olan hedefler, azalan tutar (eşitse hastane sırası); paylar kalan ve dağıtılamayanla birlikte
  const ordered = targets.map((h, i) => ({ hospital: h, annual: columnTotals[i]!, i })).filter((f) => f.annual > 0)
    .sort((x, y) => y.annual - x.annual || x.i - y.i);
  const bp = a.total > 0 ? splitByBp(10000, [...ordered.map((f) => f.annual), a.retained, a.undistributable]) : [];
  let offset = 0;
  const flows: Flow[] = ordered.map((f, k) => {
    const shareBp = bp[k] ?? 0;
    const out = { hospital: f.hospital, annual: f.annual, shareBp, offsetBp: offset };
    offset += shareBp;
    return out;
  });
  const n = ordered.length;
  const shares = { distributed: offset, retained: bp[n] ?? 0, undistributable: bp[n + 1] ?? 0 };

  let inScopeCount = 0;
  let undistCount = 0;
  const groups = new Set<string>();
  for (const p of s.people) {
    if (!inScope(p, costs, sourceId, scope)) continue;
    inScopeCount += 1;
    if (onlySource(p, sourceId)) undistCount += 1;
    groups.add(groupKey(p.departmentId, p.unitId));
  }
  let hiddenGroups = 0;
  for (const g of groups) if (!lines.has(g)) hiddenGroups += 1;

  return {
    source,
    targets,
    total: a.total,
    retained: a.retained,
    undistributable: a.undistributable,
    distributed,
    shares,
    flows,
    departments,
    columnTotals,
    people: { inScope: inScopeCount, undistributable: undistCount },
    hiddenGroups,
  };
}

/** Kapsamı duruma uydurur: bilinmeyen kimlik düşer; birim departmanda değilse düşer; yalnız birim varsa departmanı ondan. */
export function sanitizeScope(s: OrgState, scope: AllocationScope): AllocationScope {
  const dept = scope.departmentId !== null && s.departments.some((d) => d.id === scope.departmentId) ? scope.departmentId : null;
  const unit = scope.unitId !== null ? s.units.find((u) => u.id === scope.unitId) ?? null : null;
  if (!unit) return { departmentId: dept, unitId: null };
  if (dept === null) return { departmentId: unit.departmentId, unitId: unit.id };
  return unit.departmentId === dept ? { departmentId: dept, unitId: unit.id } : { departmentId: dept, unitId: null };
}

/** Kaynak seçici: dağıtıcılar önce (hastane sırasıyla), sonra diğerleri; kadrodaki etkin kişi sayısıyla. */
export function sourceOptions(s: OrgState): { hospital: Hospital; headcount: number }[] {
  const count = new Map<Id, number>();
  for (const p of s.people) if (p.active) count.set(p.payrollHospitalId, (count.get(p.payrollHospitalId) ?? 0) + 1);
  const all = s.hospitals.map((h) => ({ hospital: h, headcount: count.get(h.id) ?? 0 }));
  return [...all.filter((o) => o.hospital.isDistributor), ...all.filter((o) => !o.hospital.isDistributor)];
}

/** Birim seçici: departman seçiliyse yalnız onun birimleri; durum sırasıyla. */
export function unitOptions(s: OrgState, departmentId: Id | null): Unit[] {
  return departmentId === null ? s.units : s.units.filter((u) => u.departmentId === departmentId);
}
