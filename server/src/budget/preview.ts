// Bütçe yükleme önizlemesi: ayrıştırılmış dosya + birikmiş cevaplar + veritabanındaki mevcut kalemler → önizleme ve onay planı.
// Önizleme her çağrıda baştan hesaplanır (R3: hastane cevabı eşleşme anahtarını ve soruları değiştirir).
// Tutarlar yalnız yanıtta ve şifreli yükte; günlüğe, hata iletisine ve denetime yazılmaz.
import {
  annual, computeMonthly, discrepancy, hasRate, keepDecision, manualMonthly, matchKey, normName, planReimport, sourceSignature,
  type AmountSource, type BudgetKind, type Currency, type Existing, type FxTable, type Id, type Incoming, type ManualAmount,
  type SourceRow,
} from '@os/domain';
import { AppError } from '../errors.ts';
import { loadBudget, putHospitalMap, toBudgetItem, type BudgetItemRow, type HospitalMapEntry } from '../repo/budget.ts';
import type { Queryable } from '../db.ts';
import type { BudgetSkipped, BudgetWarning, ParsedBudget } from './parse.ts';

const MONTHS = 12;
const ZEROS = (): number[] => Array.from({ length: MONTHS }, () => 0);
const FOREIGN: readonly Currency[] = ['USD', 'EUR', 'GBP'];

export type DiscrepancyAnswer =
  | { choice: 'computed' | 'excel' | 'exclude' }
  | { choice: 'manual'; manual: ManualAmount };

/** Birikmiş cevaplar; anahtarlar dosyadaki önek ya da satır ref'i (`sayfa!satır`). */
export interface BudgetAnswers {
  hospital: Record<string, Id>;
  discrepancy: Record<string, DiscrepancyAnswer>;
  ambiguous: Record<string, Id | 'new'>;
  /** Elle eşleme: gelen satır → mevcut kalem kimliği. */
  pairs: Record<string, Id>;
}

/** Şifreli yükün içeriği. */
export interface BatchContent {
  parsed: ParsedBudget;
  filename: string;
  answers: BudgetAnswers;
}

export interface BudgetPreview {
  year: number;
  kind: BudgetKind;
  filename: string;
  counts: { sheets: number; items: number; skippedTemplate: number; unchanged: number };
  /** Kararlar uygulanmış toplam (kuruş); çıkarılanlar hariç, cevapsız fark hesaplanan sayılır. */
  total: number;
  excelEmpty: { itemRef: string; name: string }[];
  skipped: BudgetSkipped[];
  warnings: BudgetWarning[];
  groups: {
    added: { ref: string; name: string; sheet: string; annual: number }[];
    changed: { ref: string; id: Id; name: string; sheet: string; annual: number; previousAnnual: number; signatureChanged: boolean }[];
    /** Düzenlemesi olanlar önce. */
    removed: { id: Id; name: string; hospitalId: Id; subLabel: string | null; annual: number; hasEdits: boolean }[];
    ambiguous: { ref: string; name: string; sheet: string; annual: number }[];
  };
  questions: {
    hospital: { prefix: string; suggestion: Id | null; answer: Id | null }[];
    /** Farkı büyükten küçüğe. `excel` null: korunan Excel kararının yeni dosyada Excel TL'si yok. */
    discrepancy: { ref: string; name: string; hospitalPrefix: string; computed: number; excel: number | null; answer: DiscrepancyAnswer | null }[];
    ambiguous: { ref: string; name: string; candidates: { id: Id; name: string; annual: number }[]; answer: Id | 'new' | null }[];
  };
  /** Önerisi olduğu için sorulmadan eşlenen önekler (onayda eşleme tablosuna yazılır); sayfa sırasıyla. */
  autoHospitals?: { prefix: string; hospitalId: Id; subLabel: string | null }[];
  /** Eşlemede kayıtlı önekler (bu dosyadakiler); açık cevap varsa cevaptaki hastane. */
  mappedHospitals?: { prefix: string; hospitalId: Id; subLabel: string | null }[];
  /** Dosyada 12 aylık kuru olan döviz birimleri (TRY hariç; elle tutar formu için). Tutar içermez. */
  fxCurrencies: Currency[];
  answered: boolean;
}

