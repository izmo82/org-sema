// Kişi maliyeti önbelleği: aynı ücret girdisi (tip, tutar, teşvik) + parametre yılı + artış için annualCost bir kez
// hesaplanır. Senaryoda her sürüklemede tüm kişiler yeniden hesaplanmaz. Yalnız bellekte; anahtar ve değerler hiçbir
// yere yazılmaz.
import { annualCost, type AnnualCost, type PayrollParams } from '@os/cost';
import type { CostMap, OrgState } from '@os/domain';

const MAX_ENTRIES = 5000;

export interface CostCache {
  (s: OrgState, params: PayrollParams, raisePct?: number): CostMap;
  /** Test için: önbellekte bulunamayıp hesaplanan girdi sayısı. */
  misses(): number;
}

export function createCostCache(): CostCache {
  const store = new Map<string, AnnualCost>();
  // aynı yıl numarasıyla farklı parametre nesnesi (düzenlenen parametre) ayrı tutulur
  const paramIds = new WeakMap<PayrollParams, number>();
  let nextParam = 0;
  let misses = 0;
  const fn = ((s: OrgState, params: PayrollParams, raisePct?: number): CostMap => {
    let pid = paramIds.get(params);
    if (pid === undefined) {
      pid = ++nextParam;
      paramIds.set(params, pid);
    }
    const out: CostMap = new Map();
    for (const p of s.people) {
      if (!p.active) continue;
      if (p.costZeroed) { out.set(p.id, { months: null, annual: 0, monthlyAvg: 0 }); continue; }
      const key = `${pid}|${raisePct ?? 0}|${p.payType}|${p.payAmount}|${p.sgkIncentive ? 1 : 0}`;
      let c = store.get(key);
      if (!c) {
        misses++;
        c = annualCost({ payType: p.payType, amount: p.payAmount, incentive: p.sgkIncentive }, params, raisePct);
        if (store.size >= MAX_ENTRIES) store.clear();
        store.set(key, c);
      }
      out.set(p.id, c);
    }
    return out;
  }) as CostCache;
  fn.misses = () => misses;
  return fn;
}
