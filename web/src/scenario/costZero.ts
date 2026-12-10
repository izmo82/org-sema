// "Maliyeti sıfırla" onay kutusunun karar mantığı (saf). Kutu bir işlem üretir ya da hiçbir şey üretmez:
//  - işaretle: bayraksız kişi için setCostZero on:true; zaten işaretliyse işlem yok;
//  - işareti kaldır: yalnız kişi şu an bayraklıysa. Bayrağı bu senaryodaki tek (on:true) işlem koyduysa o işlem silinir
//    (değişiklik listesi temiz kalır, "geri alındı" satırı doğmaz); aksi halde on:false eklenir.
// Hiç sıfırlanmamış kişi için "geri alındı" üretilmez (no-op yok).
import type { Id, OpBody, ScenarioOp } from '@os/domain';
import { justDragged } from '../hospitals/dragDom.ts';

export type CostZeroEdit = { kind: 'add'; body: OpBody } | { kind: 'remove'; opId: string } | null;

export function costZeroEdit(ops: readonly ScenarioOp[], personId: Id, flagged: boolean, want: boolean): CostZeroEdit {
  if (want === flagged) return null;
  if (want) return { kind: 'add', body: { kind: 'setCostZero', personId, on: true } };
  const mine = ops.filter((o) => o.body.kind === 'setCostZero' && o.body.personId === personId);
  if (mine.length === 1 && mine[0]!.body.kind === 'setCostZero' && mine[0]!.body.on) return { kind: 'remove', opId: mine[0]!.id };
  return { kind: 'add', body: { kind: 'setCostZero', personId, on: false } };
}

/** Sunucuya gitmekte (bekleyen) setCostZero işlemi olan kişiler: kutu bu sürede kilitli (ikinci tıklama kaybolmaz). */
export function costZeroPending(ops: readonly ScenarioOp[], pending: ReadonlySet<string>): Set<Id> {
  const out = new Set<Id>();
  for (const o of ops) if (o.body.kind === 'setCostZero' && pending.has(o.id)) out.add(o.body.personId);
  return out;
}

/**
 * Sürükleme az önce bittiyse (bırakmanın ardından gelen tıklama etiketteki kutuyu değiştirmesin) çağrıyı yutar.
 * Kutu kontrollü olduğundan yutulan değişiklikte işaret aynı kalır; grup başlığındaki justDragged korumasıyla aynı kural.
 */
export function afterDragGuard<A extends unknown[]>(fn: (...a: A) => void): (...a: A) => void {
  return (...a) => { if (!justDragged()) fn(...a); };
}