/** Onayda yazılacak kalem. */
export interface ItemPlan {
  ref: string;
  row: SourceRow;
  hospitalId: Id;
  subLabel: string | null;
  group: 'added' | 'changed' | 'unchanged';
  matchId: Id | null;
  orig: number[];
  computed: number[];
  excel: number[] | null;
  source: AmountSource;
  manual: ManualAmount | null;
  monthly: number[];
  /** now: bu yüklemede verildi; keep: önceki karar (sürümü korunur); auto: kural, soru yok (sürüm yok). */
  decided: 'now' | 'keep' | 'auto';
  signature: string;
  key: string;
}

export interface CommitPlan {
  items: ItemPlan[];
  removed: Id[];
  hospitalAnswers: HospitalMapEntry[];
}

export interface PreviewContext {
  hospitals: { id: Id; code: string; name: string }[];
  map: HospitalMapEntry[];
  /** Yıl + tür, kaldırılmamış kalemler. */
  existing: BudgetItemRow[];
  aliases: Map<string, string>;
  currentVersionId: Id | null;
}

// --- yardımcılar ---

const own = <T>(rec: Record<string, T>, k: string): T | undefined =>
  Object.prototype.hasOwnProperty.call(rec, k) ? rec[k] : undefined;

export const emptyAnswers = (): BudgetAnswers => ({
  hospital: Object.create(null) as Record<string, Id>,
  discrepancy: Object.create(null) as Record<string, DiscrepancyAnswer>,
  ambiguous: Object.create(null) as Record<string, Id | 'new'>,
  pairs: Object.create(null) as Record<string, Id>,
});

/** Satır ref'i: aynı dosyada her yeniden hesapta aynı. */
export const refOf = (r: SourceRow): string => `${r.sheet}!${r.row}`;

/**
 * Açıklayıcı alanların kararlı birleşimi (planReimport `descriptor`): iki taraf için aynı yardımcı.
 * Tutar ve kur girmez; `details` anahtar sırasına göre.
 */
export function descriptorOf(d: {
  name: string; costCenter: string; tip1Source: string; tip2Source: string; vendorSource: string | null;
  priority: string | null; runGrow: string | null; sheetGroup: string; details: Record<string, string>;
}): string {
  const details = Object.keys(d.details).sort().map((k) => [k, d.details[k]]);
  return JSON.stringify([d.name, d.costCenter, d.tip1Source, d.tip2Source, d.vendorSource, d.priority, d.runGrow, d.sheetGroup, details]);
}

const SPECIAL_CODES = new Map([['iah', 'izah'], ['vet', 'veta']]);
const KUH_SUBS = new Set(['kuh hastane', 'kuh egitim']);

/** Hastane önerisi: kod; KUH Hastane/Eğitim → KUH (alt etiket = önek); IAH → İZAH; VET → VETA; yoksa ada göre. */
export function suggestHospital(prefix: string, hospitals: PreviewContext['hospitals']): { id: Id; subLabel: string | null } | null {
  const p = normName(prefix);
  const byCode = (c: string) => hospitals.find((h) => normName(h.code) === c);
  const direct = byCode(p);
  if (direct) return { id: direct.id, subLabel: null };
  if (KUH_SUBS.has(p)) {
    const k = byCode('kuh');
    if (k) return { id: k.id, subLabel: prefix.trim() };
  }
  const special = SPECIAL_CODES.get(p);
  if (special) {
    const s = byCode(special);
    if (s) return { id: s.id, subLabel: null };
  }
  const byName = hospitals.find((h) => normName(h.name) === p);
  return byName ? { id: byName.id, subLabel: null } : null;
}

const hasEdits = (r: BudgetItemRow): boolean =>
  r.tip1_override !== null || r.tip2_override !== null || r.vendor_override !== null || r.allocation !== null || r.saving !== null;

/** Cevabı uygular; geçersizse (Excel TL yok, kur yok) null: cevapsız sayılır. */
function applyAnswer(a: DiscrepancyAnswer, computed: number[], excel: number[] | null, fx: FxTable): Pick<ItemPlan, 'source' | 'manual' | 'monthly'> | null {
  switch (a.choice) {
    case 'computed': return { source: 'computed', manual: null, monthly: [...computed] };
    case 'excel': return excel ? { source: 'excel', manual: null, monthly: [...excel] } : null;
    case 'exclude': return { source: 'excluded', manual: null, monthly: ZEROS() };
    case 'manual':
      return hasRate(fx, a.manual.currency) ? { source: 'manual', manual: a.manual, monthly: manualMonthly(a.manual, fx).tl } : null;
  }
}

// --- veritabanı bağlamı ---

