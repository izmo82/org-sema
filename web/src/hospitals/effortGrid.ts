/**
 * Hastane özeti efor tablosu (saf): kişi satırları, hastane başına baz puan ve maliyet payı, süzgeç/sıralama, alt satır
 * toplamları ve satır taslağı doğrulaması. Varsayılan sıra Liste ve Hastaneler panosuyla aynıdır (`buildList`).
 * Taslak: yalnız dokunulan hücreler metin olarak tutulur; toplam tam 10000 olmadıkça efor üretilmez.
 */
import { effortSplit, hospitalOrder, type CostMap, type EffortShare, type Hospital, type Id, type OrgState, type Person } from '@os/domain';
import { EMPTY_FILTER } from '../filter.ts';
import { buildList } from '../listModel.ts';
import { parseEffortPercent } from './effortInput.ts';
import { matchesPick, type OverviewPick } from './overview.ts';

export type GridSortKey = 'default' | 'name' | 'unit' | 'payroll' | 'annual';

export interface GridQuery {
  text: string;
  unitId: Id | 'all' | 'none';
  payrollId: Id | 'all';
  pick: OverviewPick;
  sort: GridSortKey;
  dir: 'asc' | 'desc';
}

export const DEFAULT_QUERY: GridQuery = Object.freeze({ text: '', unitId: 'all', payrollId: 'all', pick: null, sort: 'default', dir: 'asc' });

/** Sayısal sütun (yıllık maliyet) büyükten küçüğe başlar; diğerleri A→Z. */
const FIRST_DIR: Record<Exclude<GridSortKey, 'default'>, 'asc' | 'desc'> = { name: 'asc', unit: 'asc', payroll: 'asc', annual: 'desc' };

/** Başlık tıklaması: yeni sütun ilk yönüyle; aynı sütunda ilk yön → ters yön → varsayılan sıra. Süzgeçler korunur. */
export function nextGridSort(q: GridQuery, key: Exclude<GridSortKey, 'default'>): GridQuery {
  if (q.sort !== key) return { ...q, sort: key, dir: FIRST_DIR[key] };
  if (q.dir === FIRST_DIR[key]) return { ...q, dir: FIRST_DIR[key] === 'asc' ? 'desc' : 'asc' };
  return { ...q, sort: 'default', dir: 'asc' };
}

/** Süzgeç var mı (sıralama sayılmaz). */
export function hasFilter(q: GridQuery): boolean {
  return q.text.trim() !== '' || q.unitId !== 'all' || q.payrollId !== 'all' || q.pick !== null;
}

export interface GridRow {
  person: Person;
  unitName: string | null;
  /** Eforu > 0 olan hastaneler, hastane sırasıyla. */
  bp: Map<Id, number>;
  /** Bordro parametresi yoksa null. */
  annual: number | null;
  /** Hastane başına yıllık maliyet payı; parametre yoksa boş. */
  split: Map<Id, number>;
}

const fold = (s: string) => s.toLocaleLowerCase('tr-TR');
const collator = new Intl.Collator('tr');

export function gridRows(s: OrgState, costs: CostMap | null, q: GridQuery): GridRow[] {
  const ord = hospitalOrder(s);
  const list = buildList(s, costs, EMPTY_FILTER, null);
  const needle = fold(q.text.trim());
  const rows: GridRow[] = [];
  for (const g of list.groups) {
    for (const r of g.rows) {
      const p = r.person;
      if (needle && !fold(`${p.firstName} ${p.lastName}`).includes(needle)) continue;
      if (q.unitId === 'none' ? p.unitId !== null : q.unitId !== 'all' && p.unitId !== q.unitId) continue;
      if (q.payrollId !== 'all' && p.payrollHospitalId !== q.payrollId) continue;
      if (!matchesPick(p, q.pick)) continue;
      const shares = [...p.effort].filter((e) => e.bp > 0).sort((a, b) => ord(a.hospitalId) - ord(b.hospitalId));
      const annual = r.annual;
      rows.push({
        person: p,
        unitName: g.unitName,
        bp: new Map(shares.map((e) => [e.hospitalId, e.bp])),
        annual,
        split: annual === null ? new Map() : new Map(effortSplit(s, p, annual).map((x) => [x.hospitalId, x.annual])),
      });
    }
  }
  if (q.sort === 'default') return q.dir === 'desc' ? rows.reverse() : rows;
  const index = new Map(rows.map((r, i) => [r.person.id, i]));
  const cmp: (a: GridRow, b: GridRow) => number =
    q.sort === 'name' ? (a, b) => collator.compare(a.person.lastName, b.person.lastName) || collator.compare(a.person.firstName, b.person.firstName)
      : q.sort === 'unit' ? (a, b) => collator.compare(a.unitName ?? '', b.unitName ?? '')
        : q.sort === 'payroll' ? (a, b) => ord(a.person.payrollHospitalId) - ord(b.person.payrollHospitalId)
          : (a, b) => (a.annual ?? -1) - (b.annual ?? -1);
  const sign = q.dir === 'desc' ? -1 : 1;
  return rows.sort((a, b) => sign * cmp(a, b) || index.get(a.person.id)! - index.get(b.person.id)!);
}

