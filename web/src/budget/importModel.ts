// Bütçe yükleme sekmesinin saf modeli: önizleme yanıtının biçimi, soru sırası, elle tutar formu, cevap gövdeleri, düşen karar,
// uyarı grupları ve sürüm çifti. Önizleme tutar içerir: yalnız bileşen belleğinde durur (URL, localStorage, günlük yok).
import type { AmountSource, BudgetKind, Currency, Id, ManualAmount } from '@os/domain';
import { parseManualInput } from './itemModel.ts';
import type { BudgetVersionRow } from './data.ts';
import type { TrKey } from '../i18n/tr.ts';

// --- sunucu yanıtı (server/src/budget/preview.ts `BudgetPreview` ile aynı biçim) ---

export type DiscrepancyAnswer = { choice: 'computed' | 'excel' | 'exclude' } | { choice: 'manual'; manual: ManualAmount };

export interface SkippedRow { sheet: string; row: number; reason: 'negative' | 'unknownCurrency' | 'noFx' | 'noName' }
export interface WarningRow { sheet: string; row: number; code: 'capexMarkedOpex' | 'formulaNoResult' | 'notANumber' }

export interface HospitalQuestion { prefix: string; suggestion: Id | null; answer: Id | null }
export interface DiscrepancyQuestion {
  ref: string; name: string; hospitalPrefix: string; computed: number;
  /** null: korunan Excel kararının yeni dosyada Excel TL'si yok. */
  excel: number | null;
  answer: DiscrepancyAnswer | null;
}
export interface AmbiguousQuestion { ref: string; name: string; candidates: { id: Id; name: string; annual: number }[]; answer: Id | 'new' | null }

export interface ChangedRow { ref: string; id: Id; name: string; sheet: string; annual: number; previousAnnual: number; signatureChanged: boolean }
export interface RemovedRow { id: Id; name: string; hospitalId: Id; subLabel: string | null; annual: number; hasEdits: boolean }

export interface BudgetPreview {
  year: number;
  kind: BudgetKind;
  filename: string;
  counts: { sheets: number; items: number; skippedTemplate: number; unchanged: number };
  total: number;
  excelEmpty: { itemRef: string; name: string }[];
  skipped: SkippedRow[];
  warnings: WarningRow[];
  groups: {
    added: { ref: string; name: string; sheet: string; annual: number }[];
    changed: ChangedRow[];
    removed: RemovedRow[];
    ambiguous: { ref: string; name: string; sheet: string; annual: number }[];
  };
  questions: { hospital: HospitalQuestion[]; discrepancy: DiscrepancyQuestion[]; ambiguous: AmbiguousQuestion[] };
  /** Dosyada kuru olan döviz birimleri (TRY hariç). */
  fxCurrencies: Currency[];
  /** Önerisi olduğu için sorulmadan eşlenen önekler (eski sunucu yanıtında yok). */
  autoHospitals?: { prefix: string; hospitalId: Id; subLabel: string | null }[];
  /** Eşlemede kayıtlı önekler (açık cevap varsa cevaptaki hastane); "Değiştir" ile cevapla geçersiz kılınır. */
  mappedHospitals?: { prefix: string; hospitalId: Id; subLabel: string | null }[];
  answered: boolean;
}

/** POST .../preview yanıtı. */
export interface PreviewResponse { batchId: string; preview: BudgetPreview }
/** POST .../commit yanıtı: yalnız sayılar. */
export interface CommitResponse {
  versionId: string;
  counts: { items: number; added: number; changed: number; unchanged: number; removed: number; excluded: number };
}

type PrefixMap = { prefix: string; hospitalId: Id; subLabel: string | null }[];
const mapText = (a: PrefixMap, nameOf: (id: Id) => string): string | null =>
  a.length === 0 ? null : a.map((x) => `${x.prefix} → ${nameOf(x.hospitalId)}${x.subLabel ? ` (${x.subLabel})` : ''}`).join(', ');

/** "AH → Ana Hastane, KUH Hastane → Kuzey (KUH Hastane)"; otomatik eşleme yoksa null. */
export function autoHospitalText(p: Pick<BudgetPreview, 'autoHospitals'>, nameOf: (id: Id) => string): string | null {
  return mapText(p.autoHospitals ?? [], nameOf);
}

