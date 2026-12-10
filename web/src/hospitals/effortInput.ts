/**
 * Efor düzenleyicinin saf mantığı: Türkçe yüzde girişi ↔ baz puan (bp, %100 = 10000), satır taslağı, toplam denetimi,
 * eşit bölme. Kişi başına toplam tam 10000 olmadıkça kaydedilemez; toplam hiçbir zaman sessizce düzeltilmez.
 *
 * Yuvarlama: baz puan yüzdenin yüzde biridir, bu yüzden en çok iki ondalıklı giriş ("33,33") tam karşılık bulur.
 * Daha çok ondalık yazılırsa baz puana yarım çifte (banker) yuvarlanır ("33,335" → 3334) ve alan yuvarlanan değeri
 * gösterir (odak çıkınca), toplam göstergesi de aynı tamsayıdan hesaplanır: kullanıcı yuvarlamayı görür.
 *
 * Kural A (kullanıcı 2026-12-10): hastane satırları + ARGE satırı birlikte tam %100. ARGE satırı kişi düzenleme
 * penceresi ve Excel ile aynı kuralla girilir (rdInput.ts: en çok bir ondalık). ARGE verilmezse (ya da %0) her şey
 * eskisi gibidir.
 */
import { splitEvenly, validateEffort, type EffortShare, type Hospital, type Id, type Person } from '@os/domain';
import { formatRdInput, parseRdInput } from '../rdInput.ts';

export interface EffortRow {
  hospitalId: Id;
  bp: number;
  /** Alanda yazılı metin (yazılırken olduğu gibi; geçersizse `valid` false ve `bp` son geçerli değerde kalır). */
  text: string;
  valid: boolean;
}

const NUMBER = /^(\d{1,3})(?:[.,](\d+))?$/;

/** "33,33" → 3333, "%50" → 5000, "12,5" → 1250; 0–100 dışı ya da biçimsiz girişte null. Nokta da ondalık sayılır. */
export function parseEffortPercent(input: string): number | null {
  let s = input.trim();
  if (s.startsWith('%')) s = s.slice(1).trim();
  else if (s.endsWith('%')) s = s.slice(0, -1).trim();
  const m = NUMBER.exec(s);
  if (!m) return null;
  const frac = m[2] ?? '';
  let bp = Number(m[1]) * 100 + Number(frac.slice(0, 2).padEnd(2, '0'));
  const rest = frac.slice(2);
  if (rest) {
    const first = rest[0]!;
    const tail = /[1-9]/.test(rest.slice(1));
    if (first > '5' || (first === '5' && tail) || (first === '5' && !tail && bp % 2 === 1)) bp += 1;
  }
  return bp <= 10000 ? bp : null;
}

/** 3333 → "33,33", 5000 → "50", 1250 → "12,5" (alan metni; gösterimde fmt.pct kullanılır). */
export function formatEffortInput(bp: number): string {
  const whole = Math.floor(bp / 100);
  const frac = bp % 100;
  if (frac === 0) return String(whole);
  return `${whole},${String(frac).padStart(2, '0').replace(/0$/, '')}`;
}

/** Her hastane için bir satır (verilen sırayla); payı olmayan hastane 0. */
export function effortRows(person: Pick<Person, 'effort'>, hospitals: readonly Pick<Hospital, 'id'>[]): EffortRow[] {
  return hospitals.map((h) => {
    const bp = person.effort.find((e) => e.hospitalId === h.id)?.bp ?? 0;
    return { hospitalId: h.id, bp, text: formatEffortInput(bp), valid: true };
  });
}

/** Düzenleyicinin taslağı: hangi kişi için yazıldığıyla birlikte (kişi nesnesi yenilense de taslak kalır). */
export interface EffortDraft { personId: Id; rows: EffortRow[] }

/** Ekrandaki satırlar: bu kişinin taslağı varsa o, yoksa kişinin kayıtlı eforu; kişi yoksa boş. */
export function draftRows(draft: EffortDraft | null, person: Pick<Person, 'id' | 'effort'> | null, hospitals: readonly Pick<Hospital, 'id'>[]): EffortRow[] {
  if (!person) return [];
  return draft && draft.personId === person.id ? draft.rows : effortRows(person, hospitals);
}

/** Taslağa bir düzenleme uygular (taslak başka kişininse kişinin kayıtlı eforundan başlar). */
export function editDraft(
  draft: EffortDraft | null, person: Pick<Person, 'id' | 'effort'>, hospitals: readonly Pick<Hospital, 'id'>[], edit: (rows: EffortRow[]) => EffortRow[],
): EffortDraft {
  return { personId: person.id, rows: edit(draftRows(draft, person, hospitals)) };
}

