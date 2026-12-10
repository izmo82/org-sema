import { annual } from './amounts.ts';
import type { ViewRow } from './view.ts';

export interface DashRow { key: string; opex: number; capex: number; total: number }

export interface Dashboard {
  opex: number;
  capex: number;
  /** Dağıtılan kalemlerin toplamı (görünümdeki pay). */
  allocated: number;
  /** Satırların tasarruf hedefi toplamı (savingsOn'dan bağımsız). */
  savingTarget: number;
  byTip1: DashRow[];
  byTip2: DashRow[];
  byVendor: DashRow[];
  /** "Firma belirtilmemiş" toplamı (OPEX + CAPEX); byVendor'a girmez. */
  unknownVendor: number;
  top: ViewRow[];
  monthly: { opex: number[]; capex: number[] };
}

const cmpName = (a: string, b: string): number => a.localeCompare(b, 'tr');

function rank(map: Map<string, DashRow>): DashRow[] {
  return [...map.values()].sort((a, b) => b.total - a.total || cmpName(a.key, b.key));
}

function add(map: Map<string, DashRow>, key: string, kind: 'opex' | 'capex', v: number): void {
  const r = map.get(key) ?? { key, opex: 0, capex: 0, total: 0 };
  r[kind] += v;
  r.total += v;
  map.set(key, r);
}

export function dashboard(rows: readonly ViewRow[], opts: { topN: number; vendorTopN: number }): Dashboard {
  const tip1 = new Map<string, DashRow>();
  const tip2 = new Map<string, DashRow>();
  const vendor = new Map<string, DashRow>();
  const monthly = { opex: Array.from({ length: 12 }, () => 0), capex: Array.from({ length: 12 }, () => 0) };
  let opex = 0;
  let capex = 0;
  let allocated = 0;
  let savingTarget = 0;
  let unknownVendor = 0;
  for (const r of rows) {
    const kind = r.item.kind;
    const a = annual(r.monthly);
    if (kind === 'opex') opex += a; else capex += a;
    r.monthly.forEach((m, i) => { monthly[kind][i]! += m; });
    if (r.item.allocation) allocated += a;
    savingTarget += r.saving;
    if (kind === 'opex') add(tip1, r.item.tip1, 'opex', a); else add(tip2, r.item.tip2, 'capex', a);
    if (r.item.vendor === null) unknownVendor += a; else add(vendor, r.item.vendor, kind, a);
  }
  const top = [...rows]
    .sort((x, y) => annual(y.monthly) - annual(x.monthly) || cmpName(x.item.name, y.item.name))
    .slice(0, opts.topN);
  return {
    opex, capex, allocated, savingTarget,
    byTip1: rank(tip1), byTip2: rank(tip2), byVendor: rank(vendor).slice(0, opts.vendorTopN),
    unknownVendor, top, monthly,
  };
}
