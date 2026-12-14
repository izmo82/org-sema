/**
 * Hastane kadro panosu (saf): hastane başına bir sütun. Sütun, o hastanenin kadrosundaki etkin kişilerin personel
 * listesidir (`buildList`, kadro hastanesi filtresiyle; gruplama ve sıralama listeyle aynı: departman sırası,
 * birimsizler önce, birimler ada göre, kişiler soyada göre). Başlık rakamları özetten gelir (yıllık, 12 ay, kuruş): kadro
 * maliyeti `byPayrollHospital`. Efor payı maliyeti başlıkta yok (kullanıcı 2026-12-14: kafa karıştırıyor). ARGE payı
 * (`byEffortHospital.rdAnnual`): ARGE hastanesi işaretliyse kişilerin ARGE maliyetinin tamamı o hastanede, diğerlerinde 0;
 * işaret yoksa efor oranlarıyla bu hastaneye düşen kısmı (`summarize`). Sıfırlanan maliyet (senaryoda çıkış, 2026-12-14):
 * kişinin özgün tutarının tamamı kadro hastanesinde (`summarize.zeroedByPayrollHospital`); başlıkta önceki kadro maliyeti,
 * eksi sıfırlanan, kalan kadro maliyeti (= `byPayrollHospital`, sıfırlanan 0 sayılır). Kimse sıfırlanmadıysa ikisi null.
 * Dağıtılan giderler (fatura tutarları) sıfırlanan kişiyi zaten 0 maliyetle sayar: net tutar, ayrı eksi satır yok (kullanıcı).
 * Fatura tutarları (2026-12-14, `invoiceTotals`): dağıtıcıda "Fatura edilebilir" (kadrosunun diğer hastanelere düşen
 * maliyeti, Dağıtım ekranındaki "Dağıtılan"), kendisi dışında dağıtıcı varsa "Gelecek fatura" (dağıtıcılardan bu
 * hastaneye düşen toplam). Gösterilen taraftan (canlı ya da senaryo) hesaplanır: her değişiklikle anında güncellenir.
 * Sütunların sırası hastane sırasıdır.
 */
import { invoiceTotals, type CostMap, type Hospital, type Id, type OpResult, type OrgState, type Person, type ScenarioOp, type Summary } from '@os/domain';
import { EMPTY_FILTER } from '../filter.ts';
import type { TrKey } from '../i18n/tr.ts';
import { buildList, type ListGroup } from '../listModel.ts';

export interface BoardDepartment { departmentId: Id; name: string; count: number; groups: ListGroup[] }

export interface BoardColumn {
  hospital: Hospital;
  headcount: number;
  /** Kadro maliyeti; senaryoda sıfırlanan varsa kalan (sıfırlanan düşülmüş). Parametre yoksa null. */
  payrollAnnual: number | null;
  /** Sıfırlanan varken önceki kadro maliyeti (kalan + sıfırlanan); kimse sıfırlanmadıysa ya da parametre yoksa null. */
  payrollBeforeAnnual: number | null;
  /** ARGE payı (kuruş, 12 ay); parametre yoksa null. */
  effortRdAnnual: number | null;
  /** Sıfırlanan maliyet (kuruş, 12 ay; bu hastanenin kadrosundaki sıfırlananlar, 0 olabilir); sıfırlanan kişi ya da parametre yoksa null (satır çizilmez). */
  zeroedAnnual: number | null;
  /** Fatura edilebilir tutar (kuruş, 12 ay): yalnız dağıtıcıda; dağıtıcı değilse ya da parametre yoksa null (satır çizilmez). */
  billableAnnual: number | null;
  /** Gelecek fatura tutarı (kuruş, 12 ay; 0 olabilir): kendisi dışında dağıtıcı yoksa ya da parametre yoksa null. */
  incomingAnnual: number | null;
  /** Kuruluşta ARGE oranı girilmiş etkin kişi var mı: yoksa başlıkta ARGE satırı çizilmez (önceki görünüm). */
  rdShown: boolean;
  departments: BoardDepartment[];
}

/**
 * Kalabalık sütunda birim grupları kapalı başlar (birim başlıkları bir bakışta okunur, grup sürüklenebilir); az kişide
 * açık. 200 kişilik tohumda hastane başına ~50 kişi → kapalı; 8 kişilik tohumda açık.
 */
export const OPEN_LIMIT = 24;
export const groupsOpenByDefault = (headcount: number) => headcount <= OPEN_LIMIT;