/** Kayıtlı eşlemeler, aynı biçimde; yoksa null. */
export function mappedHospitalText(p: Pick<BudgetPreview, 'mappedHospitals'>, nameOf: (id: Id) => string): string | null {
  return mapText(p.mappedHospitals ?? [], nameOf);
}

// --- sorular ---

export type QuestionKind = 'hospital' | 'discrepancy' | 'ambiguous';
/** `ref`: hastane sorusunda sayfa öneki, diğerlerinde satır ref'i (`sayfa!satır`, Task 3 tempId). */
export interface QuestionRef { kind: QuestionKind; ref: string }

/**
 * Bütün sorular sıralı (cevaplananlar dahil: ileri/geri gezinmek için). Sıra: hastane → fark (|hesaplanan − Excel|
 * büyükten küçüğe, eşitte dosya sırası) → belirsiz.
 */
export function questionList(p: BudgetPreview): QuestionRef[] {
  const gap = (q: DiscrepancyQuestion) => Math.abs(q.computed - (q.excel ?? 0));
  const disc = p.questions.discrepancy.map((q, i) => ({ q, i })).sort((a, b) => gap(b.q) - gap(a.q) || a.i - b.i);
  return [
    ...p.questions.hospital.map((q): QuestionRef => ({ kind: 'hospital', ref: q.prefix })),
    ...disc.map(({ q }): QuestionRef => ({ kind: 'discrepancy', ref: q.ref })),
    ...p.questions.ambiguous.map((q): QuestionRef => ({ kind: 'ambiguous', ref: q.ref })),
  ];
}

const isOpen = (p: BudgetPreview, q: QuestionRef): boolean => {
  switch (q.kind) {
    case 'hospital': return p.questions.hospital.find((x) => x.prefix === q.ref)?.answer === null;
    case 'discrepancy': return p.questions.discrepancy.find((x) => x.ref === q.ref)?.answer === null;
    case 'ambiguous': return p.questions.ambiguous.find((x) => x.ref === q.ref)?.answer === null;
  }
};

/** Cevapsız soru sayısı. */
export function openQuestions(p: BudgetPreview): number {
  return questionList(p).filter((q) => isOpen(p, q)).length;
}

/** Sıradaki cevapsız soru; yoksa null. */
export function nextQuestion(p: BudgetPreview): QuestionRef | null {
  return questionList(p).find((q) => isOpen(p, q)) ?? null;
}

/** "Onayla" yalnız bütün sorular cevaplanmışken ve iş sürmüyorken açıktır. */
export const canCommit = (p: BudgetPreview, busy: boolean): boolean => !busy && openQuestions(p) === 0;

/**
 * Hastane sorusunda açılır listenin değeri: yalnız sunucudaki cevap; cevapsızken boş (yer tutucu). Öneri seçili gösterilmez:
 * seçili görünse aynı seçeneğe yeniden tıklamak change üretmez ve soru açık kalırdı (öneri etiketle ve "Öneriyi kabul et" ile).
 */
export const hospitalChoice = (q: HospitalQuestion): Id | '' => q.answer ?? '';

// --- elle tutar formu ---

/** Sunucunun elle tutar üst sınırı (routes/budget.ts `manualSchema`): 100 milyar birim, sent. */
const MANUAL_MAX = 10_000_000_000_000;
const CURRENCIES: readonly Currency[] = ['TRY', 'USD', 'EUR', 'GBP'];

/**
 * Para birimi + yıllık tutar (tr-TR, ör. "30.000") + ay ('1'..'12' ya da 'even') → sunucunun elle tutarı; geçersizse 'invalid'.
 * Girilen değer hiçbir iletiye yazılmaz.
 */
export function manualFromForm(input: { currency: Currency; amount: string; month: string | 'even' }): ManualAmount | 'invalid' {
  if (!CURRENCIES.includes(input.currency)) return 'invalid';
  const r = parseManualInput(input.currency, input.amount, input.month);
  if (!r.ok || r.value.annualOrig > MANUAL_MAX) return 'invalid';
  return r.value;
}

