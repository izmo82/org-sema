// Personel listesi (saf): filtrelenmiş etkin kişiler birim gruplarına ayrılır, grup içinde sıralanır; grup ve genel
// toplamlar kişi maliyetlerinin toplamıdır (CostMap, kuruş tamsayı). Grup sırası sabit: departman sırası, departmanın
// birimsiz kişileri önce, sonra birimler ada göre. Sıralama yalnız grup içindeki satırları değiştirir.
// ARGE: kişinin ayrı oranı (rdBp) ve ARGE maliyeti (yıllık maliyet × oran, `rdAnnualOf`); grup ve genel toplamda ARGE
// kişi-yıl (rdBp toplamı) ve ARGE maliyeti. Maliyet görünmeyen yerde ARGE maliyeti de null; oran ve kişi-yıl yine dolu.
import { rdAnnualOf, type CostMap, type Id, type OrgState, type Person } from '@os/domain';
import type { SortState } from './components/sort.ts';
import { matchPerson, type OrgFilter } from './filter.ts';
import { exportDisclosure, type DisclosureNote, type ExportSide } from './exportDisclosure.ts';
import { t, type TrKey } from './i18n/tr.ts';
import { rdPct } from './format.ts';

export interface ServedShare { hospitalId: Id; code: string; name: string; bp: number }

export interface ListRow {
  person: Person;
  unitName: string | null;
  payrollHospital: string;
  /** Kadro hastanesinin kısa kodu (listede gösterilir; tam ad başlıkta ve ekran okuyucuda). */
  payrollCode: string;
  /** Eforu > 0 olan hastaneler, hastane sırasıyla. */
  served: ServedShare[];
  /** Bordro parametresi yoksa null. */
  monthlyAvg: number | null;
  annual: number | null;
  /** ARGE maliyeti (kuruş); bordro parametresi yoksa null. */
  rdAnnual: number | null;
  /** Dar ekranda görev hücresindeki rozet metni ("ARGE %40"); ARGE %0 ise null. */
  rdChip: string | null;
}

export interface ListGroup {
  /** Kararlı anahtar: birim kimliği ya da `dep:<departman>` (birimsiz kişiler). */
  key: string;
  unitId: Id | null;
  departmentId: Id;
  departmentName: string;
  /** Birim adı; birimsiz grupta null (ekran "Birimsiz" yazar). */
  unitName: string | null;
  rows: ListRow[];
  monthlyAvg: number | null;
  annual: number | null;
  /** ARGE payları toplamı (bp); kişi-yıl = rdBp / 10000. */
  rdBp: number;
  rdAnnual: number | null;
}

export interface ListTotal { count: number; monthlyAvg: number | null; annual: number | null; rdBp: number; rdAnnual: number | null }

export const LIST_SORT_KEYS = ['name', 'title', 'unit', 'payroll', 'served', 'payType', 'monthly', 'annual', 'rd', 'rdAnnual'] as const;
export type ListSortKey = typeof LIST_SORT_KEYS[number];

/** ARGE sütunları görünmüyorsa (dar ekran) gizli ARGE anahtarıyla sıralanmaz: ada göre artana (sayfa varsayılanı) dönülür. */
export function effectiveSort(sort: SortState | null, rdColsShown: boolean): SortState | null {
  return !rdColsShown && sort && (sort.key === 'rd' || sort.key === 'rdAnnual') ? { key: 'name', dir: 'asc' } : sort;
}

const collator = new Intl.Collator('tr', { sensitivity: 'base', numeric: true });

const sumOf = (rows: readonly ListRow[], pick: (r: ListRow) => number | null): number | null => {
  let n = 0;
  for (const r of rows) {
    const v = pick(r);
    if (v === null) return null;
    n += v;
  }
  return n;
};

// Senaryoda maliyeti sıfırlanan (çıkış) kişi kişi-yıla girmez (rollup/rdHeadline ve ARGE maliyetiyle aynı); satırdaki pay aynı kalır
const rdBpOf = (rows: readonly ListRow[]): number => rows.reduce((n, r) => n + (r.person.costZeroed ? 0 : r.person.rdBp), 0);

