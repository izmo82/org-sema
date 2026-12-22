// Canlı yapının okunması ve durum farkının tablolara yazılması (doğrudan düzeltmeler ve senaryo onayı aynı yolu kullanır).
import type { Department, EffortShare, Hospital, OrgState, Person, Unit } from '@os/domain';
import { decryptPay, encryptPay } from '../crypto.ts';
import type { Queryable } from '../db.ts';

interface PersonRow {
  id: string; employee_no: string; first_name: string; last_name: string; title: string; pay_type: Person['payType'];
  pay_amount_enc: Buffer; sgk_incentive: boolean; special_case: string | null; department_id: string; unit_id: string | null;
  manager_id: string | null; payroll_hospital_id: string; start_date: string | null; has_photo: boolean; active: boolean; rd_bp: number;
}

/** Canlı yapı (ayrılanlar dahil; onaydaki çakışma denetimi için gerekir). Ücret çözülür. Sıralama sabittir. */
export async function loadLive(q: Queryable, key: Buffer): Promise<OrgState> {
  const meta = (await q.query<{ version: number; root_name: string }>('select version, root_name from org_meta where id = 1')).rows[0];
  if (!meta) throw new Error('org_meta satırı yok');
  // isRd yalnız açıkken taşınır (alan isteğe bağlı; yok = ARGE hastanesi değil).
  const hospitals = (await q.query<{ id: string; code: string; name: string; is_distributor: boolean; sort_order: number; is_rd: boolean }>(
    'select id, code, name, is_distributor, sort_order, is_rd from hospitals order by sort_order, code, id')).rows
    .map((h): Hospital => ({
      id: h.id, code: h.code, name: h.name, isDistributor: h.is_distributor, sortOrder: h.sort_order, ...(h.is_rd ? { isRd: true } : {}),
    }));
  // Elle dağıtım (2026-12-22): bilinen dağıtıcı ve hedeflerle Σ = 10000 olan kural taşınır; kalıntı (ör. eski yedekten
  // sonra bilinmeyen hastaneye başvuran) yok sayılır.
  const hIdx = new Map(hospitals.map((h, i) => [h.id, i]));
  const split = new Map<string, EffortShare[]>();
  for (const r of (await q.query<{ distributor_id: string; target_hospital_id: string; bp: number }>(
    'select distributor_id, target_hospital_id, bp from hospital_manual_split')).rows) {
    const list = split.get(r.distributor_id) ?? [];
    list.push({ hospitalId: r.target_hospital_id, bp: r.bp });
    split.set(r.distributor_id, list);
  }
  for (const [id, list] of split) {
    const h = hospitals[hIdx.get(id) ?? -1];
    if (!h || list.some((e) => !hIdx.has(e.hospitalId)) || list.reduce((a, e) => a + e.bp, 0) !== 10000) continue;
    h.manualSplit = list.sort((a, b) => hIdx.get(a.hospitalId)! - hIdx.get(b.hospitalId)!);
  }
  const departments = (await q.query<{ id: string; name: string; description: string; accent: string; head_person_id: string | null }>(
    'select id, name, description, accent, head_person_id from departments order by name, id')).rows
    .map((d): Department => ({ id: d.id, name: d.name, description: d.description, accent: d.accent, headPersonId: d.head_person_id }));
  const units = (await q.query<{ id: string; department_id: string; name: string; description: string; head_person_id: string | null }>(
    'select id, department_id, name, description, head_person_id from units order by name, id')).rows
    .map((u): Unit => ({ id: u.id, departmentId: u.department_id, name: u.name, description: u.description, headPersonId: u.head_person_id }));

  const effort = new Map<string, EffortShare[]>();
  for (const e of (await q.query<{ person_id: string; hospital_id: string; bp: number }>(
    `select e.person_id, e.hospital_id, e.bp from efforts e join hospitals h on h.id = e.hospital_id
      order by e.person_id, h.sort_order, h.code, e.hospital_id`)).rows) {
    const list = effort.get(e.person_id) ?? [];
    list.push({ hospitalId: e.hospital_id, bp: e.bp });
    effort.set(e.person_id, list);
  }
  const people = (await q.query<PersonRow>(
    `select id, employee_no, first_name, last_name, title, pay_type, pay_amount_enc, sgk_incentive, special_case, department_id,
            unit_id, manager_id, payroll_hospital_id, start_date, has_photo, active, rd_bp
       from people order by employee_no, id`)).rows
    .map((p): Person => ({
      id: p.id, employeeNo: p.employee_no, firstName: p.first_name, lastName: p.last_name, title: p.title, payType: p.pay_type,
      payAmount: decryptPay(key, p.pay_amount_enc), sgkIncentive: p.sgk_incentive, specialCase: p.special_case,
      departmentId: p.department_id, unitId: p.unit_id, managerId: p.manager_id, payrollHospitalId: p.payroll_hospital_id,
      startDate: p.start_date, hasPhoto: p.has_photo, active: p.active, effort: effort.get(p.id) ?? [],
      rdBp: p.rd_bp,
    }));
  return { version: meta.version, rootName: meta.root_name, hospitals, departments, units, people };
}