export async function loadPreviewContext(q: Queryable, year: number, kind: BudgetKind): Promise<PreviewContext> {
  const hospitals = (await q.query<{ id: string; code: string; name: string }>('select id, code, name from hospitals order by sort_order, code')).rows;
  const map = (await q.query<{ sheet_prefix: string; hospital_id: string; sub_label: string | null }>(
    'select sheet_prefix, hospital_id, sub_label from budget_hospital_map')).rows
    .map((r) => ({ sheetPrefix: r.sheet_prefix, hospitalId: r.hospital_id, subLabel: r.sub_label }));
  const state = await loadBudget(q, year);
  return {
    hospitals, map,
    // Kaynak sırası: `seq` (onayda dosya sırasıyla eklenir). Birebir ikizler planReimport'ta bu sırayla eşleşir.
    existing: state.items.filter((i) => i.kind === kind).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)), aliases: state.aliases,
    currentVersionId: state.versions[kind]?.id ?? null,
  };
}

/** Güncel sürüm kimliği (yıl + tür) ya da null. */
export async function currentVersionId(q: Queryable, year: number, kind: BudgetKind): Promise<Id | null> {
  return (await q.query<{ id: string }>('select id from budget_versions where year = $1 and kind = $2 and is_current', [year, kind])).rows[0]?.id ?? null;
}

// --- cevap doğrulama ---

export interface AnswersInput {
  hospital?: Record<string, Id>;
  discrepancy?: Record<string, DiscrepancyAnswer>;
  ambiguous?: Record<string, Id | 'new'>;
  pairs?: Record<string, Id | null>;
}

/**
 * Yeni cevapları doğrular ve biriktirir. Bilinmeyen önek/ref ya da kimlik 400 `budgetInvalidAnswer`;
 * kuru olmayan para biriminde elle tutar 400 `budgetNoFx`; Excel TL'si olmayan satırda Excel seçimi 400 `noExcelAmount`.
 */
export function mergeAnswers(content: BatchContent, input: AnswersInput, ctx: PreviewContext): void {
  const { parsed } = content;
  const refs = new Map(parsed.rows.map((r) => [refOf(r), r]));
  const prefixes = new Set(parsed.prefixes);
  const hospitalIds = new Set(ctx.hospitals.map((h) => h.id));
  const existingIds = new Set(ctx.existing.map((e) => e.id));
  const invalid = () => new AppError(400, 'budgetInvalidAnswer');
  const a = content.answers;

  for (const [prefix, id] of Object.entries(input.hospital ?? {})) {
    if (!prefixes.has(prefix) || !hospitalIds.has(id)) throw invalid();
    a.hospital[prefix] = id;
  }
  for (const [ref, ans] of Object.entries(input.discrepancy ?? {})) {
    const row = refs.get(ref);
    if (!row) throw invalid();
    if (ans.choice === 'excel' && row.excelTry === null) throw new AppError(400, 'noExcelAmount');
    if (ans.choice === 'manual' && !hasRate(parsed.fx, ans.manual.currency)) throw new AppError(400, 'budgetNoFx');
    a.discrepancy[ref] = ans;
  }
  for (const [ref, ans] of Object.entries(input.ambiguous ?? {})) {
    if (!refs.has(ref) || (ans !== 'new' && !existingIds.has(ans))) throw invalid();
    a.ambiguous[ref] = ans;
  }
  for (const [ref, id] of Object.entries(input.pairs ?? {})) {
    if (!refs.has(ref)) throw invalid();
    if (id === null) {
      delete a.pairs[ref];
      continue;
    }
    if (!existingIds.has(id)) throw invalid();
    a.pairs[ref] = id;
  }
}

/** JSON'dan okunan cevapları prototipsiz nesnelere taşır. */
export function reviveAnswers(a: BudgetAnswers): BudgetAnswers {
  const out = emptyAnswers();
  for (const k of ['hospital', 'discrepancy', 'ambiguous', 'pairs'] as const) {
    for (const [key, v] of Object.entries(a[k] ?? {})) (out[k] as Record<string, unknown>)[key] = v;
  }
  return out;
}

// --- hesap ---

interface Row {
  ref: string;
  row: SourceRow;
  orig: number[];
  computed: number[];
  annual: number;
  excel: number[] | null;
  signature: string;
  descriptor: string;
  resolved: { hospitalId: Id; subLabel: string | null } | null;
  key: string;
}

