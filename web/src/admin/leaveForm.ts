// İzinler ekranı modeli (2026-12-15; saf, React'siz, testli; docs/superpowers/specs/2026-12-15-izin-girisi-design.md).
// Hücreler metin taslağıdır: tarih gg.aa.yyyy, kalan gün "12,5". Kaydet yalnız değişen hücreleri gönderir; her satır
// okunan değeri "beklenen" olarak taşır (başka yöneticinin araya giren değişikliği sunucuda 409).
// Hata alanı → tr.ts anahtarı; değer hiçbir hata metnine yazılmaz.
import type { Id, OrgState, Person } from '@os/domain';
import { personMatcher } from '../chart/search.ts';
import { dayInputTR, parseDayTR } from '../format.ts';
import type { TrKey } from '../i18n/tr.ts';

export interface LeaveBalance { personId: Id; days: number; asOf: string; updatedAt: string }
export interface LeaveValue { days: number; asOf: string }
/** PUT /api/people-leave satırı. */
export interface PeopleLeaveRow {
  personId: Id;
  startDate?: { value: string | null; expected: string | null };
  leave?: { value: LeaveValue | null; expectedUpdatedAt: string | null };
}
export interface LeaveRowView { person: Person; startDate: string | null; leave: LeaveBalance | null }
export interface DraftCell { startText?: string; daysText?: string; asOfText?: string }
export type Draft = ReadonlyMap<Id, DraftCell>;
export interface RowErrors { start?: TrKey; days?: TrKey; asOf?: TrKey }
export interface LeaveFilter { q: string; departmentId: Id | null; onlyMissing: boolean }

const collator = new Intl.Collator('tr', { sensitivity: 'base', numeric: true });

/** Yarım gün adımlı gün metni: 12.5 → "12,5", 3 → "3". */
export function daysText(days: number): string {
  return Number.isInteger(days) ? String(days) : String(days).replace('.', ',');
}

/** "12,5" / "12.5" / "7" → sayı; boş → null; geçersiz (biçim, 0,5 katı değil, 0–365 dışı) → undefined. */
export function parseDays(text: string): number | null | undefined {
  const s = text.trim();
  if (s === '') return null;
  const m = /^(\d{1,3})(?:[,.](\d))?$/.exec(s);
  if (!m) return undefined;
  const frac = m[2] ?? '0';
  if (frac !== '0' && frac !== '5') return undefined;
  const v = Number(m[1]) + (frac === '5' ? 0.5 : 0);
  return v <= 365 ? v : undefined;
}

/** Hücrenin kaydedilmiş değerden metni (taslak yokken alanda görünen). */
export function baseText(r: LeaveRowView): Required<DraftCell> {
  return {
    startText: r.startDate ? dayInputTR(r.startDate) : '',
    daysText: r.leave ? daysText(r.leave.days) : '',
    asOfText: r.leave ? dayInputTR(r.leave.asOf) : '',
  };
}

/** Taslakla birleşmiş, alanda görünen metin. */
export function cellText(r: LeaveRowView, draft: Draft): Required<DraftCell> {
  return { ...baseText(r), ...draft.get(r.person.id) };
}

/** Etkin kişiler (soyad, ad; Türkçe sıra) ve kalan gün kayıtları. */
export function buildRows(org: OrgState, balances: readonly LeaveBalance[]): LeaveRowView[] {
  const byPerson = new Map(balances.map((b) => [b.personId, b]));
  return org.people
    .filter((p) => p.active)
    .sort((a, b) => collator.compare(a.lastName, b.lastName) || collator.compare(a.firstName, b.firstName))
    .map((person) => ({ person, startDate: person.startDate, leave: byPerson.get(person.id) ?? null }));
}

/** Eksik: kaydedilmiş giriş tarihi ya da kalan gün yok (yazarken satır kaybolmasın diye taslağa bakılmaz). */
export const isMissing = (r: LeaveRowView): boolean => r.startDate === null || r.leave === null;