/** org_meta satırını transaction sonuna dek kilitler (canlı yazmalar ve onay sıralanır); güncel sürümü döner. */
export async function lockOrg(q: Queryable): Promise<number> {
  const r = (await q.query<{ version: number }>('select version from org_meta where id = 1 for update')).rows[0];
  if (!r) throw new Error('org_meta satırı yok');
  return r.version;
}

export async function bumpVersion(q: Queryable): Promise<number> {
  return (await q.query<{ version: number }>('update org_meta set version = version + 1 where id = 1 returning version')).rows[0]!.version;
}

const same = <T extends object>(a: T, b: T, keys: (keyof T)[]) => keys.every((k) => a[k] === b[k]);
const effortKey = (e: EffortShare[]) => e.map((x) => `${x.hospitalId}:${x.bp}`).sort().join(',');
const PERSON_FIELDS: (keyof Person)[] = ['employeeNo', 'firstName', 'lastName', 'title', 'payType', 'sgkIncentive', 'specialCase',
  'departmentId', 'unitId', 'managerId', 'payrollHospitalId', 'startDate', 'hasPhoto', 'active', 'rdBp'];

export interface DiffCounts { inserted: number; updated: number; deleted: number }

/**
 * `before` (tablolardaki canlı hal) → `after` farkını yazar: yalnız değişen satırlar eklenir/güncellenir.
 * Kişi silinmez (ayrılış = active:false; tarih `leftAt`, verilmezse bugün). Silinen birim satırı silinir.
 * Departman ve hastane silme alan modelinde yok: istenirse hata. Ücret yalnız değiştiyse yeniden şifrelenir.
 * Çağıran transaction içinde ve `lockOrg` ile çağırır.
 */