/** Hastane başına, verilen satırların maliyet payı toplamı; tutarı olmayan satır varsa null. */
export function gridFooter(rows: readonly GridRow[], hospitals: readonly Hospital[]): Map<Id, number | null> {
  const money = rows.every((r) => r.annual !== null);
  const out = new Map<Id, number | null>();
  for (const h of hospitals) out.set(h.id, money ? rows.reduce((a, r) => a + (r.split.get(h.id) ?? 0), 0) : null);
  return out;
}

export interface RowDraft { personId: Id; texts: ReadonlyMap<Id, string> }

export type DraftResult =
  | { effort: EffortShare[]; totalBp: 10000 }
  | { effort: null; totalBp: number | null; problem: 'total' | 'format' };

export function draftEffort(p: Person, d: RowDraft, hospitals: readonly Pick<Hospital, 'id'>[]): DraftResult {
  const current = new Map(p.effort.map((e) => [e.hospitalId, e.bp]));
  const out: EffortShare[] = [];
  let total = 0;
  let bad = false;
  for (const h of hospitals) {
    const text = d.texts.get(h.id);
    let bp = current.get(h.id) ?? 0;
    if (text !== undefined) {
      const v = text.trim() === '' ? 0 : parseEffortPercent(text);
      if (v === null) { bad = true; continue; }
      bp = v;
    }
    total += bp;
    if (bp > 0) out.push({ hospitalId: h.id, bp });
  }
  if (bad) return { effort: null, totalBp: null, problem: 'format' };
  if (total !== 10000) return { effort: null, totalBp: total, problem: 'total' };
  return { effort: out, totalBp: 10000 };
}

export function sameEffort(a: readonly EffortShare[], b: readonly EffortShare[]): boolean {
  const key = (x: readonly EffortShare[]) => x.filter((e) => e.bp > 0).map((e) => `${e.hospitalId}:${e.bp}`).sort().join(',');
  return key(a) === key(b);
}

/** Canlıya göre değişen alanlar: kadro (`'payroll'`) ve bp'si farklı hastaneler. Canlıda olmayan kişide boş. */
export function changedFields(live: Person | undefined, view: Person): Set<Id | 'payroll'> {
  const out = new Set<Id | 'payroll'>();
  if (!live) return out;
  if (live.payrollHospitalId !== view.payrollHospitalId) out.add('payroll');
  const a = new Map(live.effort.map((e) => [e.hospitalId, e.bp]));
  const b = new Map(view.effort.map((e) => [e.hospitalId, e.bp]));
  for (const h of new Set([...a.keys(), ...b.keys()])) if ((a.get(h) ?? 0) !== (b.get(h) ?? 0)) out.add(h);
  return out;
}

/**
 * Düzenleme sırasında satır sırası sabit: sorgu (süzgeç/sıralama) değişmedikçe önceki sıra korunur, artık görünmeyen
 * kişiler çıkar, yeni görünenler sona eklenir. Sorgu değişince yeni sıra.
 */
export function frozenOrder(prev: readonly Id[] | null, rows: readonly Pick<GridRow, 'person'>[], queryChanged: boolean): Id[] {
  const ids = rows.map((r) => r.person.id);
  if (prev === null || queryChanged) return ids;
  const now = new Set(ids);
  const kept = prev.filter((id) => now.has(id));
  const had = new Set(kept);
  return [...kept, ...ids.filter((id) => !had.has(id))];
}
