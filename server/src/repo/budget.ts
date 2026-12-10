// Bütçe deposu: sürümler, kurlar, kalemler (dağıtım ve tasarrufla), eşanlamlar, hastane eşlemesi, ayarlar.
// Tutar sütunları şifresiz bigint/bigint[] (planlama kararı 5); değerler log'a ve hata iletisine yazılmaz.
import { normName, resolveVendor } from '@os/domain';
import type { AmountSource, BudgetAllocation, BudgetItem, BudgetKind, BudgetSaving, Currency, FxTable, ManualAmount } from '@os/domain';
import type { Queryable } from '../db.ts';

const MONTHS = 12;
const CURRENCIES: readonly Currency[] = ['TRY', 'USD', 'EUR', 'GBP'];

/** node-postgres bigint'i metin döner; yalnız güvenli tamsayıya çevrilir, değilse (değeri yazmadan) hata. */
export function toBigint(v: string | number): number {
  const n = typeof v === 'number' ? v : /^-?\d+$/.test(v) ? Number(v) : NaN;
  if (!Number.isSafeInteger(n)) throw new Error('Veritabanı değeri güvenli tamsayı değil');
  return n;
}
export function toBigintArray(v: readonly (string | number)[]): number[] {
  return v.map(toBigint);
}

export interface VersionMeta {
  id: string; year: number; kind: BudgetKind; label: string; sourceFilename: string; committedAt: string; isCurrent: boolean;
  summary: unknown;
}

/** budget_items satırı (tutarlar sayıya çevrilmiş) + dağıtım ve tasarruf. */
export interface BudgetItemRow {
  id: string; year: number; kind: BudgetKind; hospital_id: string; sub_label: string | null; sheet_group: string; cost_center: string;
  name: string; tip1_source: string; tip2_source: string; vendor_source: string | null; priority: string | null; run_grow: string | null;
  currency: Currency; details: Record<string, string>;
  monthly_orig: number[]; monthly_computed: number[]; excel_monthly_try: number[] | null; monthly_try: number[];
  amount_source: AmountSource; manual: ManualAmount | null; amount_decided_version_id: string | null;
  signature: string; match_key: string;
  /** Ekleme (kaynak dosya) sırası; yeniden yüklemede birebir ikizlerin eşleşme sırası. */
  seq?: number;
  tip1_override: string | null; tip2_override: string | null; vendor_override: string | null;
  allocation: BudgetAllocation[] | null; saving: BudgetSaving | null;
}

export interface BudgetState {
  year: number;
  versions: { opex: VersionMeta | null; capex: VersionMeta | null };
  fx: { opex: FxTable | null; capex: FxTable | null };
  items: BudgetItemRow[];
  aliases: Map<string, string>;
  settings: { raisePct: number };
}

/** Aynı (yıl, tür) için yazmalar sıralanır; transaction sonunda bırakılır. */
export async function lockBudget(q: Queryable, year: number, kind: BudgetKind): Promise<void> {
  await q.query(`select pg_advisory_xact_lock(hashtext('budget:' || $1::text || ':' || $2::text))`, [year, kind]);
}

interface VersionDb {
  id: string; year: number; kind: BudgetKind; label: string; source_filename: string; committed_at: Date | string; is_current: boolean; summary: unknown;
}
const meta = (v: VersionDb): VersionMeta => ({
  id: v.id, year: v.year, kind: v.kind, label: v.label, sourceFilename: v.source_filename,
  committedAt: v.committed_at instanceof Date ? v.committed_at.toISOString() : v.committed_at, isCurrent: v.is_current, summary: v.summary,
});

async function loadFx(q: Queryable, versionId: string): Promise<FxTable> {
  const fx = Object.fromEntries(CURRENCIES.map((c) => [c, Array.from({ length: MONTHS }, () => 0)])) as FxTable;
  const rows = (await q.query<{ currency: string; month: number; rate: string }>(
    'select currency, month, rate_micro::text as rate from budget_fx_rates where version_id = $1', [versionId])).rows;
  for (const r of rows) {
    const arr = fx[r.currency as Currency];
    if (arr && r.month >= 1 && r.month <= MONTHS) arr[r.month - 1] = toBigint(r.rate);
  }
  fx.TRY = Array.from({ length: MONTHS }, () => 1_000_000);
  return fx;
}

type ItemDb = Omit<BudgetItemRow, 'monthly_orig' | 'monthly_computed' | 'excel_monthly_try' | 'monthly_try' | 'allocation' | 'saving'> & {
  monthly_orig: (string | number)[]; monthly_computed: (string | number)[]; excel_monthly_try: (string | number)[] | null;
  monthly_try: (string | number)[]; sav_mode: 'amount' | 'percent' | null; sav_value: string | null;
};