function compareRows(key: string, payTypeLabel: (p: Person) => string): (a: ListRow, b: ListRow) => number {
  const byName = (a: ListRow, b: ListRow) => collator.compare(a.person.lastName, b.person.lastName)
    || collator.compare(a.person.firstName, b.person.firstName)
    || collator.compare(a.person.employeeNo, b.person.employeeNo);
  const num = (pick: (r: ListRow) => number | null) => (a: ListRow, b: ListRow) =>
    (pick(a) ?? Number.NEGATIVE_INFINITY) - (pick(b) ?? Number.NEGATIVE_INFINITY);
  const text = (pick: (r: ListRow) => string) => (a: ListRow, b: ListRow) => collator.compare(pick(a), pick(b));
  switch (key) {
    case 'title': return text((r) => r.person.title);
    case 'unit': return text((r) => r.unitName ?? '');
    case 'payroll': return text((r) => r.payrollHospital);
    case 'served': return text((r) => r.served.map((s) => s.code).join(' '));
    case 'payType': return text((r) => payTypeLabel(r.person));
    case 'monthly': return num((r) => r.monthlyAvg);
    case 'annual': return num((r) => r.annual);
    case 'rd': return num((r) => r.person.rdBp);
    case 'rdAnnual': return num((r) => r.rdAnnual);
    default: return byName;
  }
}

export function buildList(
  s: OrgState,
  costs: CostMap | null,
  filter: OrgFilter,
  sort: SortState | null,
  payTypeLabel: (p: Person) => string = (p) => p.payType,
): { groups: ListGroup[]; total: ListTotal } {
  const hospitals = new Map(s.hospitals.map((h, i) => [h.id, { h, i }]));
  const units = new Map(s.units.map((u) => [u.id, u]));
  const departments = new Map(s.departments.map((d) => [d.id, d]));
  const byGroup = new Map<string, ListRow[]>();

  for (const p of s.people) {
    if (!p.active || !matchPerson(filter, p)) continue;
    const c = costs?.get(p.id);
    const unit = p.unitId ? units.get(p.unitId) : undefined;
    const served = p.effort
      .filter((e) => e.bp > 0)
      .map((e) => {
        const h = hospitals.get(e.hospitalId);
        return { hospitalId: e.hospitalId, code: h?.h.code ?? '', name: h?.h.name ?? '', bp: e.bp, i: h?.i ?? Infinity };
      })
      .sort((a, b) => a.i - b.i)
      .map(({ i: _i, ...rest }) => rest);
    const row: ListRow = {
      person: p,
      unitName: unit?.name ?? null,
      payrollHospital: hospitals.get(p.payrollHospitalId)?.h.name ?? '',
      payrollCode: hospitals.get(p.payrollHospitalId)?.h.code ?? '',
      served,
      monthlyAvg: c ? c.monthlyAvg : null,
      annual: c ? c.annual : null,
      rdAnnual: c ? rdAnnualOf(c.annual, p.rdBp) : null,
      rdChip: p.rdBp > 0 ? t('rd.chip', { pct: rdPct(p.rdBp) }) : null,
    };
    const key = unit ? unit.id : `dep:${p.departmentId}`;
    const list = byGroup.get(key);
    if (list) list.push(row);
    else byGroup.set(key, [row]);
  }

  const cmp = compareRows(sort?.key ?? 'name', payTypeLabel);
  const tie = compareRows('name', payTypeLabel);
  const dir = sort?.dir === 'desc' ? -1 : 1;
  const ordered = (rows: ListRow[]) => rows.sort((a, b) => (cmp(a, b) * dir) || tie(a, b));

  const groups: ListGroup[] = [];
  const push = (key: string, departmentId: Id, unitId: Id | null, unitName: string | null) => {
    const rows = byGroup.get(key);
    if (!rows?.length) return;
    groups.push({
      key, unitId, departmentId, unitName,
      departmentName: departments.get(departmentId)?.name ?? '',
      rows: ordered(rows),
      monthlyAvg: sumOf(rows, (r) => r.monthlyAvg),
      annual: sumOf(rows, (r) => r.annual),
      rdBp: rdBpOf(rows),
      rdAnnual: sumOf(rows, (r) => r.rdAnnual),
    });
  };
  for (const d of s.departments) {
    push(`dep:${d.id}`, d.id, null, null);
    s.units
      .filter((u) => u.departmentId === d.id)
      .sort((a, b) => collator.compare(a.name, b.name))
      .forEach((u) => push(u.id, d.id, u.id, u.name));
  }

  const all = groups.flatMap((g) => g.rows);
  return {
    groups,
    total: {
      count: all.length,
      monthlyAvg: sumOf(all, (r) => r.monthlyAvg),
      annual: sumOf(all, (r) => r.annual),
      rdBp: rdBpOf(all),
      rdAnnual: sumOf(all, (r) => r.rdAnnual),
    },
  };
}

