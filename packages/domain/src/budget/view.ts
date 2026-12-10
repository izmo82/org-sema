import { roundKurus } from '@os/cost';
import { splitByBp } from '../costs.ts';
import type { Id } from '../types.ts';
import { annual } from './amounts.ts';
import type { AmountSource, BudgetKind, Currency, ManualAmount } from './types.ts';

export interface BudgetAllocation { hospitalId: Id; bp: number }
export interface BudgetSaving { mode: 'amount' | 'percent'; value: number }

export interface BudgetItem {
  id: Id;
  kind: BudgetKind;
  /** Kaynak hastane. */
  hospitalId: Id;
  subLabel: string | null;
  sheetGroup: string;
  costCenter: string;
  name: string;
  /** tip1/tip2/vendor: override uygulanmış hâl; *Source Excel değeri. */
  tip1: string;
  tip2: string;
  /** null = "Firma belirtilmemiş" (etiket web katmanında i18n). */
  vendor: string | null;
  priority: string | null;
  runGrow: string | null;
  currency: Currency;
  /** Etkin aylık TL (kuruş), 12 ay. */
  monthly: number[];
  amountSource: AmountSource;
  allocation: BudgetAllocation[] | null;
  saving: BudgetSaving | null;
  // Karar R1: panelin ihtiyaç duyduğu ek alanlar.
  details: Record<string, string>;
  tip1Source: string;
  tip2Source: string;
  vendorSource: string | null;
  monthlyOrig: number[];
  monthlyComputed: number[];
  excelMonthly: number[] | null;
  manual: ManualAmount | null;
  decidedVersionId: string | null;
}

/** Tasarruf düşülmüş aylar. Tutar yıllığı aşamaz; düşüş aylara tutarlarıyla orantılı dağılır. */
export function savingMonthly(item: BudgetItem, on: boolean): number[] {
  if (!on || !item.saving) return [...item.monthly];
  const total = annual(item.monthly);
  if (total <= 0) return [...item.monthly];
  const raw = item.saving.mode === 'amount'
    ? item.saving.value
    : roundKurus((total * item.saving.value) / 10000);
  const cut = Math.max(0, Math.min(raw, total));
  const parts = splitByBp(cut, item.monthly);
  if (parts.length === 0) return [...item.monthly];
  return item.monthly.map((m, i) => m - parts[i]!);
}

export interface ViewRow {
  item: BudgetItem;
  /** Seçime göre pay, tasarruf açıksa tasarruflu aylık TL. */
  monthly: number[];
  /** Kaynak hastane seçimde değil (yalnız dağıtılan kalem, seçim doluyken). */
  incoming: boolean;
  /** Seçili hedeflerin bp toplamı; seçim boşsa ya da dağıtımsızsa null. */
  shareBp: number | null;
  /** Bu satırın payındaki tasarruf (kuruş, yıllık); savingsOn'dan bağımsız hedef. */
  saving: number;
}

/** Aylık tutarlardan seçili hedeflerin payı; her ay `splitByBp`, kuruş tam. */
function shareOf(monthly: readonly number[], allocIn: readonly BudgetAllocation[], chosen: ReadonlySet<Id> | null): number[] {
  // Kalan kuruş eşit kesirde dizine göre dağıtılır: sıra hastane kimliğine sabitlenir (sunucu yüklemesi de kimlik sırasıdır),
  // böylece dizinin geliş sırası sonucu değiştirmez
  const alloc = [...allocIn].sort((a, b) => (a.hospitalId < b.hospitalId ? -1 : a.hospitalId > b.hospitalId ? 1 : 0));
  const bps = alloc.map((a) => a.bp);
  return monthly.map((m) => {
    const parts = splitByBp(m, bps);
    if (parts.length === 0) return 0;
    return parts.reduce((s, p, i) => (chosen === null || chosen.has(alloc[i]!.hospitalId) ? s + p : s), 0);
  });
}

export function viewRows(items: readonly BudgetItem[], hospitalIds: readonly Id[], savingsOn: boolean): ViewRow[] {
  const sel = new Set(hospitalIds);
  const all = sel.size === 0;
  const out: ViewRow[] = [];
  for (const item of items) {
    if (item.amountSource === 'excluded') continue;
    const shown = savingsOn ? savingMonthly(item, true) : item.monthly;
    const target = savingMonthly(item, true);
    if (!item.allocation) {
      if (!all && !sel.has(item.hospitalId)) continue;
      out.push({
        item, monthly: [...shown], incoming: false, shareBp: null,
        saving: annual(item.monthly) - annual(target),
      });
      continue;
    }
    if (all) {
      out.push({
        item, monthly: [...shown], incoming: false, shareBp: null,
        saving: annual(item.monthly) - annual(target),
      });
      continue;
    }
    const shareBp = item.allocation.reduce((s, a) => (sel.has(a.hospitalId) ? s + a.bp : s), 0);
    if (shareBp <= 0) continue;
    out.push({
      item,
      monthly: shareOf(shown, item.allocation, sel),
      incoming: !sel.has(item.hospitalId),
      shareBp,
      saving: annual(shareOf(item.monthly, item.allocation, sel)) - annual(shareOf(target, item.allocation, sel)),
    });
  }
  return out;
}

export interface HospitalFlow { direct: number; incoming: number; outgoing: number; after: number }

/**
 * Hastane akışları (yıllık, kuruş). Tanım (tasarım §12.4):
 * - direct: kaynağı bu hastane olan her kalemin tam tutarı (dağıtılsın ya da dağıtılmasın);
 * - incoming: başka hastanede kaynaklanan dağıtılan kalemlerden bu hastaneye gelen paylar;
 * - outgoing: bu hastanenin dağıtılan kalemlerinden başka hastanelere giden paylar;
 * - after = direct + incoming − outgoing. Hastanelerin `after` toplamı genel toplamdır.
 * Dışlanan kalemler sayılmaz.
 */
export function hospitalFlows(
  items: readonly BudgetItem[],
  hospitals: readonly (Id | { id: Id })[],
  savingsOn: boolean,
): Map<Id, HospitalFlow> {
  const map = new Map<Id, HospitalFlow>();
  for (const h of hospitals) {
    map.set(typeof h === 'string' ? h : h.id, { direct: 0, incoming: 0, outgoing: 0, after: 0 });
  }
  for (const item of items) {
    if (item.amountSource === 'excluded') continue;
    const m = savingMonthly(item, savingsOn);
    const src = map.get(item.hospitalId);
    if (src) src.direct += annual(m);
    if (!item.allocation) continue;
    for (const a of item.allocation) {
      if (a.hospitalId === item.hospitalId) continue;
      const share = annual(shareOf(m, item.allocation, new Set([a.hospitalId])));
      if (src) src.outgoing += share;
      const dst = map.get(a.hospitalId);
      if (dst) dst.incoming += share;
    }
  }
  for (const f of map.values()) f.after = f.direct + f.incoming - f.outgoing;
  return map;
}
