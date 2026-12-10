// Pano hesapları (tasarım 12.1): sayı kutuları, çubuktan listeye gitme adresleri ve hastane başına yığılmış çubuk.
// Saf mantık; tutarlar kuruş tamsayı ve yalnız bellekte (URL'ye hiçbir tutar yazılmaz).
import { annual, hospitalFlows, type BudgetItem, type BudgetKind, type Dashboard, type DashRow, type Hospital, type Id, type ViewRow } from '@os/domain';
import { emptyFilter } from './filterModel.ts';
import type { PersonnelRow } from './personnel.ts';
import { budgetUrl } from './urlState.ts';

/** Personel kutusunun değeri: hastane seçiliyken seçili hastanelerin payı (ARGE hastaneye bölünmediği için null). */
export interface PersonnelPart { annual: number; rdAnnual: number | null }

export function personnelPart(p: PersonnelRow | null, hospitalIds: readonly Id[]): PersonnelPart | null {
  if (!p) return null;
  if (hospitalIds.length === 0) return { annual: p.annual, rdAnnual: p.rdAnnual };
  return { annual: hospitalIds.reduce((s, id) => s + (p.byHospital.get(id) ?? 0), 0), rdAnnual: null };
}

export type TileId = 'total' | 'opex' | 'capex' | 'personnel' | 'allocated' | 'saving';

export interface Tile {
  id: TileId;
  /** Kuruş; null = "—" (personel hesaplanamadı). */
  value: number | null;
  /** personnel: içindeki ARGE; saving: tasarruflu toplam. */
  sub: number | null;
  /** total: personel yokken "personel hariç" notu. */
  note: 'excludesPersonnel' | null;
}

/** Kutular, sırayla. Tasarruf kutusu hedef yoksa yok. `savingsOn` açıkken `d` zaten tasarruflu tutarlardır. */
export function tiles(d: Dashboard, personnel: PersonnelPart | null, savingsOn: boolean): Tile[] {
  const personnelValue = personnel?.annual ?? 0;
  const total = d.opex + d.capex + personnelValue;
  const out: Tile[] = [
    { id: 'total', value: total, sub: null, note: personnel ? null : 'excludesPersonnel' },
    { id: 'opex', value: d.opex, sub: null, note: null },
    { id: 'capex', value: d.capex, sub: null, note: null },
    { id: 'personnel', value: personnel ? personnel.annual : null, sub: personnel?.rdAnnual ?? null, note: null },
    { id: 'allocated', value: d.allocated, sub: null, note: null },
  ];
  if (d.savingTarget > 0) {
    out.push({ id: 'saving', value: d.savingTarget, sub: savingsOn ? total : total - d.savingTarget, note: null });
  }
  return out;
}

export interface DrillOptions {
  /** Sayfanın hastane seçimi; her adreste korunur. */
  hospitalIds: readonly Id[];
  /** firma ve kalem: hedef sekme (firmada `vendorTab`, kalemde kalemin türü). */
  tab?: BudgetKind;
}

/**
 * Çubuktan listeye adres (Task 8 `budgetUrl`): OPEX Tip 1 → opex, CAPEX Tip 2 → capex; firma → en çok harcanan türün
 * sekmesi (`null` = firması belirsiz → `noVendor` bayrağı); kalem → türünün sekmesi ve `kalem` kimliği (Task 9 paneli açılır).
 */
export function drillTo(kind: 'tip1' | 'tip2' | 'vendor' | 'item', value: string | null, opts: DrillOptions): string {
  const hospitalIds = opts.hospitalIds;
  const filter = emptyFilter();
  switch (kind) {
    case 'tip1':
      // boş kategori: değer süzgeci '' yazamaz, bayrak yalnız boş kategorili kalemleri getirir
      if (value) filter.tip1 = [value];
      else filter.flags = ['noTip1'];
      return budgetUrl({ tab: 'opex', hospitalIds, filter });
    case 'tip2':
      if (value) filter.tip2 = [value];
      else filter.flags = ['noTip2'];
      return budgetUrl({ tab: 'capex', hospitalIds, filter });
    case 'vendor':
      if (value === null) filter.flags = ['noVendor'];
      else filter.vendor = [value];
      return budgetUrl({ tab: opts.tab ?? 'opex', hospitalIds, filter });
    case 'item':
      return budgetUrl({ tab: opts.tab ?? 'opex', hospitalIds, filter, itemId: value });
  }
}

/** Firması belirsiz: `null` ya da boş dize (etki alanı yalnız null'u böyle sayar; boş ad ayrı grup olurdu, burada birleşir). */
export const isUnknownVendor = (v: string | null): boolean => v === null || v === '';

/** "Firması belirsiz" tutarın türe göre ayrımı (liste `noVendor` bayrağıyla aynı tanım). */
export function unknownVendorSplit(rows: readonly ViewRow[]): { opex: number; capex: number } {
  const split = { opex: 0, capex: 0 };
  for (const r of rows) if (isUnknownVendor(r.item.vendor)) split[r.item.kind] += annual(r.monthly);
  return split;
}

/** İlk N firma; boş adlı grup (belirsiz firma) çubuğa girmez. `d` en az N + 1 firmayla üretilmiş olmalı. */
export function knownVendors(d: Dashboard, topN: number): DashRow[] {
  return d.byVendor.filter((r) => r.key !== '').slice(0, topN);
}

export interface KindPart { own: number; incoming: number }

export interface HospitalBar {
  id: Id;
  name: string;
  opex: KindPart;
  capex: KindPart;
  personnel: number;
  total: number;
}

/**
 * Hastane başına yığılmış çubuklar (yalnız "Tümü" seçiliyken). Her tür için dağıtım sonrası tutar (`hospitalFlows.after`);
 * dağıtımdan gelen pay (`incoming`) ayrı, kendi payı `after − incoming`. Personel efora göre. Yalnız toplamı > 0 olanlar,
 * büyükten küçüğe. Dağıtım parayı taşır, yaratmaz: çubukların toplamı = OPEX + CAPEX + Personel.
 */
export function hospitalBars(
  items: readonly BudgetItem[],
  hospitals: readonly Pick<Hospital, 'id' | 'name'>[],
  personnel: PersonnelRow | null,
  savingsOn: boolean,
): HospitalBar[] {
  const opex = hospitalFlows(items.filter((i) => i.kind === 'opex'), hospitals, savingsOn);
  const capex = hospitalFlows(items.filter((i) => i.kind === 'capex'), hospitals, savingsOn);
  const part = (m: ReturnType<typeof hospitalFlows>, id: Id): KindPart => {
    const f = m.get(id);
    return f ? { own: f.after - f.incoming, incoming: f.incoming } : { own: 0, incoming: 0 };
  };
  const out: HospitalBar[] = [];
  for (const h of hospitals) {
    const o = part(opex, h.id);
    const c = part(capex, h.id);
    const p = personnel?.byHospital.get(h.id) ?? 0;
    const total = o.own + o.incoming + c.own + c.incoming + p;
    if (total > 0) out.push({ id: h.id, name: h.name, opex: o, capex: c, personnel: p, total });
  }
  return out.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'tr'));
}