export function buildBoard(s: OrgState, costs: CostMap | null, summary: Summary | null): BoardColumn[] {
  const rdShown = s.people.some((p) => p.active && p.rdBp > 0);
  const invoices = costs ? invoiceTotals(s, costs) : null;
  const distributors = s.hospitals.filter((h) => h.isDistributor).length;
  return s.hospitals.map((h) => {
    const list = buildList(s, costs, { ...EMPTY_FILTER, hospitalIds: [h.id] }, null);
    const departments: BoardDepartment[] = [];
    for (const g of list.groups) {
      let d = departments[departments.length - 1];
      if (!d || d.departmentId !== g.departmentId) {
        d = { departmentId: g.departmentId, name: g.departmentName, count: 0, groups: [] };
        departments.push(d);
      }
      d.groups.push(g);
      d.count += g.rows.length;
    }
    const payrollAnnual = summary?.byPayrollHospital.get(h.id)?.annual ?? (summary ? 0 : null);
    const zeroedAnnual = summary && summary.zeroedCount > 0 ? summary.zeroedByPayrollHospital.get(h.id) ?? 0 : null;
    return {
      hospital: h,
      headcount: list.total.count,
      payrollAnnual,
      payrollBeforeAnnual: payrollAnnual !== null && zeroedAnnual !== null ? payrollAnnual + zeroedAnnual : null,
      effortRdAnnual: summary?.byEffortHospital.get(h.id)?.rdAnnual ?? (summary ? 0 : null),
      zeroedAnnual,
      billableAnnual: invoices && h.isDistributor ? invoices.billable.get(h.id) ?? 0 : null,
      incomingAnnual: invoices && distributors - (h.isDistributor ? 1 : 0) > 0 ? invoices.incoming.get(h.id) ?? 0 : null,
      rdShown,
      departments,
    };
  });
}

/** Efor elle girilmiş mi: kadro hastanesinde %100 değil. Taşınınca korunur (`applyOps` effortKept). */
export function customEffort(p: Pick<Person, 'effort' | 'payrollHospitalId'>): boolean {
  return !(p.effort.length === 1 && p.effort[0]!.hospitalId === p.payrollHospitalId && p.effort[0]!.bp === 10000);
}

/**
 * Satırında "Efor korundu" rozeti gösterilecek kişiler: `effortKept` uyarısı veren bir kadro taşımasındaki, eforu hâlâ
 * elle girilmiş kişiler; sonradan eforu düzenlenen kişi rozetini kaybeder.
 */
export function effortKeptPeople(view: OrgState, ops: readonly ScenarioOp[], results: readonly OpResult[]): Set<Id> {
  const warned = new Set(results.filter((r) => r.ok && r.warning === 'effortKept').map((r) => r.opId));
  const out = new Set<Id>();
  for (const o of ops) {
    if (o.body.kind === 'setPayrollHospital' && warned.has(o.id)) for (const id of o.body.personIds) out.add(id);
    else if (o.body.kind === 'setEffort') out.delete(o.body.personId);
  }
  const people = new Map(view.people.map((p) => [p.id, p]));
  for (const id of out) {
    const p = people.get(id);
    if (!p || !p.active || !customEffort(p)) out.delete(id);
  }
  return out;
}

/** Hastane kadroları antet eylemleri: aç/daralt yalnız çalışan varken; "Hastane ekle" yöneticide her zaman (boş kuruluş). */
export function hospitalBarCommands(activePeople: number, canAdd: boolean): { bar: boolean; toggle: boolean; addHospital: boolean } {
  const some = activePeople > 0;
  return { bar: some || canAdd, toggle: some, addHospital: canAdd };
}

/**
 * Hastane kadroları boş durumu (fix round 2 N2): hastane yoksa "Henüz hastane yok"; yöneticide yerinde Hastane ekle ve
 * Excel içe aktarma, kullanıcıda salt okunur açıklama. Hastane varsa (kişi olmasa da) sütunlar çizilir: null.
 */
export function hospitalsEmptyState(o: { hospitals: number; isAdmin: boolean; canAdd: boolean }):
  { title: TrKey; body: TrKey; actions: ('addHospital' | 'import')[] } | null {
  if (o.hospitals > 0) return null;
  const actions: ('addHospital' | 'import')[] = [];
  if (o.canAdd) actions.push('addHospital');
  if (o.isAdmin) actions.push('import');
  return { title: 'hospitals.noHospitalsTitle', body: o.isAdmin ? 'hospitals.noHospitalsBodyAdmin' : 'hospitals.noHospitalsBodyUser', actions };
}