export function filterRows(rows: readonly LeaveRowView[], f: LeaveFilter): LeaveRowView[] {
  const match = personMatcher(f.q);
  return rows.filter((r) => (!match || match(r.person))
    && (f.departmentId === null || r.person.departmentId === f.departmentId)
    && (!f.onlyMissing || isMissing(r)));
}

export function counts(rows: readonly LeaveRowView[]): { total: number; missingStart: number; missingLeave: number } {
  return {
    total: rows.length,
    missingStart: rows.filter((r) => r.startDate === null).length,
    missingLeave: rows.filter((r) => r.leave === null).length,
  };
}

/** Seçili satırların taslağına verilen alanları yazar (mevcut değerin üzerine); yeni Map döner. */
export function applyBulk(draft: Draft, ids: readonly Id[], patch: DraftCell): Draft {
  const next = new Map(draft);
  const set = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as DraftCell;
  for (const id of ids) next.set(id, { ...next.get(id), ...set });
  return next;
}

/** Taslağı olan satırların hataları (hatasız satır yok). */
export function validate(rows: readonly LeaveRowView[], draft: Draft): Map<Id, RowErrors> {
  const out = new Map<Id, RowErrors>();
  for (const r of rows) {
    if (!draft.has(r.person.id)) continue;
    const c = cellText(r, draft);
    const e: RowErrors = {};
    if (c.startText.trim() !== '' && parseDayTR(c.startText) === null) e.start = 'izin.err.date';
    const d = parseDays(c.daysText);
    if (d === undefined) e.days = 'izin.err.days';
    if (d !== null && c.asOfText.trim() !== '' && parseDayTR(c.asOfText) === null) e.asOf = 'izin.err.date';
    if (Object.keys(e).length) out.set(r.person.id, e);
  }
  return out;
}

/** Yalnız değişen hücreler; hatalı satır atlanır (çağıran önce validate ile denetler). Gün var, tarih boşsa bugün. */
export function toRequest(rows: readonly LeaveRowView[], draft: Draft, today: string): PeopleLeaveRow[] {
  const out: PeopleLeaveRow[] = [];
  const errs = validate(rows, draft);
  for (const r of rows) {
    if (!draft.has(r.person.id) || errs.has(r.person.id)) continue;
    const c = cellText(r, draft);
    const row: PeopleLeaveRow = { personId: r.person.id };
    const start = c.startText.trim() === '' ? null : parseDayTR(c.startText);
    if (start !== r.startDate) row.startDate = { value: start, expected: r.startDate };
    const days = parseDays(c.daysText) ?? null;
    const value: LeaveValue | null = days === null ? null : { days, asOf: parseDayTR(c.asOfText) ?? today };
    const prev = r.leave;
    const same = value === null ? prev === null : prev !== null && prev.days === value.days && prev.asOf === value.asOf;
    if (!same) row.leave = { value, expectedUpdatedAt: prev?.updatedAt ?? null };
    if (row.startDate || row.leave) out.push(row);
  }
  return out;
}

/** Kaydet düğmesindeki sayı: değişen hücre (giriş tarihi ve kalan gün ayrı sayılır). */
export const changeCount = (req: readonly PeopleLeaveRow[]): number =>
  req.reduce((n, r) => n + (r.startDate ? 1 : 0) + (r.leave ? 1 : 0), 0);

/** Metni okunan değerden farklı hücre sayısı (geçersiz yazım dahil; gün ve itibarıyla tarihi tek hücre). Kaydet düğmesi. */
export function dirtyCount(rows: readonly LeaveRowView[], draft: Draft): number {
  let n = 0;
  for (const r of rows) {
    if (!draft.has(r.person.id)) continue;
    const b = baseText(r);
    const c = cellText(r, draft);
    if (c.startText.trim() !== b.startText) n += 1;
    if (c.daysText.trim() !== b.daysText || c.asOfText.trim() !== b.asOfText) n += 1;
  }
  return n;
}
