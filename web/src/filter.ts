// Birim/hastane filtresi (saf): şema ve liste aynı filtreyi kullanır. Kategoriler kesişir (ve), kategori içindeki
// seçimler birleşir (ya da). Arama metni (q) ad, soyad, görev ve sicilde; Türkçe büyük-küçük ve aksan duyarsız
// (foldTr: ş→s, ü→u, ı/İ/i̇→i, ğ→g, ö→o, ç→c, â/î/û→a/i/u).
// URL'de yalnız kimlikler, ücret tipi kodu ve arama metni durur; maaş/maliyet hiçbir zaman.
import type { PayType } from '@os/cost';
import type { Id, Person } from '@os/domain';
import { foldTr } from './chart/search.ts';

export interface OrgFilter {
  departmentIds: Id[];
  unitIds: Id[];
  /** Kadro (bordro) hastanesi. */
  hospitalIds: Id[];
  /** Hizmet verdiği hastane: eforu > 0. */
  servesHospitalIds: Id[];
  payTypes: PayType[];
  q: string;
}

export const PAY_TYPES: readonly PayType[] = ['net', 'sgdp', 'gross', 'direct'];

export const EMPTY_FILTER: OrgFilter = Object.freeze({
  departmentIds: [], unitIds: [], hospitalIds: [], servesHospitalIds: [], payTypes: [], q: '',
}) as OrgFilter;

/** URL anahtarları (Türkçe, kısa). Sıra filterToSearch çıktısının sırasıdır. */
const PARAM = {
  departmentIds: 'departman',
  unitIds: 'birim',
  hospitalIds: 'kadro',
  servesHospitalIds: 'hizmet',
  payTypes: 'ucret',
  q: 'q',
} as const;
type ListKey = Exclude<keyof OrgFilter, 'q'>;
const LIST_KEYS: readonly ListKey[] = ['departmentIds', 'unitIds', 'hospitalIds', 'servesHospitalIds', 'payTypes'];
export const FILTER_PARAMS: readonly string[] = Object.values(PARAM);

export function isEmptyFilter(f: OrgFilter): boolean {
  return LIST_KEYS.every((k) => f[k].length === 0) && foldTr(f.q) === '';
}

/** "Filtre (n)" düğmesi: seçili değer sayısı (arama metni bir sayılır). */
export function activeFilterCount(f: OrgFilter): number {
  return LIST_KEYS.reduce((n, k) => n + f[k].length, 0) + (foldTr(f.q) ? 1 : 0);
}

const haystack = (p: Person) => foldTr(`${p.firstName} ${p.lastName} ${p.title} ${p.employeeNo}`);

export function matchPerson(f: OrgFilter, p: Person): boolean {
  if (f.departmentIds.length && !f.departmentIds.includes(p.departmentId)) return false;
  if (f.unitIds.length && (p.unitId === null || !f.unitIds.includes(p.unitId))) return false;
  if (f.hospitalIds.length && !f.hospitalIds.includes(p.payrollHospitalId)) return false;
  if (f.servesHospitalIds.length && !p.effort.some((e) => e.bp > 0 && f.servesHospitalIds.includes(e.hospitalId))) return false;
  if (f.payTypes.length && !f.payTypes.includes(p.payType)) return false;
  const q = foldTr(f.q);
  if (q) {
    const h = haystack(p);
    if (!q.split(' ').every((w) => h.includes(w))) return false;
  }
  return true;
}

/** Filtre boşsa undefined (şemada soluklaştırma yok). */
export function filterMatcher(f: OrgFilter): ((p: Person) => boolean) | undefined {
  return isEmptyFilter(f) ? undefined : (p) => matchPerson(f, p);
}

/** Yalnız filtre anahtarları, `a=1&b=x,y` biçiminde (başında "?" yok). Boş filtre → ''. */
export function filterToSearch(f: OrgFilter): string {
  const out = new URLSearchParams();
  for (const k of LIST_KEYS) if (f[k].length) out.set(PARAM[k], f[k].join(','));
  if (f.q.trim()) out.set(PARAM.q, f.q);
  return out.toString();
}

const ids = (v: string | null): string[] => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);

/** URL arama dizesinden filtre; filtre dışı anahtarlar (ör. senaryo) yok sayılır, bilinmeyen ücret tipi atılır. */
export function searchToFilter(search: string | URLSearchParams): OrgFilter {
  const p = typeof search === 'string' ? new URLSearchParams(search) : search;
  const payTypes = ids(p.get(PARAM.payTypes)).filter((x): x is PayType => (PAY_TYPES as readonly string[]).includes(x));
  return {
    departmentIds: ids(p.get(PARAM.departmentIds)),
    unitIds: ids(p.get(PARAM.unitIds)),
    hospitalIds: ids(p.get(PARAM.hospitalIds)),
    servesHospitalIds: ids(p.get(PARAM.servesHospitalIds)),
    payTypes,
    q: p.get(PARAM.q) ?? '',
  };
}

/** Mevcut URL parametrelerine filtreyi yazar: filtre anahtarları değişir, diğerleri (senaryo) korunur. */
export function withFilter(current: URLSearchParams, f: OrgFilter): URLSearchParams {
  const next = new URLSearchParams(current);
  for (const k of FILTER_PARAMS) next.delete(k);
  for (const [k, v] of new URLSearchParams(filterToSearch(f))) next.set(k, v);
  return next;
}

/**
 * Şema filtre çubuğunda tek satır etiket yerleşimi: etiketler (sırayla, aralarında `gap`) ve "Filtreyi temizle"
 * (`clearWidth`) satıra sığıyorsa hepsi; sığmıyorsa sığan kadar etiket ve sonuna "+n" (`moreWidth`); "+n" açılır
 * kutusu bütün seçimleri ve "Filtreyi temizle"yi içerir (temizlemek her durumda en çok bir dokunuş).
 */
export function inlineChips(
  widths: readonly number[], available: number, gap: number, moreWidth: number, clearWidth: number,
): { shown: number; clear: boolean } {
  const sum = widths.reduce((a, w, i) => a + w + (i > 0 ? gap : 0), 0);
  if (sum + (widths.length > 0 ? gap : 0) + clearWidth <= available) return { shown: widths.length, clear: true };
  let used = 0;
  let n = 0;
  for (const w of widths.slice(0, -1)) {
    const next = used + (n > 0 ? gap : 0) + w;
    if (next + gap + moreWidth > available) break;
    used = next;
    n += 1;
  }
  return { shown: n, clear: false };
}