/** Elle tutar için sunulan para birimleri: TL ve dosyada kuru olan döviz birimleri (`fxCurrencies`). */
export const manualCurrencies = (p: Pick<BudgetPreview, 'fxCurrencies'>): readonly Currency[] => ['TRY', ...p.fxCurrencies.filter((c) => c !== 'TRY')];

// --- cevap gövdeleri (POST .../answers) ---

export const answerBodies = {
  hospital: (prefix: string, hospitalId: Id) => ({ hospital: { [prefix]: hospitalId } }),
  discrepancy: (ref: string, answer: DiscrepancyAnswer) => ({ discrepancy: { [ref]: answer } }),
  ambiguous: (ref: string, to: Id | 'new') => ({ ambiguous: { [ref]: to } }),
  /** Kaldırılanı yeniyle eşle: gelen satır → mevcut kalem; null eşlemeyi kaldırır. */
  pair: (ref: string, existingId: Id | null) => ({ pairs: { [ref]: existingId } }),
};

// --- yeniden yükleme ---

/**
 * İmzası değişen eşleşmiş kalemin önceki kararı (çıkarıldı, elle, Excel TL) yeni dosyada düşmüş sayılır; önizleme bunu
 * ayrı bir alanla bildirmez, bu yüzden önceki karar yüklü bütçe kalemlerinden (aynı kimlik) okunur. Düşen yoksa null.
 */
export function droppedDecision(c: Pick<ChangedRow, 'id' | 'signatureChanged'>, items: readonly { id: Id; amountSource: AmountSource }[]): AmountSource | null {
  if (!c.signatureChanged) return null;
  const src = items.find((i) => i.id === c.id)?.amountSource;
  return src === 'excluded' || src === 'manual' || src === 'excel' ? src : null;
}

// --- atlanan satırlar ve uyarılar ---

const SKIPPED_ORDER: readonly SkippedRow['reason'][] = ['negative', 'unknownCurrency', 'noFx', 'noName'];
const WARNING_ORDER: readonly WarningRow['code'][] = ['formulaNoResult', 'notANumber', 'capexMarkedOpex'];

export interface IssueGroup {
  code: string;
  key: TrKey;
  count: number;
  /** Etkilenen satırların yeri (sayfa, satır); sunucu kalem adını bu satırlar için göndermez. */
  rows: { sheet: string; row: number }[];
}

/** Neden/kod başına sayı ve satır yerleri; sabit sırada, ham kod gösterilmez (`key` Türkçe metin anahtarıdır). */
export function groupIssues(rows: readonly SkippedRow[], mode: 'skipped'): IssueGroup[];
export function groupIssues(rows: readonly WarningRow[], mode: 'warning'): IssueGroup[];
export function groupIssues(rows: readonly (SkippedRow | WarningRow)[], mode: 'skipped' | 'warning'): IssueGroup[] {
  const order: readonly string[] = mode === 'skipped' ? SKIPPED_ORDER : WARNING_ORDER;
  const codeOf = (r: SkippedRow | WarningRow): string => ('reason' in r ? r.reason : r.code);
  const known = new Set(order);
  // sunucuya sonradan eklenen kod sona eklenir (metin kapsamı testi anahtarın varlığını zorunlu kılar)
  const extra = [...new Set(rows.map(codeOf))].filter((c) => !known.has(c));
  return [...order, ...extra].flatMap((code) => {
    const hit = rows.filter((r) => codeOf(r) === code);
    return hit.length === 0
      ? []
      : [{ code, key: `budget.import.${mode}.${code}` as TrKey, count: hit.length, rows: hit.map((r) => ({ sheet: r.sheet, row: r.row })) }];
  });
}

// --- sürümler ---

/** İki sürümü eski → yeni sırala (fark ucu a = eski, b = yeni); aynı sürüm, bilinmeyen sürüm ya da farklı tür null. */
export function orderDiffPair(versions: readonly Pick<BudgetVersionRow, 'id' | 'kind' | 'committedAt'>[], x: string, y: string): { a: string; b: string } | null {
  if (x === y) return null;
  const vx = versions.find((v) => v.id === x);
  const vy = versions.find((v) => v.id === y);
  if (!vx || !vy || vx.kind !== vy.kind) return null;
  const older = Date.parse(vx.committedAt) <= Date.parse(vy.committedAt);
  return older ? { a: x, b: y } : { a: y, b: x };
}
