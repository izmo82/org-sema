// İçe aktarılan dosyanın canlı yapıyla birleştirilmesi ve doğrulanması (saf; önizleme ve onay aynı fonksiyonu çağırır).
//
// Kurallar:
// - Hastane koda, departman ada, birim (departman + ad) ile eşleşir; büyük/küçük harf ve Türkçe İ/ı duyarsız, kırpılmış.
//   Yeniler eklenir, var olanlar güncellenir, hiçbiri silinmez. Bu sayfalarda boş isteğe bağlı hücre mevcut değeri korur.
// - Kişi sicille eşleşir: aktif kişi güncellenir; ayrılmış kişi yeniden işe alınır (etkinleşir, `reactivated`).
//   Dosyada olmayan aktif kişi silinmez, pasifleşmez: `missingFromFile`.
// - Personel satırı kişinin kaydını belirler (boş Birim/Yönetici/Görev/Özel Durum boşaltır); boş SGK Teşviki mevcut
//   değeri korur (yeni kişide Hayır).
// - Efor (karar, sıfır gerileme): Efor satırı olmayan (ya da Efor sayfası olmayan) var olan kişinin eforu korunur;
//   yalnız kadro hastanesi değişmiş ve eforu varsayılan [{eskiKadro, %100}] ise yeni kadroya %100 olur (setPayrollHospital
//   kuralı). Yeni kişi kadro hastanesine %100.
// - Kural A (kullanıcı 2026-12-10): kişinin Efor satırları + ARGE = %100. ARGE sütunu yoksa (ya da hücre boşsa) kişinin
//   kayıtlı ARGE'si sayılır. "Kadroya %100" varsayılanı ARGE'den kalan paydır (ARGE 0 iken %100; ARGE %100 iken efor boş);
//   varsayılan efor ARGE değişince de yeni kalan paya uyar. Özel efor korunur; ARGE değişip toplam bozulursa Personel
//   satırında `effortSum` (Efor sayfasına payları yazmak gerekir). İletilerde yalnız yüzde var, tutar yok.
// - Önizleme, güncellenen her kişi için değişen alanları Türkçe sütun etiketiyle listeler (`changes`); değer içermez.
// - Fotoğraf, departman rengi gibi dosyada olmayan alanlara dokunulmaz.
import { randomUUID } from 'node:crypto';
import { validateState, type EffortShare, type Id, type OrgState, type Person } from '@os/domain';
import {
  COLS, OPTIONAL_COLS, SHEET, SHEET_ORDER, normKey,
  type ImportError, type ImportErrorCode, type ImportedOrg, type ImportedPerson,
} from './parse.ts';

export interface Counts { add: number; update: number; unchanged: number }
export interface ImportSummary extends Counts {
  /** Canlıda aktif olup dosyada bulunmayan kişilerin sicilleri (silinmez). */
  missingFromFile: string[];
  /** Ayrılmışken dosyada yer aldığı için yeniden etkinleşecek kişilerin sicilleri (`update` içinde sayılır). */
  reactivated: string[];
  /** Güncellenen (eklenen ve değişmeyen hariç) kişiler ve değişen alanların sütun etiketleri; değer yok (tutar yalnız "Tutar"). */
  changes: { employeeNo: string; fields: string[] }[];
  structure: { hospitals: Counts; departments: Counts; units: Counts };
}

const P = COLS.people;
/** Karşılaştırılan kişi alanları ve önizlemedeki Türkçe etiketleri (sütun sırasıyla). */
const FIELD_LABELS: [keyof Person, string][] = [
  ['employeeNo', 'Sicil No'], ['firstName', 'Ad'], ['lastName', 'Soyad'], ['title', 'Görev'], ['departmentId', 'Departman'],
  ['unitId', 'Birim'], ['managerId', 'Yönetici Sicil No'], ['payrollHospitalId', 'Kadro Hastanesi Kodu'], ['startDate', 'İşe Başlama'],
  ['payType', 'Ücret Tipi'], ['payAmount', 'Tutar'], ['sgkIncentive', 'SGK Teşviki'], ['specialCase', 'Özel Durum'], ['rdBp', 'ARGE %'],
];
const effortKey = (e: EffortShare[]) => e.map((x) => `${x.hospitalId}:${x.bp}`).sort().join(',');
const pct = (bp: number) => (bp / 100).toLocaleString('tr-TR', { maximumFractionDigits: 2 });