/** Dışa aktarma kapsamı (dosya her zaman tüm kadro; senaryo açıksa senaryonun). Metinler tr.ts anahtarı. */
export interface ExportScope {
  label: 'list.export' | 'list.exportAllStaff';
  notes: (DisclosureNote | 'list.exportAll')[];
  /** Başarı bildirimine "Dosya tüm personeli içerir." eklenir (ekran dosyadan farklıyken). */
  allStaffToast: boolean;
  disabled: boolean;
}

/**
 * Ekranda görünenle dosya ayrışıyorsa (filtre etkin ya da canlıda artışlı görünüm açık) bu görünür olur: etiket
 * "Excel'e aktar (tüm kadro)", görünür not, bildirim eki. Senaryo notları dağıtım ekranıyla ortak (exportDisclosure).
 * Arşivlenmiş senaryo dışa aktarılamaz (sunucu 409 döner).
 */
export function exportScope(o: { filtered: boolean; liveRaise: boolean; scenario: ExportSide }): ExportScope {
  const d = exportDisclosure(o);
  if (d.disabled) return { label: 'list.export', notes: d.notes, allStaffToast: false, disabled: true };
  const notes: ExportScope['notes'] = d.notes.filter((k) => k !== 'list.exportNoRaise');
  if (o.filtered) notes.push('list.exportAll');
  if (d.raiseDiffers) notes.push('list.exportNoRaise');
  const differs = o.filtered || d.raiseDiffers;
  return { label: differs ? 'list.exportAllStaff' : 'list.export', notes, allStaffToast: differs, disabled: false };
}

/**
 * Personel listesi antet eylemleri. Daralt ve dışa aktar yalnız çalışan varken; "Yeni kişi (işe giriş)" yöneticide
 * her zaman (boş kuruluşta ilk kişi buradan eklenir: çıkmaz sokak olmaz).
 */
export function listBarCommands(activeTotal: number, canHire: boolean): { bar: boolean; toggle: boolean; exportFile: boolean; hire: boolean } {
  const some = activeTotal > 0;
  return { bar: some || canHire, toggle: some, exportFile: some, hire: canHire };
}

export type ListEmptyAction = 'hire' | 'import' | 'clearFilter';
/**
 * Liste boş durumu (fix round 2 Z6). Çalışan yoksa ya da filtre yokken gösterilecek satır yoksa "Henüz kişi yok":
 * yöneticide (canlı işe giriş açıksa) Yeni kişi ve Excel içe aktarma, kullanıcıda salt okunur açıklama. Filtre varken
 * satır yoksa filtre iletisi ve temizle. Satır varsa null.
 */
export function listEmptyState(o: { activeTotal: number; shown: number; filtered: boolean; isAdmin: boolean; canHire: boolean }):
  { kind: 'noPeople' | 'noMatch'; title: TrKey; body: TrKey; actions: ListEmptyAction[] } | null {
  if (o.activeTotal > 0 && o.shown > 0) return null;
  if (o.activeTotal > 0 && o.filtered) return { kind: 'noMatch', title: 'list.emptyTitle', body: 'list.emptyBody', actions: ['clearFilter'] };
  const actions: ListEmptyAction[] = [];
  if (o.canHire) actions.push('hire');
  if (o.isAdmin) actions.push('import');
  return { kind: 'noPeople', title: 'list.noPeopleTitle', body: o.isAdmin ? 'list.noPeopleBodyAdmin' : 'list.noPeopleBodyUser', actions };
}
