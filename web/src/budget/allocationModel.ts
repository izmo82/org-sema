// Dağıtım editörü ve sekmesinin saf mantığı (tasarım 12.4). Yüzde girişi (iki ondalık) → baz puan (%100 = 10000), eşit
// bölme, kaydetmeden önizleme ve hastane akış özeti. Tutarlar kuruş tamsayıdır; bölme `splitByBp` ile yapılır (kuruş tam
// toplanır). Önizleme `hospitalFlows`u taslak uygulanmış kalemlerle çağırır: kayıttan sonra görünecek sayılarla birebir.
import { annual, hospitalFlows, savingMonthly, splitByBp, type BudgetAllocation, type BudgetItem, type Hospital, type Id, type ViewRow } from '@os/domain';
import { foldTr } from '../chart/search.ts';
import { parsePercentTR } from '../format.ts';
import { emptyFilter, matchItem } from './filterModel.ts';

export interface Share { hospitalId: Id; bp: number }

/** Kanonik pay sırası: hastane kimliği (uuid küçük harf onaltılık; Postgres sırasıyla aynı). */
const byHospital = (a: Share, b: Share): number => (a.hospitalId < b.hospitalId ? -1 : a.hospitalId > b.hospitalId ? 1 : 0);

export interface DraftShares {
  /** Payı sıfırdan büyük satırlar, giriş sırasıyla (sunucuya giden gövde). */
  shares: Share[];
  sumBp: number;
  /** Geçerli: hiçbir alan hatalı değil ve toplam tam 10000. */
  valid: boolean;
  errors: Record<Id, 'invalid'>;
}

/**
 * Hastane başına yüzde metinlerinden taslak. Boş ya da 0 = pay yok (hata değil); biçimsiz, negatif ya da %100 üstü hatalı.
 * parsePercentTR en çok iki ondalık okur: baz puan tam karşılık bulur, yuvarlama yoktur.
 */
export function draftShares(input: Record<Id, string>): DraftShares {
  const shares: Share[] = [];
  const errors: Record<Id, 'invalid'> = {};
  let sumBp = 0;
  for (const [hospitalId, text] of Object.entries(input)) {
    if (text.trim() === '') continue;
    const pct = parsePercentTR(text);
    if (pct === null || pct < 0 || pct > 100) {
      errors[hospitalId] = 'invalid';
      continue;
    }
    const bp = Math.round(pct * 100);
    if (bp === 0) continue;
    shares.push({ hospitalId, bp });
    sumBp += bp;
  }
  // sunucunun sırası (hospital_id): kalan kuruşun düştüğü hastane editörde de kayıttan sonra da aynı olur
  shares.sort(byHospital);
  return { shares, sumBp, valid: Object.keys(errors).length === 0 && sumBp === 10000, errors };
}

/** Eşit bölme: kalan baz puan ilk hastanelere birer birer (3 hastane → 3334/3333/3333). Toplam tam 10000. */
export function evenShares(hospitalIds: readonly Id[]): Share[] {
  const n = hospitalIds.length;
  if (n === 0) return [];
  const base = Math.floor(10000 / n);
  const extra = 10000 - base * n;
  return hospitalIds.map((hospitalId, i) => ({ hospitalId, bp: base + (i < extra ? 1 : 0) }));
}

/** Baz puan → alan metni: 3334 → "33,34", 5000 → "50", 1250 → "12,5". */
export function bpText(bp: number): string {
  const whole = Math.floor(bp / 100);
  const frac = bp % 100;
  if (frac === 0) return String(whole);
  return `${whole},${String(frac).padStart(2, '0').replace(/0$/, '')}`;
}

/**
 * Kalemin aylıklarından hastane payları (yıllık, kuruş). Her ay `splitByBp` ile bölünür: toplam kalemin yıllığına tam
 * eşittir ve `hospitalFlows` ile aynı sayıları verir. Toplam %100'ün altındaysa kalan `rest` olarak ayrılır; üstündeyse
 * pay hesaplanmaz (boş + rest null).
 */
export function shareAmounts(monthly: readonly number[], sharesIn: readonly Share[]): { amounts: Map<Id, number>; rest: number | null } {
  const shares = [...sharesIn].sort(byHospital);
  const sum = shares.reduce((s, x) => s + x.bp, 0);
  const amounts = new Map<Id, number>();
  if (shares.length === 0 || sum > 10000) return { amounts, rest: null };
  const weights = [...shares.map((s) => s.bp), ...(sum < 10000 ? [10000 - sum] : [])];
  let rest = 0;
  for (const m of monthly) {
    const parts = splitByBp(m, weights);
    shares.forEach((s, i) => amounts.set(s.hospitalId, (amounts.get(s.hospitalId) ?? 0) + (parts[i] ?? 0)));
    if (sum < 10000) rest += parts[shares.length] ?? 0;
  }
  return { amounts, rest: sum < 10000 ? rest : null };
}

/** Hastane kümesi: verilenler + kalemlerin kaynağı ve hedefleri (listede olmayan hedef toplamı bozmasın). */
function flowIds(items: readonly BudgetItem[], hospitalIds: readonly Id[]): Id[] {
  const ids = new Set(hospitalIds);
  for (const i of items) {
    ids.add(i.hospitalId);
    for (const a of i.allocation ?? []) ids.add(a.hospitalId);
  }
  return [...ids];
}

export interface Preview {
  /** Kalemin payları (yıllık, kuruş), taslak sırasıyla; toplamı kalemin yıllığı. */
  perHospital: { id: Id; amount: number }[];
  before: Map<Id, number>;
  after: Map<Id, number>;
}