export function computePreview(content: BatchContent, ctx: PreviewContext, year: number): { preview: BudgetPreview; plan: CommitPlan } {
  const { parsed, answers } = content;
  const fx = parsed.fx;
  const hospitalIds = new Set(ctx.hospitals.map((h) => h.id));

  // 1) Önekler → hastane. Eşlemede kayıtlıysa ya da önerisi varsa soru yok (öneri onayda eşlemeye yazılır); yalnız ikisi de
  //    olmayan önek sorulur. Açıkça verilmiş geçerli cevap kayıtlı eşlemenin ve önerinin önüne geçer (F2): onayda eşleme
  //    güncellenir, eski eşlemedeki kalemler yeni hastaneye taşınır (aşağıda `moves`).
  const mapByNorm = new Map(ctx.map.map((e) => [normName(e.sheetPrefix), e]));
  const resolved = new Map<string, { hospitalId: Id; subLabel: string | null }>();
  const hospitalQs: BudgetPreview['questions']['hospital'] = [];
  const hospitalAnswers: HospitalMapEntry[] = [];
  const autoHospitals: NonNullable<BudgetPreview['autoHospitals']> = [];
  const mappedHospitals: NonNullable<BudgetPreview['mappedHospitals']> = [];
  const moves: { from: { hospitalId: Id; subLabel: string | null }; to: { hospitalId: Id; subLabel: string | null } }[] = [];
  for (const prefix of parsed.prefixes) {
    const stored = mapByNorm.get(normName(prefix));
    const m = stored && hospitalIds.has(stored.hospitalId) ? stored : null;
    const sug = suggestHospital(prefix, ctx.hospitals);
    const given = own(answers.hospital, prefix);
    const answer = given !== undefined && hospitalIds.has(given) ? given : null;
    const base = m ? { hospitalId: m.hospitalId, subLabel: m.subLabel } : sug ? { hospitalId: sug.id, subLabel: sug.subLabel } : null;
    if (base === null) {
      hospitalQs.push({ prefix, suggestion: null, answer });
      if (answer !== null) {
        resolved.set(prefix, { hospitalId: answer, subLabel: null });
        hospitalAnswers.push({ sheetPrefix: prefix, hospitalId: answer, subLabel: null });
      }
      continue;
    }
    let to = base;
    if (answer !== null) {
      const subLabel = m && m.hospitalId === answer ? m.subLabel : sug && sug.id === answer ? sug.subLabel : null;
      to = { hospitalId: answer, subLabel };
      if (to.hospitalId !== base.hospitalId || to.subLabel !== base.subLabel) moves.push({ from: base, to });
    }
    resolved.set(prefix, to);
    if (m) {
      mappedHospitals.push({ prefix, hospitalId: to.hospitalId, subLabel: to.subLabel });
      if (answer !== null) hospitalAnswers.push({ sheetPrefix: prefix, hospitalId: to.hospitalId, subLabel: to.subLabel });
    } else {
      autoHospitals.push({ prefix, hospitalId: to.hospitalId, subLabel: to.subLabel });
      hospitalAnswers.push({ sheetPrefix: prefix, hospitalId: to.hospitalId, subLabel: to.subLabel });
    }
  }
  // Taşınan eşlemenin eski hastane/etiket çifti bu dosyada başka bir önek tarafından kullanılıyorsa kalemler taşınmaz.
  const stillUsed = new Set([...resolved.values()].map((v) => `${v.hospitalId}\u0000${v.subLabel ?? ''}`));
  const moveOf = new Map<string, { hospitalId: Id; subLabel: string | null }>();
  for (const mv of moves) {
    const fk = `${mv.from.hospitalId}\u0000${mv.from.subLabel ?? ''}`;
    if (!stillUsed.has(fk)) moveOf.set(fk, mv.to);
  }

  // 2) Gelen satırlar. Hastanesi belli olmayanın anahtarı yok (R3): eşleşme ve fark sorusu cevaptan sonra.
  const rows: Row[] = parsed.rows.map((row) => {
    const { orig, tl } = computeMonthly(row, fx);
    const res = resolved.get(row.prefix) ?? null;
    return {
      ref: refOf(row), row, orig, computed: tl, annual: annual(tl), excel: row.excelTry,
      signature: sourceSignature(row),
      descriptor: descriptorOf({
        name: row.name, costCenter: row.costCenter, tip1Source: row.tip1, tip2Source: row.tip2, vendorSource: row.vendor,
        priority: row.priority, runGrow: row.runGrow, sheetGroup: row.sheetGroup, details: row.details,
      }),
      resolved: res,
      key: res ? matchKey({ kind: row.kind, hospitalId: res.hospitalId, subLabel: res.subLabel, sheetGroup: row.sheetGroup, costCenter: row.costCenter, name: row.name }) : '',
    };
  });
  const ready = rows.filter((r) => r.resolved !== null);
  const byRef = new Map(ready.map((r) => [r.ref, r]));

  // 3) Mevcut kalemlerle eşleştirme.
  const exById = new Map(ctx.existing.map((e) => [e.id, e]));
  const existing: Existing[] = ctx.existing.map((e) => {
    const mv = moveOf.get(`${e.hospital_id}\u0000${e.sub_label ?? ''}`);
    return { e, mv };
  }).map(({ e, mv }) => ({
    id: e.id,
    key: matchKey({ kind: e.kind, hospitalId: mv ? mv.hospitalId : e.hospital_id, subLabel: mv ? mv.subLabel : e.sub_label, sheetGroup: e.sheet_group, costCenter: e.cost_center, name: e.name }),
    annual: annual(e.monthly_computed),
    signature: e.signature,
    descriptor: descriptorOf({
      name: e.name, costCenter: e.cost_center, tip1Source: e.tip1_source, tip2Source: e.tip2_source, vendorSource: e.vendor_source,
      priority: e.priority, runGrow: e.run_grow, sheetGroup: e.sheet_group, details: e.details,
    }),
    amountSource: e.amount_source,
    hasEdits: hasEdits(e),
  }));
  const incoming: Incoming[] = ready.map((r) => ({ tempId: r.ref, key: r.key, annual: r.annual, signature: r.signature, descriptor: r.descriptor }));
  const pairs: Record<string, Id> = Object.create(null) as Record<string, Id>;
  for (const [ref, id] of Object.entries(answers.pairs)) if (byRef.has(ref)) pairs[ref] = id;
  const ambAnswers: Record<string, Id | 'new'> = Object.create(null) as Record<string, Id | 'new'>;
  for (const [ref, v] of Object.entries(answers.ambiguous)) if (byRef.has(ref)) ambAnswers[ref] = v;

  // Belirsiz soruları cevapsız planla bulunur (cevap verilince soru listede kalır); sonuç cevaplı plandır.
  const asked = planReimport(existing, incoming, pairs, Object.create(null) as Record<string, Id | 'new'>);
  const plan = planReimport(existing, incoming, pairs, ambAnswers);
  const stillAmbiguous = new Set(plan.ambiguous.map((x) => x.tempId));
  const ambiguousQs: BudgetPreview['questions']['ambiguous'] = [];
  const candidateEntry = (id: Id) => {
    const e = exById.get(id)!;
    return { id, name: e.name, annual: annual(e.monthly_try) };
  };
  // Cevabın gerçekten uygulandığı sonuç: 'new' → yeni; kimlik → o kalemle eşleşti.
  const addedSet = new Set(plan.added);
  const matchedTo = new Map<string, Id>([...plan.changed, ...plan.unchanged].map((x) => [x.tempId, x.id]));
  const seenAmb = new Set<string>();
  for (const x of [...asked.ambiguous, ...plan.ambiguous]) {
    if (seenAmb.has(x.tempId)) continue;
    seenAmb.add(x.tempId);
    const given = own(ambAnswers, x.tempId);
    const applied = given !== undefined && (given === 'new' ? addedSet.has(x.tempId) : matchedTo.get(x.tempId) === given);
    // Başka bir cevapla kendiliğinden çözülen (aday tek kaldı) soru listeden düşer.
    if (!stillAmbiguous.has(x.tempId) && !applied) continue;
    ambiguousQs.push({ ref: x.tempId, name: byRef.get(x.tempId)!.row.name, candidates: x.candidates.map(candidateEntry), answer: applied ? given! : null });
  }

  // 4) Tutar kararları.
  const match = new Map<string, { id: Id; signatureChanged: boolean; group: 'changed' | 'unchanged' }>();
  for (const c of plan.changed) match.set(c.tempId, { id: c.id, signatureChanged: c.signatureChanged, group: 'changed' });
  for (const u of plan.unchanged) match.set(u.tempId, { id: u.id, signatureChanged: false, group: 'unchanged' });
  const discrepancyQs: (BudgetPreview['questions']['discrepancy'][number] & { diff: number; order: number })[] = [];
  const excelEmpty: BudgetPreview['excelEmpty'] = [];
  const items: ItemPlan[] = [];
  const decidedAnnual = new Map<string, number>();

  ready.forEach((r, order) => {
    if (stillAmbiguous.has(r.ref)) return; // cevap gelene kadar karar yok; toplamda hesaplanan sayılır
    const m = match.get(r.ref) ?? null;
    const base = {
      ref: r.ref, row: r.row, hospitalId: r.resolved!.hospitalId, subLabel: r.resolved!.subLabel,
      group: m ? m.group : ('added' as const), matchId: m ? m.id : null, orig: r.orig, computed: r.computed, excel: r.excel,
      signature: r.signature, key: r.key,
    };
    const ask = (): ItemPlan => {
      const ex = r.excel === null ? null : annual(r.excel);
      const given = own(answers.discrepancy, r.ref);
      const applied = given ? applyAnswer(given, r.computed, r.excel, fx) : null;
      discrepancyQs.push({
        ref: r.ref, name: r.row.name, hospitalPrefix: r.row.prefix, computed: r.annual, excel: ex, answer: applied ? given! : null,
        diff: Math.abs(r.annual - (ex ?? 0)), order,
      });
      return applied
        ? { ...base, ...applied, decided: 'now' }
        : { ...base, source: 'computed', manual: null, monthly: [...r.computed], decided: 'now' };
    };
    let item: ItemPlan;
    if (!m || m.signatureChanged) {
      // Yeni ya da imzası değişen: fark kuralı yeniden uygulanır.
      const d = discrepancy(r.annual, r.excel === null ? null : annual(r.excel));
      if (d === 'ask') item = ask();
      else {
        if (d === 'excelEmpty') excelEmpty.push({ itemRef: r.ref, name: r.row.name });
        item = { ...base, source: 'computed', manual: null, monthly: [...r.computed], decided: 'auto' };
      }
    } else {
      // İmzası aynı: önceki karar sorulmadan korunur (keepDecision); computed her zaman yeni kurla.
      const prev = exById.get(m.id)!;
      const keep = (p: Pick<ItemPlan, 'source' | 'manual' | 'monthly'>): ItemPlan => ({ ...base, ...p, decided: 'keep' });
      if (!keepDecision(prev.amount_source, m.signatureChanged)) {
        item = keep({ source: 'computed', manual: null, monthly: [...r.computed] });
      } else if (prev.amount_source === 'excluded') {
        item = keep({ source: 'excluded', manual: null, monthly: ZEROS() });
      } else if (prev.amount_source === 'excel') {
        // Yeni dosyada Excel TL'si yoksa korunamaz: yeniden sorulur.
        item = r.excel ? keep({ source: 'excel', manual: null, monthly: [...r.excel] }) : ask();
      } else {
        // Korunan elle karar yeni dosyanın kurlarıyla (planlama kararı 12); kur yoksa yeniden sorulur.
        item = prev.manual && hasRate(fx, prev.manual.currency)
          ? keep({ source: 'manual', manual: prev.manual, monthly: manualMonthly(prev.manual, fx).tl })
          : ask();
      }
    }
    items.push(item);
    decidedAnnual.set(r.ref, annual(item.monthly));
  });

  // 5) Kaldırılanlar: belirsiz adaylar hariç (Task 3 kararı); hastane sorusu açıkken yalnız çözülmüş hastanelerinki.
  const candidates = new Set(plan.ambiguous.flatMap((x) => x.candidates));
  const unresolvedOpen = hospitalQs.some((q) => q.answer === null);
  const targetHospitals = new Set([...resolved.values()].map((v) => v.hospitalId));
  const removedVisible = plan.removed
    .filter((x) => !candidates.has(x.id))
    .filter((x) => !unresolvedOpen || targetHospitals.has(exById.get(x.id)!.hospital_id))
    .map((x) => {
      const e = exById.get(x.id)!;
      return { id: x.id, name: e.name, hospitalId: e.hospital_id, subLabel: e.sub_label, annual: annual(e.monthly_try), hasEdits: x.hasEdits };
    })
    .sort((a, b) => Number(b.hasEdits) - Number(a.hasEdits) || a.name.localeCompare(b.name, 'tr'));

  const annualOf = (ref: string): number => decidedAnnual.get(ref) ?? rows.find((r) => r.ref === ref)!.annual;
  const total = rows.reduce((s, r) => s + (decidedAnnual.get(r.ref) ?? r.annual), 0);

  discrepancyQs.sort((a, b) => b.diff - a.diff || a.order - b.order);
  const answered = hospitalQs.every((q) => q.answer !== null)
    && discrepancyQs.every((q) => q.answer !== null)
    && ambiguousQs.every((q) => q.answer !== null)
    && plan.ambiguous.length === 0;

  const preview: BudgetPreview = {
    year,
    kind: parsed.kind,
    filename: content.filename,
    counts: { sheets: parsed.sheets, items: parsed.rows.length, skippedTemplate: parsed.skippedTemplate, unchanged: plan.unchanged.length },
    total,
    excelEmpty,
    skipped: parsed.skipped,
    warnings: parsed.warnings,
    groups: {
      added: plan.added.map((ref) => {
        const r = byRef.get(ref)!;
        return { ref, name: r.row.name, sheet: r.row.sheet, annual: annualOf(ref) };
      }),
      changed: plan.changed.map((c) => {
        const r = byRef.get(c.tempId)!;
        return {
          ref: c.tempId, id: c.id, name: r.row.name, sheet: r.row.sheet, annual: annualOf(c.tempId),
          previousAnnual: annual(exById.get(c.id)!.monthly_try), signatureChanged: c.signatureChanged,
        };
      }),
      removed: removedVisible,
      ambiguous: plan.ambiguous.map((x) => {
        const r = byRef.get(x.tempId)!;
        return { ref: x.tempId, name: r.row.name, sheet: r.row.sheet, annual: r.annual };
      }),
    },
    questions: {
      hospital: hospitalQs,
      discrepancy: discrepancyQs.map(({ diff: _d, order: _o, ...q }) => q),
      ambiguous: ambiguousQs,
    },
    autoHospitals,
    mappedHospitals,
    fxCurrencies: FOREIGN.filter((c) => hasRate(fx, c)),
    answered,
  };
  return { preview, plan: { items, removed: plan.removed.map((x) => x.id), hospitalAnswers } };
}