/** Hataları sayfa sırası, satır ve sütun sırasıyla dizer. */
const COLS_BY_SHEET = new Map<string, readonly string[]>(
  (Object.keys(SHEET) as (keyof typeof SHEET)[]).map((k) => [SHEET[k], [...COLS[k], ...(k === 'people' ? OPTIONAL_COLS.people : [])]]),
);

export function sortErrors(errors: ImportError[]): ImportError[] {
  const colIdx = (e: ImportError) => COLS_BY_SHEET.get(e.sheet)?.indexOf(e.column) ?? -1;
  return [...errors].sort((a, b) =>
    SHEET_ORDER.indexOf(a.sheet) - SHEET_ORDER.indexOf(b.sheet) || a.row - b.row || colIdx(a) - colIdx(b));
}

export function mergeImport(
  live: OrgState, org: ImportedOrg, newId: () => Id = randomUUID,
): { state: OrgState; summary: ImportSummary; errors: ImportError[] } {
  const s = structuredClone(live);
  const errors: ImportError[] = [];
  const err = (sheet: string, row: number, column: string, code: ImportErrorCode, message: string) =>
    errors.push({ sheet, row, column, code, message });
  const counts = (): Counts => ({ add: 0, update: 0, unchanged: 0 });
  const structure = { hospitals: counts(), departments: counts(), units: counts() };
  const tally = (c: Counts, isNew: boolean, changed: boolean) => { if (isNew) c.add++; else if (changed) c.update++; else c.unchanged++; };

  // ---- Hastaneler ----
  const hByKey = new Map(s.hospitals.map((h) => [normKey(h.code), h]));
  let nextSort = Math.max(-1, ...s.hospitals.map((h) => h.sortOrder)) + 1;
  for (const r of org.hospitals) {
    const h = hByKey.get(normKey(r.code));
    if (h) {
      const before = { ...h };
      h.name = r.name; // kod canlıdaki yazımıyla kalır (kimlik anahtarı)
      if (r.isDistributor !== null) h.isDistributor = r.isDistributor;
      if (r.sortOrder !== null) h.sortOrder = r.sortOrder;
      tally(structure.hospitals, false, before.name !== h.name || before.isDistributor !== h.isDistributor || before.sortOrder !== h.sortOrder);
    } else {
      const nh = { id: newId(), code: r.code, name: r.name, isDistributor: r.isDistributor ?? false, sortOrder: r.sortOrder ?? nextSort++ };
      s.hospitals.push(nh);
      hByKey.set(normKey(r.code), nh);
      tally(structure.hospitals, true, true);
    }
  }

  // ---- Departmanlar ----
  const dByKey = new Map(s.departments.map((d) => [normKey(d.name), d]));
  const deptBefore = new Map(live.departments.map((d) => [d.id, d]));
  const deptRow = new Map<Id, number>();
  for (const r of org.departments) {
    let d = dByKey.get(normKey(r.name));
    if (d) {
      if (r.description !== null) d.description = r.description;
    } else {
      d = { id: newId(), name: r.name, description: r.description ?? '', accent: '', headPersonId: null };
      s.departments.push(d);
      dByKey.set(normKey(r.name), d);
    }
    deptRow.set(d.id, r.row);
  }

  // ---- Birimler ----
  const unitKey = (deptId: Id, name: string) => `${deptId}\u0000${normKey(name)}`;
  const uByKey = new Map(s.units.map((u) => [unitKey(u.departmentId, u.name), u]));
  for (const r of org.units) {
    const d = dByKey.get(normKey(r.departmentName));
    if (!d) {
      err(SHEET.units, r.row, COLS.units[0], 'unknownRef', `"${r.departmentName}" departmanı bulunamadı (Departmanlar sayfasına ekleyin)`);
      continue;
    }
    const u = uByKey.get(unitKey(d.id, r.name));
    if (u) {
      if (r.description !== null) u.description = r.description;
    } else {
      const nu = { id: newId(), departmentId: d.id, name: r.name, description: r.description ?? '', headPersonId: null };
      s.units.push(nu);
      uByKey.set(unitKey(d.id, r.name), nu);
    }
  }

  // ---- Kişiler (1. geçiş: alanlar ve kimlikler) ----
  const liveByNo = new Map(live.people.map((p) => [p.employeeNo, p]));
  const stateById = new Map(s.people.map((p) => [p.id, p]));
  const fileByNo = new Map<string, Person>();
  const rowOf = new Map<Id, ImportedPerson>();
  const reactivated: string[] = [];
  for (const r of org.people) {
    const d = dByKey.get(normKey(r.departmentName));
    if (!d) err(SHEET.people, r.row, P[4], 'unknownRef', `"${r.departmentName}" departmanı bulunamadı`);
    let unitId: Id | null = null;
    if (r.unitName !== null && d) {
      const u = uByKey.get(unitKey(d.id, r.unitName));
      if (!u) err(SHEET.people, r.row, P[5], 'unknownRef', `"${r.unitName}" birimi "${d.name}" departmanında bulunamadı`);
      else unitId = u.id;
    }
    const h = hByKey.get(normKey(r.payrollHospitalCode));
    if (!h) err(SHEET.people, r.row, P[7], 'unknownRef', `"${r.payrollHospitalCode}" kodlu hastane bulunamadı`);

    const old = liveByNo.get(r.employeeNo);
    const fields = {
      employeeNo: r.employeeNo, firstName: r.firstName, lastName: r.lastName, title: r.title, payType: r.payType, payAmount: r.payAmount,
      specialCase: r.specialCase, departmentId: d?.id ?? '', unitId, managerId: null, payrollHospitalId: h?.id ?? '',
      startDate: r.startDate ?? old?.startDate ?? null, active: true,
    };
    let p: Person;
    if (old) {
      p = stateById.get(old.id)!;
      if (!old.active) reactivated.push(r.employeeNo);
      Object.assign(p, fields, { sgkIncentive: r.sgkIncentive ?? old.sgkIncentive, rdBp: r.rdBp ?? old.rdBp });
    } else {
      p = { ...fields, id: newId(), sgkIncentive: r.sgkIncentive ?? false, hasPhoto: false, effort: [], rdBp: r.rdBp ?? 0 };
      s.people.push(p);
      stateById.set(p.id, p);
    }
    fileByNo.set(r.employeeNo, p);
    rowOf.set(p.id, r);
  }

  /** Sicil → kimlik: önce dosyadaki kişiler, sonra canlıdaki aktif kişiler. Ayrılmış ve dosyada yoksa hata iletisi. */
  const resolvePerson = (no: string): { id: Id } | { message: string } => {
    const f = fileByNo.get(no);
    if (f) return { id: f.id };
    const l = liveByNo.get(no);
    if (!l) return { message: `${no} sicilli kişi bulunamadı` };
    if (!l.active) return { message: `${no} sicilli kişi ayrılmış; yeniden işe alınacaksa Personel sayfasına ekleyin` };
    return { id: l.id };
  };

  // ---- Kişiler (2. geçiş: yönetici) ----
  for (const r of org.people) {
    if (r.managerEmployeeNo === null) continue;
    const p = fileByNo.get(r.employeeNo)!;
    if (r.managerEmployeeNo === r.employeeNo) { err(SHEET.people, r.row, P[6], 'cycle', 'Kişi kendi yöneticisi olamaz'); continue; }
    const m = resolvePerson(r.managerEmployeeNo);
    if ('message' in m) err(SHEET.people, r.row, P[6], 'unknownRef', m.message);
    else p.managerId = m.id;
  }

  // ---- Efor ----
  const effortRows = new Map<string, typeof org.efforts>();
  for (const e of org.efforts) {
    if (!fileByNo.has(e.employeeNo)) {
      err(SHEET.effort, e.row, COLS.effort[0], 'unknownRef', `${e.employeeNo} sicili Personel sayfasında yok`);
      continue;
    }
    const list = effortRows.get(e.employeeNo) ?? [];
    list.push(e);
    effortRows.set(e.employeeNo, list);
  }
  const liveById = new Map(live.people.map((p) => [p.id, p]));
  /** Varsayılan efor: ARGE'den kalan payın tamamı kadro hastanesinde (ARGE %100 iken boş). */
  const defaultEffort = (p: Person): EffortShare[] => (p.payrollHospitalId && p.rdBp < 10000 ? [{ hospitalId: p.payrollHospitalId, bp: 10000 - p.rdBp }] : []);
  const rdNote = (no: string, sum: number, rd: number) => `${no} için efor toplamı %${pct(sum)} ve ARGE %${pct(rd)}; birlikte tam %100 olmalı`;
  for (const [no, p] of fileByNo) {
    const rows = effortRows.get(no);
    if (!rows) {
      const old = liveById.get(p.id);
      const isDefault = old !== undefined && (
        (old.effort.length === 1 && old.effort[0]!.hospitalId === old.payrollHospitalId && old.effort[0]!.bp + old.rdBp === 10000)
        || (old.effort.length === 0 && old.rdBp === 10000));
      const follows = old !== undefined && isDefault && !!p.payrollHospitalId && (p.payrollHospitalId !== old.payrollHospitalId || p.rdBp !== old.rdBp);
      if (old && !follows) {
        p.effort = structuredClone(old.effort);
        const sum = p.effort.reduce((a, e) => a + e.bp, 0);
        if (p.rdBp !== old.rdBp && sum + p.rdBp !== 10000) {
          err(SHEET.people, rowOf.get(p.id)!.row, OPTIONAL_COLS.people[0], 'effortSum', `${rdNote(no, sum, p.rdBp)} (Efor sayfasına kişinin hastane paylarını yazın)`);
        }
      } else p.effort = defaultEffort(p);
      continue;
    }
    const effort: EffortShare[] = [];
    for (const e of rows) {
      const h = hByKey.get(normKey(e.hospitalCode));
      if (!h) err(SHEET.effort, e.row, COLS.effort[1], 'unknownRef', `"${e.hospitalCode}" kodlu hastane bulunamadı`);
      else effort.push({ hospitalId: h.id, bp: e.bp });
    }
    const sum = rows.reduce((a, e) => a + e.bp, 0);
    if (sum + p.rdBp !== 10000) {
      err(SHEET.effort, rows[0]!.row, COLS.effort[2], 'effortSum', p.rdBp === 0 ? `${no} için efor toplamı %${pct(sum)}; tam %100 olmalı` : rdNote(no, sum, p.rdBp));
    }
    p.effort = effort;
  }

  // ---- Sorumlu kişiler ----
  for (const r of org.departments) {
    if (r.headEmployeeNo === null) continue;
    const d = dByKey.get(normKey(r.name))!;
    const m = resolvePerson(r.headEmployeeNo);
    if ('message' in m) err(SHEET.departments, r.row, COLS.departments[2], 'unknownRef', m.message);
    else d.headPersonId = m.id;
  }
  for (const r of org.units) {
    if (r.headEmployeeNo === null) continue;
    const d = dByKey.get(normKey(r.departmentName));
    const u = d && uByKey.get(unitKey(d.id, r.name));
    if (!u) continue; // departman hatası yukarıda yazıldı
    const m = resolvePerson(r.headEmployeeNo);
    if ('message' in m) err(SHEET.units, r.row, COLS.units[3], 'unknownRef', m.message);
    else u.headPersonId = m.id;
  }

  // ---- Yönetici döngüsü (dosyadaki kişiler; kendi satırında raporlanır) ----
  const byId = new Map(s.people.map((p) => [p.id, p]));
  for (const p of fileByNo.values()) {
    if (p.managerId === null || p.managerId === p.id) continue;
    let cur: Id | null = p.managerId;
    const seen = new Set<Id>([p.id]);
    while (cur !== null) {
      if (cur === p.id) {
        err(SHEET.people, rowOf.get(p.id)!.row, P[6], 'cycle', 'Yönetici zinciri döngü oluşturuyor');
        break;
      }
      if (seen.has(cur)) break;
      seen.add(cur);
      cur = byId.get(cur)?.managerId ?? null;
    }
  }

  // ---- Sayımlar ----
  const people = counts();
  const changes: ImportSummary['changes'] = [];
  for (const p of fileByNo.values()) {
    const old = liveById.get(p.id);
    if (!old) { tally(people, true, true); continue; }
    const fields = FIELD_LABELS.filter(([k]) => old[k] !== p[k]).map(([, label]) => label);
    if (effortKey(old.effort) !== effortKey(p.effort)) fields.push('Efor');
    if (!old.active) fields.push('Yeniden işe alım');
    tally(people, false, fields.length > 0);
    if (fields.length > 0) changes.push({ employeeNo: p.employeeNo, fields });
  }
  for (const d of s.departments) {
    if (!deptRow.has(d.id)) continue;
    const o = deptBefore.get(d.id);
    tally(structure.departments, !o, !!o && (o.description !== d.description || o.headPersonId !== d.headPersonId));
  }
  const unitBefore = new Map(live.units.map((u) => [u.id, u]));
  for (const r of org.units) {
    const d = dByKey.get(normKey(r.departmentName));
    const u = d && uByKey.get(unitKey(d.id, r.name));
    if (!u) continue;
    const o = unitBefore.get(u.id);
    tally(structure.units, !o, !!o && (o.description !== u.description || o.headPersonId !== u.headPersonId));
  }
  const missingFromFile = live.people.filter((p) => p.active && !fileByNo.has(p.employeeNo)).map((p) => p.employeeNo).sort();

  // ---- Güvenlik ağı: canlıda olmayan yeni bütünlük sorunları (yukarıdaki denetimler yakalamadıysa) ----
  if (errors.length === 0) {
    const keyOf = (st: OrgState, path: string, e: string) => {
      const m = /^(hospitals|departments|units|people)\[(\d+)\](.*)$/.exec(path);
      if (!m) return `${path}:${e}`;
      const coll = st[m[1] as 'people'] as { id: string }[];
      return `${m[1]}:${coll[Number(m[2])]?.id ?? m[2]}${m[3]}:${e}`;
    };
    const had = new Set(validateState(live).map((x) => keyOf(live, x.path, x.error)));
    for (const x of validateState(s)) {
      if (had.has(keyOf(s, x.path, x.error))) continue;
      const m = /^people\[(\d+)\]/.exec(x.path);
      const r = m ? rowOf.get(s.people[Number(m[1])]!.id) : undefined;
      const code: ImportErrorCode = x.error === 'cycle' ? 'cycle' : x.error === 'effortSum' ? 'effortSum'
        : x.error.startsWith('duplicate') ? 'duplicate' : x.error.startsWith('unknown') || x.error === 'inactiveManager' ? 'unknownRef' : 'format';
      err(SHEET.people, r?.row ?? 0, '', code, `Bütünlük sorunu: ${x.error}`);
    }
  }

  return {
    state: s,
    summary: { ...people, missingFromFile, reactivated, changes, structure },
    errors: sortErrors(errors),
  };
}