export async function persistStateDiff(
  c: Queryable, before: OrgState, after: OrgState, key: Buffer, opts: { leftAt?: string } = {},
): Promise<DiffCounts> {
  const n: DiffCounts = { inserted: 0, updated: 0, deleted: 0 };
  // Yönetici ve sorumlu kişi bağları ertelenebilir: aynı transaction'da eklenen kişilere başvurabilir.
  await c.query('set constraints all deferred');

  const oldH = new Map(before.hospitals.map((x) => [x.id, x]));
  const isRd = (h: Hospital) => h.isRd === true;
  // ARGE hastanesi tekil (kısmi benzersiz dizin, ertelenemez): önce işareti kapalı satırlar yazılır, açık olan en sonda.
  for (const h of [...after.hospitals].sort((a, b) => Number(isRd(a)) - Number(isRd(b)))) {
    const o = oldH.get(h.id);
    if (!o) {
      await c.query('insert into hospitals(id, code, name, is_distributor, sort_order, is_rd) values ($1,$2,$3,$4,$5,$6)',
        [h.id, h.code, h.name, h.isDistributor, h.sortOrder, isRd(h)]);
      n.inserted++;
    } else if (!same(o, h, ['code', 'name', 'isDistributor', 'sortOrder']) || isRd(o) !== isRd(h)) {
      await c.query('update hospitals set code = $2, name = $3, is_distributor = $4, sort_order = $5, is_rd = $6 where id = $1',
        [h.id, h.code, h.name, h.isDistributor, h.sortOrder, isRd(h)]);
      n.updated++;
    }
  }
  if (before.hospitals.some((h) => !after.hospitals.some((x) => x.id === h.id))) throw new Error('Hastane silme desteklenmez');

  // Elle dağıtım kuralı: değişen hastanede sil-yaz (onay ve diğer canlı yazmalar aynı transaction içinde).
  const splitKey = (h: Hospital | undefined) => JSON.stringify(h?.manualSplit ?? []);
  for (const h of after.hospitals) {
    if (splitKey(oldH.get(h.id)) === splitKey(h)) continue;
    await c.query('delete from hospital_manual_split where distributor_id = $1', [h.id]);
    for (const e of h.manualSplit ?? []) {
      await c.query('insert into hospital_manual_split(distributor_id, target_hospital_id, bp) values ($1,$2,$3)', [h.id, e.hospitalId, e.bp]);
    }
    n.updated++;
  }

  const oldD = new Map(before.departments.map((x) => [x.id, x]));
  for (const d of after.departments) {
    const o = oldD.get(d.id);
    if (!o) {
      await c.query('insert into departments(id, name, description, accent, head_person_id) values ($1,$2,$3,$4,$5)',
        [d.id, d.name, d.description, d.accent, d.headPersonId]);
      n.inserted++;
    } else if (!same(o, d, ['name', 'description', 'accent', 'headPersonId'])) {
      await c.query('update departments set name = $2, description = $3, accent = $4, head_person_id = $5 where id = $1',
        [d.id, d.name, d.description, d.accent, d.headPersonId]);
      n.updated++;
    }
  }
  if (before.departments.some((d) => !after.departments.some((x) => x.id === d.id))) throw new Error('Departman silme desteklenmez');

  const oldU = new Map(before.units.map((x) => [x.id, x]));
  for (const u of after.units) {
    const o = oldU.get(u.id);
    if (!o) {
      await c.query('insert into units(id, department_id, name, description, head_person_id) values ($1,$2,$3,$4,$5)',
        [u.id, u.departmentId, u.name, u.description, u.headPersonId]);
      n.inserted++;
    } else if (!same(o, u, ['departmentId', 'name', 'description', 'headPersonId'])) {
      await c.query('update units set department_id = $2, name = $3, description = $4, head_person_id = $5 where id = $1',
        [u.id, u.departmentId, u.name, u.description, u.headPersonId]);
      n.updated++;
    }
  }

  const oldP = new Map(before.people.map((x) => [x.id, x]));
  // Kayıt günü (UTC; saklama işi de UTC gününü kullanır): saklama süresi max(ayrılış, kayıt günü)'nden sayılır.
  const recordedAt = new Date().toISOString().slice(0, 10);
  const leftAt = opts.leftAt ?? recordedAt;
  for (const p of after.people) {
    const o = oldP.get(p.id);
    if (!o) {
      await c.query(
        `insert into people(id, employee_no, first_name, last_name, title, pay_type, pay_amount_enc, sgk_incentive, special_case,
           department_id, unit_id, manager_id, payroll_hospital_id, start_date, has_photo, active, left_at, left_recorded_at, rd_bp)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
        [p.id, p.employeeNo, p.firstName, p.lastName, p.title, p.payType, encryptPay(key, p.payAmount), p.sgkIncentive, p.specialCase,
          p.departmentId, p.unitId, p.managerId, p.payrollHospitalId, p.startDate, p.hasPhoto, p.active,
          p.active ? null : leftAt, p.active ? null : recordedAt, p.rdBp]);
      for (const e of p.effort) await c.query('insert into efforts(person_id, hospital_id, bp) values ($1,$2,$3)', [p.id, e.hospitalId, e.bp]);
      n.inserted++;
      continue;
    }
    const fieldsChanged = !same(o, p, PERSON_FIELDS);
    const payChanged = o.payAmount !== p.payAmount;
    if (fieldsChanged || payChanged) {
      const sets = [
        'employee_no = $2', 'first_name = $3', 'last_name = $4', 'title = $5', 'pay_type = $6', 'sgk_incentive = $7', 'special_case = $8',
        'department_id = $9', 'unit_id = $10', 'manager_id = $11', 'payroll_hospital_id = $12', 'start_date = $13', 'has_photo = $14', 'active = $15', 'rd_bp = $16',
      ];
      const vals: unknown[] = [p.id, p.employeeNo, p.firstName, p.lastName, p.title, p.payType, p.sgkIncentive, p.specialCase,
        p.departmentId, p.unitId, p.managerId, p.payrollHospitalId, p.startDate, p.hasPhoto, p.active, p.rdBp];
      if (o.active && !p.active) {
        vals.push(leftAt); sets.push(`left_at = $${vals.length}`);
        vals.push(recordedAt); sets.push(`left_recorded_at = $${vals.length}`);
      }
      // Yeniden işe alım: ayrılış ve saklama işareti temizlenir (sonraki ayrılışta kişisel alanlar yine silinebilsin).
      if (!o.active && p.active) sets.push('left_at = null', 'left_recorded_at = null', 'purged_at = null');
      if (payChanged) { vals.push(encryptPay(key, p.payAmount)); sets.push(`pay_amount_enc = $${vals.length}`); }
      await c.query(`update people set ${sets.join(', ')} where id = $1`, vals);
      n.updated++;
    }
    if (effortKey(o.effort) !== effortKey(p.effort)) {
      await c.query('delete from efforts where person_id = $1', [p.id]);
      for (const e of p.effort) await c.query('insert into efforts(person_id, hospital_id, bp) values ($1,$2,$3)', [p.id, e.hospitalId, e.bp]);
      if (!fieldsChanged && !payChanged) n.updated++;
    }
  }
  // Kişi kaydı silinmez: durumdan düşen kişi pasifleşir.
  const afterIds = new Set(after.people.map((p) => p.id));
  for (const o of before.people) {
    if (afterIds.has(o.id) || !o.active) continue;
    await c.query('update people set active = false, left_at = $2, left_recorded_at = $3 where id = $1', [o.id, leftAt, recordedAt]);
    n.updated++;
  }

  // Birim silme en sonda: kişiler artık bu birimlere başvurmuyor.
  const afterUnits = new Set(after.units.map((u) => u.id));
  for (const u of before.units) {
    if (afterUnits.has(u.id)) continue;
    await c.query('delete from units where id = $1', [u.id]);
    n.deleted++;
  }
  // Ertelenmiş bağlar şimdi denetlenir: hata, çağıranın transaction'ını geri alır.
  await c.query('set constraints all immediate');
  return n;
}