/** Önizlemenin denetim/özet sayıları (tutar yok). */
export function previewCounts(p: BudgetPreview): Record<string, number | boolean> {
  return {
    items: p.counts.items,
    added: p.groups.added.length,
    changed: p.groups.changed.length,
    unchanged: p.counts.unchanged,
    removed: p.groups.removed.length,
    ambiguous: p.groups.ambiguous.length,
    skipped: p.skipped.length,
    warnings: p.warnings.length,
    hospitalQuestions: p.questions.hospital.length,
    discrepancyQuestions: p.questions.discrepancy.length,
    ambiguousQuestions: p.questions.ambiguous.length,
    answered: p.answered,
  };
}

// --- onay ---

const pad = (n: number): string => String(n).padStart(2, '0');
/** Bugün (Europe/Istanbul), GG.AA.YYYY. */
function trToday(): string {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date()).split('-');
  return `${d}.${m}.${y}`;
}

export interface CommitCounts { items: number; added: number; changed: number; unchanged: number; removed: number; excluded: number }

/**
 * Onay planını yazar (çağıran `lockBudget` aldı ve transaction içinde): yeni sürüm + kurlar, eski sürüm güncel değil,
 * kalemler (eşleşen güncellenir; düzenleme, dağıtım, tasarruf korunur), kaldırılanlar işaretlenir (dağıtım/tasarruf silinir),
 * hastane cevapları eşlemeye, sürüm anlık görüntüsü ve özeti.
 */