/**
 * Kaydetmeden önizleme: `itemId` kaleminin dağıtımı `shares` olsaydı hastane toplamları (dağıtım sonrası, tasarruf öncesi,
 * yıllık). Boş `shares` dağıtımı kaldırır. Girdi değişmez. Toplam (Σ önce = Σ sonra) değişmez.
 */
export function previewFlows(
  items: readonly BudgetItem[], itemId: Id, shares: readonly Share[], hospitalIds: readonly Id[] = [],
): Preview {
  const ids = flowIds(items, [...hospitalIds, ...shares.map((s) => s.hospitalId)]);
  const target = items.find((i) => i.id === itemId);
  const draft: BudgetAllocation[] | null = shares.length > 0 ? shares.map((s) => ({ hospitalId: s.hospitalId, bp: s.bp })) : null;
  const applied = items.map((i) => (i.id === itemId ? { ...i, allocation: draft } : i));
  const toAfter = (m: Map<Id, { after: number }>) => new Map([...m].map(([id, f]) => [id, f.after] as const));
  const { amounts } = target ? shareAmounts(target.monthly, shares) : { amounts: new Map<Id, number>() };
  return {
    perHospital: shares.map((s) => ({ id: s.hospitalId, amount: amounts.get(s.hospitalId) ?? 0 })),
    before: toAfter(hospitalFlows(items, ids, false)),
    after: toAfter(hospitalFlows(applied, ids, false)),
  };
}

/** İki pay listesi aynı mı (sıradan bağımsız). */
export function sameShares(a: readonly Share[], b: readonly Share[]): boolean {
  return a.length === b.length && a.every((x) => b.some((y) => y.hospitalId === x.hospitalId && y.bp === x.bp));
}

export interface FlowRow { id: Id; name: string; direct: number; incoming: number; outgoing: number; after: number }
export interface FlowSummary {
  rows: FlowRow[];
  total: { direct: number; incoming: number; outgoing: number; after: number };
}

/**
 * Hastane özeti: doğrudan + gelen − giden = sonra (yıllık, kuruş, tasarruf öncesi). Hareketsiz hastane (hepsi 0; ör. pay
 * almamış Teknopark) satır olmaz. Σ sonra = Σ doğrudan: dağıtım parayı taşır, yaratmaz. Sıra: sonra büyükten küçüğe.
 */
export function flowSummary(items: readonly BudgetItem[], hospitals: readonly Pick<Hospital, 'id' | 'name'>[]): FlowSummary {
  const names = new Map(hospitals.map((h) => [h.id, h.name]));
  const flows = hospitalFlows(items, flowIds(items, hospitals.map((h) => h.id)), false);
  const rows: FlowRow[] = [];
  const total = { direct: 0, incoming: 0, outgoing: 0, after: 0 };
  for (const [id, f] of flows) {
    total.direct += f.direct;
    total.incoming += f.incoming;
    total.outgoing += f.outgoing;
    total.after += f.after;
    if (f.direct === 0 && f.incoming === 0 && f.outgoing === 0 && f.after === 0) continue;
    rows.push({ id, name: names.get(id) ?? '', ...f });
  }
  rows.sort((a, b) => b.after - a.after || a.name.localeCompare(b.name, 'tr'));
  return { rows, total };
}

/** Kalem sayfa hastane seçimine uyuyor mu: kaynak ya da hedeflerden biri seçili (seçim boşsa hepsi). */
export function touchesHospitals(item: BudgetItem, hospitalIds: readonly Id[]): boolean {
  if (hospitalIds.length === 0) return true;
  const sel = new Set(hospitalIds);
  return sel.has(item.hospitalId) || (item.allocation ?? []).some((a) => sel.has(a.hospitalId));
}

/** Dağıtılan (çıkarılmamış) kalemler, yıllık tutara göre büyükten küçüğe; hastane seçimi kaynak ya da hedefe bakar. */
export function allocationList(items: readonly BudgetItem[], hospitalIds: readonly Id[]): BudgetItem[] {
  return items
    .filter((i) => i.allocation !== null && i.amountSource !== 'excluded' && touchesHospitals(i, hospitalIds))
    .sort((a, b) => annual(b.monthly) - annual(a.monthly) || a.name.localeCompare(b.name, 'tr') || a.id.localeCompare(b.id));
}

const asRow = (item: BudgetItem): ViewRow => ({ item, monthly: item.monthly, incoming: false, shareBp: null, saving: 0 });

/** "Kalem ekle" araması: çıkarılmamış kalemler; liste aramasıyla aynı Türkçe katlama (ad, firma, ürün). Ad sırası. */
export function searchItems(items: readonly BudgetItem[], query: string): BudgetItem[] {
  const filter = { ...emptyFilter(), q: foldTr(query) === '' ? '' : query };
  return items
    .filter((i) => i.amountSource !== 'excluded' && matchItem(filter, asRow(i)))
    .sort((a, b) => a.name.localeCompare(b.name, 'tr') || a.id.localeCompare(b.id));
}

/** Dağıtılan (çıkarılmamış) kalemlerin toplam yıllık tutarı; `savingsOn` açıkken tasarruflu tutar. */
export function allocatedTotal(items: readonly BudgetItem[], savingsOn: boolean): number {
  return items.reduce((s, i) => (i.allocation && i.amountSource !== 'excluded' ? s + annual(savingMonthly(i, savingsOn)) : s), 0);
}
