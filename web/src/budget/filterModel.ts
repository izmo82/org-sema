// Bütçe süzgeci ve liste modeli (saf; Task 8 türleri + Task 9 işlevleri). Liste satırları `ViewRow`dur: hastane seçimi
// ve dağıtım payı `viewRows`tan gelir; süzgeç yalnız bu satırları eler, tutar hesaplamaz. Tutar URL'ye girmez.
import { annual, viewRows, type BudgetItem, type BudgetKind, type Currency, type Id, type ViewRow } from '@os/domain';
import type { SortState } from '../components/sort.ts';
import { foldTr } from '../chart/search.ts';

/** Kalem bayrakları süzgeci. `excluded` bir kip anahtarıdır: yalnız çıkarılan kalemler; diğerleri birbirini daraltır. */
export type BudgetFlag = 'allocated' | 'saving' | 'noVendor' | 'excluded' | 'noTip1' | 'noTip2';

export interface BudgetFilter {
  tip1: string[];
  tip2: string[];
  vendor: string[];
  priority: string[];
  currency: Currency[];
  runGrow: string[];
  /** KUH alt birim etiketi (KUH Hastane / KUH Eğitim). */
  subLabel: string[];
  flags: BudgetFlag[];
  q: string;
}

export function emptyFilter(): BudgetFilter {
  return { tip1: [], tip2: [], vendor: [], priority: [], currency: [], runGrow: [], subLabel: [], flags: [], q: '' };
}

/** Çok değerli kategoriler (değer sayılan facet alanları). */
export type FacetKey = 'tip1' | 'tip2' | 'vendor' | 'priority' | 'currency' | 'runGrow' | 'subLabel';
export const FACET_KEYS: readonly FacetKey[] = ['tip1', 'tip2', 'vendor', 'priority', 'currency', 'runGrow', 'subLabel'];

/** Etkin süzgeç öğesi sayısı: seçili değerler + bayraklar + (varsa) arama. */
export function activeFilterCount(f: BudgetFilter): number {
  return FACET_KEYS.reduce((n, k) => n + f[k].length, 0) + f.flags.length + (f.q.trim() === '' ? 0 : 1);
}

/** Çıkarılan kalemin liste satırı: tutar yok (12 sıfır), dağıtımdan gelen değil. */
function excludedRow(item: BudgetItem): ViewRow {
  return { item, monthly: Array.from({ length: 12 }, () => 0), incoming: false, shareBp: null, saving: 0 };
}

/** Çıkarılan (amountSource 'excluded') kalemler; `viewRows` dışındadır. Hastane seçimi kaynak hastaneye bakar. */
export function excludedRows(items: readonly BudgetItem[], kind: BudgetKind, hospitalIds: readonly Id[]): ViewRow[] {
  const sel = new Set(hospitalIds);
  return items
    .filter((i) => i.kind === kind && i.amountSource === 'excluded' && (sel.size === 0 || sel.has(i.hospitalId)))
    .map(excludedRow);
}

/**
 * Bir sekmenin (tür) satırları: `viewRows` (tasarruf öncesi tutar; tasarruf satırın `saving` alanında) + çıkarılanlar.
 * Çıkarılanları `matchItem` bayrağa göre gösterir ya da gizler.
 */
export function listRows(items: readonly BudgetItem[], kind: BudgetKind, hospitalIds: readonly Id[]): ViewRow[] {
  const ofKind = items.filter((i) => i.kind === kind);
  return [...viewRows(ofKind, hospitalIds, false), ...excludedRows(ofKind, kind, hospitalIds)];
}

/** Ürün alanı: ayrıntı anahtarı katlanınca "urun" içerenler ("Ürün", "Ürün/Hizmet Adı" …). */
const PRODUCT_KEY = 'urun';

const haystacks = new WeakMap<BudgetItem, string>();
const productKeys = new Map<string, boolean>();
/** Ayrıntı anahtarı ürün alanı mı (anahtar başına bir kez katlanır; anahtarlar Excel başlıklarıdır, azdır). */
const isProductKey = (k: string): boolean => {
  let v = productKeys.get(k);
  if (v === undefined) { v = foldTr(k).includes(PRODUCT_KEY); productKeys.set(k, v); }
  return v;
};

/** Arama samanlığı: kalem adı + firma + ürün ayrıntıları (Türkçe katlanmış). Kalem başına bir kez hesaplanır. */
function haystack(item: BudgetItem): string {
  let h = haystacks.get(item);
  if (h === undefined) {
    const product = Object.entries(item.details)
      .filter(([k]) => isProductKey(k))
      .map(([, v]) => v);
    h = foldTr([item.name, item.vendor ?? '', ...product].join(' '));
    haystacks.set(item, h);
  }
  return h;
}

/** Sorgu katlaması (tek girişli önbellek): satır başına yeniden katlanmaz. */
let lastQ = { raw: '', folded: '' };
function foldQuery(raw: string): string {
  if (lastQ.raw !== raw) lastQ = { raw, folded: foldTr(raw) };
  return lastQ.folded;
}

/** Süzgeç kategorisi değerleri satırın değerlerinden biriyle eşleşiyor mu (boş kategori her şeyi alır). */
function hasValue(row: ViewRow, key: FacetKey): string | null {
  const v = row.item[key];
  return v === '' ? null : v;
}

function matchFacets(f: BudgetFilter, row: ViewRow, skip: FacetKey | null): boolean {
  for (const k of FACET_KEYS) {
    if (k === skip || f[k].length === 0) continue;
    const v = hasValue(row, k);
    if (v === null || !(f[k] as readonly string[]).includes(v)) return false;
  }
  return true;
}