export async function loadBudget(q: Queryable, year: number): Promise<BudgetState> {
  const versions: BudgetState['versions'] = { opex: null, capex: null };
  const fx: BudgetState['fx'] = { opex: null, capex: null };
  const vrows = (await q.query<VersionDb>(
    `select id, year, kind, label, source_filename, committed_at, is_current, summary
       from budget_versions where year = $1 and is_current`, [year])).rows;
  for (const v of vrows) {
    versions[v.kind] = meta(v);
    fx[v.kind] = await loadFx(q, v.id);
  }

  const alloc = new Map<string, BudgetAllocation[]>();
  for (const a of (await q.query<{ item_id: string; hospital_id: string; bp: number }>(
    `select a.item_id, a.hospital_id, a.bp from budget_allocations a join budget_items i on i.id = a.item_id
      where i.year = $1 and i.removed_in_version_id is null order by a.item_id, a.hospital_id`, [year])).rows) {
    const list = alloc.get(a.item_id) ?? [];
    list.push({ hospitalId: a.hospital_id, bp: a.bp });
    alloc.set(a.item_id, list);
  }

  const items = (await q.query<ItemDb>(
    `select i.id, i.year, i.kind, i.hospital_id, i.sub_label, i.sheet_group, i.cost_center, i.name, i.tip1_source, i.tip2_source,
            i.vendor_source, i.priority, i.run_grow, i.currency, i.details,
            i.monthly_orig::text[] as monthly_orig, i.monthly_computed::text[] as monthly_computed,
            i.excel_monthly_try::text[] as excel_monthly_try, i.monthly_try::text[] as monthly_try,
            i.amount_source, i.manual, i.amount_decided_version_id, i.signature, i.match_key, i.seq::int as seq,
            i.tip1_override, i.tip2_override, i.vendor_override, s.mode as sav_mode, s.value::text as sav_value
       from budget_items i left join budget_savings s on s.item_id = i.id
      where i.year = $1 and i.removed_in_version_id is null
      order by i.kind, i.sheet_group, i.name, i.id`, [year])).rows
    .map(({ sav_mode, sav_value, ...r }): BudgetItemRow => ({
      ...r,
      monthly_orig: toBigintArray(r.monthly_orig), monthly_computed: toBigintArray(r.monthly_computed),
      excel_monthly_try: r.excel_monthly_try === null ? null : toBigintArray(r.excel_monthly_try),
      monthly_try: toBigintArray(r.monthly_try),
      allocation: alloc.get(r.id) ?? null,
      saving: sav_mode === null || sav_value === null ? null : { mode: sav_mode, value: toBigint(sav_value) },
    }));

  const aliases = new Map<string, string>();
  for (const a of (await q.query<{ from_norm: string; to_name: string }>(
    'select from_norm, to_name from budget_vendor_aliases where year = $1', [year])).rows) aliases.set(a.from_norm, a.to_name);

  const raise = (await q.query<{ raise_pct: number }>('select raise_pct from budget_settings where year = $1', [year])).rows[0];
  return { year, versions, fx, items, aliases, settings: { raisePct: raise ? Number(raise.raise_pct) : 0 } };
}

/** (yıl, tür) güncel sürümünün kur tablosu; güncel sürüm yoksa null. */
export async function currentFx(q: Queryable, year: number, kind: BudgetKind): Promise<FxTable | null> {
  const v = (await q.query<{ id: string }>('select id from budget_versions where year = $1 and kind = $2 and is_current', [year, kind])).rows[0];
  return v ? loadFx(q, v.id) : null;
}

export interface HospitalMapEntry { sheetPrefix: string; hospitalId: string; subLabel: string | null }

export async function hospitalMap(q: Queryable): Promise<HospitalMapEntry[]> {
  return (await q.query<{ sheet_prefix: string; hospital_id: string; sub_label: string | null }>(
    'select sheet_prefix, hospital_id, sub_label from budget_hospital_map order by sheet_prefix_norm')).rows
    .map((r) => ({ sheetPrefix: r.sheet_prefix, hospitalId: r.hospital_id, subLabel: r.sub_label }));
}

/** Eşlemeyi ekler; aynı normlanmış önek varsa üzerine yazar. */
export async function putHospitalMap(q: Queryable, entries: readonly HospitalMapEntry[]): Promise<void> {
  for (const e of entries) {
    await q.query(
      `insert into budget_hospital_map(sheet_prefix_norm, sheet_prefix, hospital_id, sub_label) values ($1, $2, $3, $4)
       on conflict (sheet_prefix_norm) do update set sheet_prefix = excluded.sheet_prefix, hospital_id = excluded.hospital_id, sub_label = excluded.sub_label`,
      [normName(e.sheetPrefix), e.sheetPrefix, e.hospitalId, e.subLabel]);
  }
}

/** Elle düzenleme ve eşanlam uygulanmış kalem (planlama kararı 14); *Source ham kaynak değerleridir. */
export function toBudgetItem(r: BudgetItemRow, aliases: Map<string, string>): BudgetItem {
  return {
    id: r.id, kind: r.kind, hospitalId: r.hospital_id, subLabel: r.sub_label, sheetGroup: r.sheet_group, costCenter: r.cost_center, name: r.name,
    tip1: r.tip1_override ?? r.tip1_source, tip2: r.tip2_override ?? r.tip2_source,
    vendor: r.vendor_override ?? resolveVendor(r.vendor_source, aliases),
    priority: r.priority, runGrow: r.run_grow, currency: r.currency,
    monthly: r.monthly_try, amountSource: r.amount_source, allocation: r.allocation, saving: r.saving,
    details: r.details, tip1Source: r.tip1_source, tip2Source: r.tip2_source, vendorSource: r.vendor_source,
    monthlyOrig: r.monthly_orig, monthlyComputed: r.monthly_computed, excelMonthly: r.excel_monthly_try,
    manual: r.manual, decidedVersionId: r.amount_decided_version_id,
  };
}
