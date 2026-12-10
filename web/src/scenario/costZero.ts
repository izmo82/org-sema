// "Maliyeti sıfırla" onay kutusunun karar mantığı (saf). Kutu bir işlem üretir ya da hiçbir şey üretmez:
//  - işaretle: bayraksız kişi için setCostZero on:true; zaten işaretliyse işlem yok;
//  - işareti kaldır: yalnız kişi şu an bayraklıysa. Bayrağı bu senaryodaki tek (on:true) işlem koyduysa o işlem silinir
//    (değişiklik listesi temiz kalır, "geri alındı" satırı doğmaz); aksi halde on:false eklenir.
// Hiç sıfırlanmamış kişi için "geri alındı" üretilmez (no-op yok).
import type { Id, OpBody, ScenarioOp } from '@os/domain';

export type CostZeroEdit = { kind: 'add'; body: OpBody } | { kind: 'remove'; opId: string } | null;

export function costZeroEdit(ops: readonly ScenarioOp[], personId: Id, flagged: boolean, want: boolean): CostZeroEdit {
  if (want === flagged) return null;
  if (want) return { kind: 'add', body: { kind: 'setCostZero', personId, on: true } };
  const mine = ops.filter((o) => o.body.kind === 'setCostZero' && o.body.personId === personId);
  if (mine.length === 1 && mine[0]!.body.kind === 'setCostZero' && mine[0]!.body.on) return { kind: 'remove', opId: mine[0]!.id };
  return { kind: 'add', body: { kind: 'setCostZero', personId, on: false } };
}