/** Bir satırı metinle (alan) ya da baz puanla (kaydırıcı, eşit böl) günceller; diğer satırlar aynı nesne kalır. */
export function setRow(rows: readonly EffortRow[], hospitalId: Id, change: { text: string } | { bp: number }): EffortRow[] {
  return rows.map((r) => {
    if (r.hospitalId !== hospitalId) return r;
    if ('bp' in change) return { hospitalId, bp: change.bp, text: formatEffortInput(change.bp), valid: true };
    const bp = parseEffortPercent(change.text);
    return bp === null ? { ...r, text: change.text, valid: false } : { hospitalId, bp, text: change.text, valid: true };
  });
}

/** ARGE satırı: alan metni ve baz puan (geçersiz metinde son geçerli bp kalır). */
export interface RdRow { bp: number; text: string; valid: boolean }

export function rdRow(bp: number): RdRow {
  return { bp, text: formatRdInput(bp), valid: true };
}

/** ARGE satırını metinle (alan; boş = %0) ya da baz puanla (kaydırıcı) günceller. */
export function setRdRow(r: RdRow, change: { text: string } | { bp: number }): RdRow {
  if ('bp' in change) return rdRow(change.bp);
  const v = parseRdInput(change.text);
  return v === 'invalid' ? { ...r, text: change.text, valid: false } : { bp: v ?? 0, text: change.text, valid: true };
}

export type EffortStatus = 'ok' | 'under' | 'over';
/** Kaydetmeyi engelleyen neden: geçersiz alan, toplam ≠ %100, dağılım kurala uymuyor (validateEffort), değişiklik yok. */
export type EffortBlock = 'invalid' | 'sum' | 'rule' | 'same' | null;

export interface EffortCheck {
  total: number;
  status: EffortStatus;
  block: EffortBlock;
  /** Kaydedilecek `setEffort` gövdesi: payı olan hastaneler, satır (hastane) sırasıyla. */
  effort: EffortShare[];
}

const sameEffort = (a: readonly EffortShare[], b: readonly EffortShare[]) =>
  a.length === b.length && a.every((x) => b.some((y) => y.hospitalId === x.hospitalId && y.bp === x.bp));

/**
 * Toplam denetimi. `rd` verilirse ARGE satırı toplama girer (Kural A), kural denetimi ARGE ile yapılır ve yalnız ARGE
 * değişmesi de değişiklik sayılır (`current`: kayıtlı ARGE). Verilmezse ARGE %0 sayılır (eski davranış).
 */
export function checkEffort(
  rows: readonly EffortRow[], current: readonly EffortShare[], hospitalIds: Set<Id>, rd?: { row: RdRow; current: number },
): EffortCheck {
  const rdBp = rd?.row.bp ?? 0;
  const total = rows.reduce((a, r) => a + r.bp, 0) + rdBp;
  const status: EffortStatus = total === 10000 ? 'ok' : total < 10000 ? 'under' : 'over';
  const effort = rows.filter((r) => r.bp > 0).map((r) => ({ hospitalId: r.hospitalId, bp: r.bp }));
  let block: EffortBlock = null;
  if (rows.some((r) => !r.valid) || (rd && !rd.row.valid)) block = 'invalid';
  else if (status !== 'ok') block = 'sum';
  else if (validateEffort(effort, hospitalIds, rdBp) !== null) block = 'rule';
  else if (sameEffort(effort, current) && rdBp === (rd?.current ?? 0)) block = 'same';
  return { total, status, block, effort };
}

/**
 * "Eşit böl": payı olan hastaneler arasında ARGE'den kalan payı (10000 − rdBp) eşit böler; kalan baz puan ilk
 * hastaneye. ARGE yokken `splitEvenly` (ikiden az paylı hastanede null); ARGE varken tek hastane de kalan payın
 * tamamını alır (hiç paylı hastane yoksa null).
 */
export function evenSplit(rows: readonly EffortRow[], rdBp = 0): EffortRow[] | null {
  const chosen = rows.filter((r) => r.bp > 0).map((r) => r.hospitalId);
  if (chosen.length < (rdBp > 0 ? 1 : 2)) return null;
  const left = Math.max(0, 10000 - rdBp);
  const base = Math.floor(left / chosen.length);
  const split = rdBp > 0 ? chosen.map((hospitalId, i) => ({ hospitalId, bp: i === 0 ? left - base * (chosen.length - 1) : base })) : splitEvenly(chosen);
  const shares = new Map(split.map((e) => [e.hospitalId, e.bp]));
  return rows.map((r) => {
    const bp = shares.get(r.hospitalId) ?? 0;
    return { hospitalId: r.hospitalId, bp, text: formatEffortInput(bp), valid: true };
  });
}