export async function writeCommit(
  c: Queryable,
  o: { year: number; kind: BudgetKind; filename: string; actorId: Id; fx: FxTable; plan: CommitPlan; ctx: PreviewContext },
): Promise<{ versionId: Id; counts: CommitCounts; savingsClamped: number }> {
  const base = o.filename.replace(/\.xlsx$/i, '').trim();
  const label = `${base} (${trToday()})`;
  await c.query('update budget_versions set is_current = false where year = $1 and kind = $2 and is_current', [o.year, o.kind]);
  const versionId = (await c.query<{ id: string }>(
    `insert into budget_versions(year, kind, label, source_filename, committed_by, is_current) values ($1, $2, $3, $4, $5, true) returning id`,
    [o.year, o.kind, label, o.filename, o.actorId])).rows[0]!.id;

  for (const cur of FOREIGN) {
    if (!hasRate(o.fx, cur)) continue;
    for (let i = 0; i < MONTHS; i++) {
      await c.query('insert into budget_fx_rates(version_id, currency, month, rate_micro) values ($1, $2, $3, $4)', [versionId, cur, i + 1, o.fx[cur][i]]);
    }
  }

  const prevById = new Map(o.ctx.existing.map((e) => [e.id, e]));
  for (const it of o.plan.items) {
    const r = it.row;
    const prev = it.matchId ? prevById.get(it.matchId)! : null;
    const decidedVersion = it.decided === 'now' ? versionId : it.decided === 'keep' ? prev?.amount_decided_version_id ?? null : null;
    const values = [
      it.hospitalId, it.subLabel, r.sheetGroup, r.costCenter, r.name, r.tip1, r.tip2, r.vendor, r.priority, r.runGrow, r.currency,
      JSON.stringify(r.details), it.orig, it.computed, it.excel, it.monthly, it.source, it.manual === null ? null : JSON.stringify(it.manual),
      decidedVersion, it.signature, it.key, versionId,
    ];
    if (it.matchId) {
      await c.query(
        `update budget_items set hospital_id = $1, sub_label = $2, sheet_group = $3, cost_center = $4, name = $5, tip1_source = $6,
           tip2_source = $7, vendor_source = $8, priority = $9, run_grow = $10, currency = $11, details = $12, monthly_orig = $13,
           monthly_computed = $14, excel_monthly_try = $15, monthly_try = $16, amount_source = $17, manual = $18,
           amount_decided_version_id = $19, signature = $20, match_key = $21, last_version_id = $22
         where id = $23`, [...values, it.matchId]);
    } else {
      await c.query(
        `insert into budget_items(hospital_id, sub_label, sheet_group, cost_center, name, tip1_source, tip2_source, vendor_source, priority,
           run_grow, currency, details, monthly_orig, monthly_computed, excel_monthly_try, monthly_try, amount_source, manual,
           amount_decided_version_id, signature, match_key, first_version_id, last_version_id, year, kind)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $22, $23, $24)`,
        [...values, o.year, o.kind]);
    }
  }

  // Yıllığı düşen kalemin tutar tasarrufu yeni yıllığı aşamaz (PUT /amount ile aynı kural): kısılır, yıllık 0 ise silinir.
  // Çıkarılan kalem dokunulmaz (geri alınınca yeniden denetlenir); yüzde tasarruf etkilenmez.
  let savingsClamped = 0;
  for (const it of o.plan.items) {
    if (!it.matchId || it.source === 'excluded') continue;
    const newAnnual = annual(it.monthly);
    const res = newAnnual > 0
      ? await c.query(`update budget_savings set value = $2 where item_id = $1 and mode = 'amount' and value > $2`, [it.matchId, newAnnual])
      : await c.query(`delete from budget_savings where item_id = $1 and mode = 'amount'`, [it.matchId]);
    savingsClamped += res.rowCount ?? 0;
  }

  if (o.plan.removed.length > 0) {
    await c.query('update budget_items set removed_in_version_id = $1 where id = any($2::uuid[])', [versionId, o.plan.removed]);
    await c.query('delete from budget_allocations where item_id = any($1::uuid[])', [o.plan.removed]);
    await c.query('delete from budget_savings where item_id = any($1::uuid[])', [o.plan.removed]);
  }
  await putHospitalMap(c, o.plan.hospitalAnswers);

  // Anlık görüntü: sonraki sürüm farkları için kalem başına kimlik, ad, hastane, tip, firma, yıllık TL ve karar (karar 7).
  const after = (await loadBudget(c, o.year)).items.filter((i) => i.kind === o.kind).map((r) => toBudgetItem(r, o.ctx.aliases));
  const snapshot = after.map((i) => ({
    id: i.id, name: i.name, kind: i.kind, hospitalId: i.hospitalId, subLabel: i.subLabel, tip1: i.tip1, tip2: i.tip2, vendor: i.vendor,
    annual: annual(i.monthly), amountSource: i.amountSource,
  }));
  const counts: CommitCounts = {
    items: o.plan.items.length,
    added: o.plan.items.filter((i) => i.group === 'added').length,
    changed: o.plan.items.filter((i) => i.group === 'changed').length,
    unchanged: o.plan.items.filter((i) => i.group === 'unchanged').length,
    removed: o.plan.removed.length,
    excluded: o.plan.items.filter((i) => i.source === 'excluded').length,
  };
  const total = snapshot.reduce((s, i) => s + i.annual, 0);
  await c.query('update budget_versions set snapshot = $2, summary = $3 where id = $1',
    [versionId, JSON.stringify(snapshot), JSON.stringify({ ...counts, total })]);
  return { versionId, counts, savingsClamped };
}
