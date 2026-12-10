// Tasarruf sekmesinin saf mantığı (tasarım 12.5). Tutarlar kuruş tamsayı, yıllık. Tasarruf `savingMonthly` kuralıyla
// (yıllığı aşamaz) hesaplanır; hastane seçiliyse kalemin yalnız seçili hastanelerdeki payı sayılır (Pano ile aynı); hastane kırılımı dağıtım sonrası görünümdür (`hospitalFlows`), böylece tür, kategori ve
// hastane kırılımlarının her biri genel hedef toplamına tam eşittir. Çıkarılan kalem sayılmaz.
import { annual, hospitalFlows, savingMonthly, viewRows, type BudgetItem, type BudgetKind, type Hospital, type Id } from '@os/domain';

export interface SavingsRow {
  item: BudgetItem;
  /** Kalemin yıllık tutarı (tasarruf öncesi). */
  annual: number;
  /** Hedefin yıllık karşılığı (tutarı aşamaz). */
  saved: number;
  /** annual − saved. */
  after: number;
}

/**
 * Tasarruf hedefi olan, çıkarılmamış kalemler; tasarruf büyükten küçüğe. Hastane seçiliyse rakamlar Pano ile aynı görünümden
 * (`viewRows`) gelir: dağıtımlı kalemde yalnız seçili hastanelerin payı (yıllık, tasarruf ve tasarruflu hâl pay üzerinden).
 */
export function savingsRows(items: readonly BudgetItem[], hospitalIds: readonly Id[] = []): SavingsRow[] {
  const rows: SavingsRow[] = [];
  for (const r of viewRows(items, hospitalIds, false)) {
    if (!r.item.saving) continue;
    const a = annual(r.monthly);
    rows.push({ item: r.item, annual: a, saved: r.saving, after: a - r.saving });
  }
  return rows.sort((x, y) => y.saved - x.saved || x.item.name.localeCompare(y.item.name, 'tr') || x.item.id.localeCompare(y.item.id));
}

export interface SavingsSummary {
  /** Toplam hedef (kalem başına tavanlı). */
  target: number;
  /** Çıkarılmayan bütün kalemlerin yıllığı (OPEX + CAPEX; personel hariç) ve tasarruflu hâli. */
  current: number;
  after: number;
  byKind: Record<BudgetKind, number>;
  /** Kategori: OPEX için Tip 1, CAPEX için Tip 2; boş anahtar = kategorisiz. */
  byCategory: { kind: BudgetKind; key: string; value: number }[];
  /** Dağıtım sonrası hastane başına (hedefi olan hastaneler). */
  byHospital: { id: Id; name: string; value: number }[];
}

export function savingsSummary(
  items: readonly BudgetItem[],
  hospitals: readonly Pick<Hospital, 'id' | 'name'>[],
  hospitalIds: readonly Id[] = [],
): SavingsSummary {
  const rows = savingsRows(items, hospitalIds);
  const byKind: Record<BudgetKind, number> = { opex: 0, capex: 0 };
  const cats = new Map<string, { kind: BudgetKind; key: string; value: number }>();
  let target = 0;
  for (const r of rows) {
    target += r.saved;
    byKind[r.item.kind] += r.saved;
    if (r.saved <= 0) continue;
    const key = r.item.kind === 'opex' ? r.item.tip1 : r.item.tip2;
    const id = `${r.item.kind}\u0000${key}`;
    const c = cats.get(id) ?? { kind: r.item.kind, key, value: 0 };
    c.value += r.saved;
    cats.set(id, c);
  }
  const current = viewRows(items, hospitalIds, false).reduce((s, r) => s + annual(r.monthly), 0);

  // hastane kırılımı: dağıtım sonrası hastane toplamlarının (tasarruf öncesi − sonrası) farkı
  const ids = new Set(hospitals.map((h) => h.id));
  for (const i of items) {
    ids.add(i.hospitalId);
    for (const a of i.allocation ?? []) ids.add(a.hospitalId);
  }
  const selected = hospitalIds.length > 0 ? new Set(hospitalIds) : null;
  const names = new Map(hospitals.map((h) => [h.id, h.name]));
  const before = hospitalFlows(items, [...ids], false);
  const withSaving = hospitalFlows(items, [...ids], true);
  const byHospital: SavingsSummary['byHospital'] = [];
  for (const [id, f] of before) {
    const value = f.after - (withSaving.get(id)?.after ?? f.after);
    if (value !== 0 && (selected === null || selected.has(id))) byHospital.push({ id, name: names.get(id) ?? '', value });
  }
  byHospital.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'tr'));

  const byCategory = [...cats.values()].sort((a, b) => b.value - a.value || a.key.localeCompare(b.key, 'tr'));
  return { target, current, after: current - target, byKind, byCategory, byHospital };
}