function matchRest(f: BudgetFilter, row: ViewRow): boolean {
  const it = row.item;
  const excluded = it.amountSource === 'excluded';
  // çıkarılanlar yalnız `excluded` bayrağı varken; o zaman yalnız onlar
  if (f.flags.includes('excluded') !== excluded) return false;
  if (f.flags.includes('allocated') && !it.allocation) return false;
  if (f.flags.includes('saving') && !it.saving) return false;
  // firması belirsiz: null ya da boş ad (pano aynı tanımı kullanır); boş kategori bayrakları panodaki "Kategorisiz" çubukları için
  if (f.flags.includes('noVendor') && it.vendor !== null && it.vendor !== '') return false;
  if (f.flags.includes('noTip1') && it.tip1 !== '') return false;
  if (f.flags.includes('noTip2') && it.tip2 !== '') return false;
  const q = f.q === '' ? '' : foldQuery(f.q);
  if (q !== '') {
    const h = haystack(it);
    if (!q.split(' ').every((w) => h.includes(w))) return false;
  }
  return true;
}

/** Süzgeç satırı alıyor mu: kategoriler kesişir, kategori içi birleşir; bayraklar ayrı birer koşuldur; arama sözcüklerin hepsi. */
export function matchItem(f: BudgetFilter, row: ViewRow): boolean {
  return matchRest(f, row) && matchFacets(f, row, null);
}

const collator = new Intl.Collator('tr', { numeric: true, sensitivity: 'base' });

/**
 * Bir kategorinin seçenekleri ve adetleri. `f` verilirse sayım diğer süzgeçlere göre yapılır (bu kategorinin kendi seçimi
 * yok sayılır): seçeneğe basınca kaç satır kalacağı görünür. Firmasız (null) ve boş değerler seçenek değildir
 * (firmasız `noVendor` bayrağıyla). Seçili değer sıfır adetle de listede kalır (kaldırılabilsin). Sıra Türkçe alfabetik.
 */
export function facetOptions(rows: readonly ViewRow[], key: FacetKey, f?: BudgetFilter): { value: string; n: number }[] {
  const counts = new Map<string, number>();
  for (const r of rows) {
    if (f && !(matchRest(f, r) && matchFacets(f, r, key))) continue;
    if (!f && r.item.amountSource === 'excluded') continue;
    const v = hasValue(r, key);
    if (v === null) continue;
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  if (f) for (const v of f[key] as readonly string[]) if (!counts.has(v)) counts.set(v, 0);
  return [...counts].map(([value, n]) => ({ value, n })).sort((a, b) => collator.compare(a.value, b.value));
}

/** Görünen satırların adedi ve yıllık toplamı (satırın payıyla; tasarruf öncesi). Tablonun gösterdiğiyle birebir. */
export function filteredTotal(rows: readonly ViewRow[]): { count: number; annual: number } {
  return { count: rows.length, annual: rows.reduce((s, r) => s + annual(r.monthly), 0) };
}

export type BudgetSortKey = 'name' | 'hospital' | 'tip1' | 'tip2' | 'vendor' | 'priority' | 'runGrow' | 'currency' | 'annual' | 'saving';
export const DEFAULT_SORT: SortState = { key: 'annual', dir: 'desc' };

/** Sıralama: sütun değeri, eşitte ad, sonra kimlik (kararlı). Girdiyi değiştirmez. Firmasız satır `labels.vendor` ile. */
export function sortRows(
  rows: readonly ViewRow[], sort: SortState, labels: { hospital: (id: Id) => string; vendor: string },
): ViewRow[] {
  const text = (r: ViewRow): string => {
    const i = r.item;
    switch (sort.key as BudgetSortKey) {
      case 'name': return i.name;
      case 'hospital': return labels.hospital(i.hospitalId);
      case 'tip1': return i.tip1;
      case 'tip2': return i.tip2;
      case 'vendor': return i.vendor ?? labels.vendor;
      case 'priority': return i.priority ?? '';
      case 'runGrow': return i.runGrow ?? '';
      case 'currency': return i.currency;
      default: return '';
    }
  };
  const num = (r: ViewRow): number | null => {
    if (sort.key === 'annual') return annual(r.monthly);
    if (sort.key === 'saving') return r.saving;
    return null;
  };
  const dir = sort.dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const na = num(a);
    const nb = num(b);
    const c = na !== null && nb !== null ? na - nb : collator.compare(text(a), text(b));
    if (c !== 0) return c * dir;
    return collator.compare(a.item.name, b.item.name) || collator.compare(a.item.id, b.item.id);
  });
}

/** Seçim yalnız görünen, çıkarılmamış satırlardan oluşur (görünmeyen kalem toplu işleme girmez). */
export function visibleSelection(selected: ReadonlySet<Id>, rows: readonly ViewRow[]): Id[] {
  return rows.filter((r) => r.item.amountSource !== 'excluded' && selected.has(r.item.id)).map((r) => r.item.id);
}

/** Yılın bütün kalemlerindeki firmalar ve adetleri (firma eşanlamı iki türe de uygulanır); firmasız ve çıkarılanlar hariç. */
export function vendorCounts(items: readonly BudgetItem[]): { value: string; n: number }[] {
  const counts = new Map<string, number>();
  for (const i of items) {
    if (i.amountSource === 'excluded' || i.vendor === null) continue;
    counts.set(i.vendor, (counts.get(i.vendor) ?? 0) + 1);
  }
  return [...counts].map(([value, n]) => ({ value, n })).sort((a, b) => collator.compare(a.value, b.value));
}
