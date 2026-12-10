// Bilgi kartı verisi (saf). Rakamlar doğrudan `summarize` / `costPeople` çıktısından okunur; burada yeniden
// hesaplanmaz (kartta görünen her tutar tablo/liste ekranlarıyla aynı kaynaktan gelir). ARGE maliyeti de oradan
// (`Rollup.rdAnnual`, kişide `rdAnnualOf`); maliyet görünmeyen yerde (parametre yok) ARGE maliyeti null, oran dolu.
import { rdAnnualOf, type CostMap, type Id, type OrgState, type Person, type Rollup, type Summary } from '@os/domain';
import type { DeptTone } from '../components/Avatar.tsx';
import type { ChartNodeKind } from './layout.ts';

export interface ServedRow { hospitalId: Id; name: string; code: string; share: number; annual: number }
export interface EffortRow { hospitalId: Id; name: string; code: string; bp: number }

export interface GroupCard {
  kind: 'root' | 'department' | 'unit';
  name: string;
  description: string;
  headcount: number;
  /** Bordro parametresi yoksa null (ekranda "—"). */
  monthlyAvg: number | null;
  annual: number | null;
  /** Hizmet verilen hastaneler: efor-ağırlıklı maliyet payı (baz puan, toplam 10000). */
  served: ServedRow[];
  /** ARGE payları toplamı (bp); kişi-yıl = rdBp / 10000. Parametre yoksa da dolu (etkin kişilerden). */
  rdBp: number;
  /** ARGE maliyeti (kuruş); bordro parametresi yoksa null. */
  rdAnnual: number | null;
  head: { name: string; title: string } | null;
  departmentName: string | null;
  unitCount: number | null;
  tone: DeptTone | null;
}

export interface PersonCard {
  kind: 'person';
  personId: Id;
  firstName: string;
  lastName: string;
  name: string;
  title: string;
  hasPhoto: boolean;
  monthlyAvg: number | null;
  annual: number | null;
  startDate: string | null;
  payrollHospital: string;
  effort: EffortRow[];
  specialCase: string | null;
  /** ARGE satırı: oran %0 ise null (satır gösterilmez); maliyet yoksa annual null. */
  rd: { bp: number; annual: number | null } | null;
  /** Özel durum (yarı zamanlı, stajyer vb.; sağlık verisi değil) girilmişse maliyet yaklaşıktır (spec §6). */
  approximate: boolean;
  manager: { name: string; outside: boolean } | null;
  departmentName: string;
  unitName: string | null;
  tone: DeptTone | null;
}

export type CardData = GroupCard | PersonCard;

const fullName = (p: Pick<Person, 'firstName' | 'lastName'>) => `${p.firstName} ${p.lastName}`.trim();

export function nodeCardData(
  node: { kind: ChartNodeKind; refId: Id | null },
  s: OrgState,
  summary: Summary | null,
  costs: CostMap | null,
  tones?: ReadonlyMap<Id, DeptTone>,
): CardData | null {
  const active = s.people.filter((p) => p.active);
  const personById = new Map(active.map((p) => [p.id, p]));
  const hospitals = new Map(s.hospitals.map((h) => [h.id, h]));
  const hospitalOrder = new Map(s.hospitals.map((h, i) => [h.id, i]));
  const head = (id: Id | null) => {
    const p = id ? personById.get(id) : undefined;
    return p ? { name: fullName(p), title: p.title } : null;
  };
  const served = (r: Rollup | undefined): ServedRow[] => (r?.servedHospitals ?? []).map((x) => ({
    hospitalId: x.hospitalId,
    name: hospitals.get(x.hospitalId)?.name ?? '',
    code: hospitals.get(x.hospitalId)?.code ?? '',
    share: x.share,
    annual: x.annual,
  }));
  type Members = (p: Person) => boolean;
  const rdOf = (match: Members) => active.reduce((n, p) => n + (match(p) && !p.costZeroed ? p.rdBp : 0), 0);
  const group = (kind: GroupCard['kind'], r: Rollup | undefined, match: Members, rest: Omit<GroupCard, 'kind' | 'headcount' | 'monthlyAvg' | 'annual' | 'served' | 'rdBp' | 'rdAnnual'>): GroupCard => ({
    kind,
    headcount: r ? r.headcount : active.filter(match).length,
    monthlyAvg: summary ? (r?.monthlyAvg ?? 0) : null,
    annual: summary ? (r?.annual ?? 0) : null,
    served: summary ? served(r) : [],
    rdBp: r ? r.rdBp : rdOf(match),
    rdAnnual: summary ? (r?.rdAnnual ?? 0) : null,
    ...rest,
  });

  switch (node.kind) {
    case 'root':
      return group('root', summary?.total, () => true, {
        name: s.rootName, description: '', head: null, departmentName: null, unitCount: null, tone: null,
      });
    case 'department': {
      const d = s.departments.find((x) => x.id === node.refId);
      if (!d) return null;
      return group('department', summary?.byDepartment.get(d.id), (p) => p.departmentId === d.id, {
        name: d.name,
        description: d.description,
        head: head(d.headPersonId),
        departmentName: null,
        unitCount: s.units.filter((u) => u.departmentId === d.id).length,
        tone: tones?.get(d.id) ?? null,
      });
    }
    case 'unit': {
      const u = s.units.find((x) => x.id === node.refId);
      if (!u) return null;
      return group('unit', summary?.byUnit.get(u.id), (p) => p.unitId === u.id, {
        name: u.name,
        description: u.description,
        head: head(u.headPersonId),
        departmentName: s.departments.find((d) => d.id === u.departmentId)?.name ?? null,
        unitCount: null,
        tone: tones?.get(u.departmentId) ?? null,
      });
    }
    case 'person': {
      const p = node.refId ? personById.get(node.refId) : undefined;
      if (!p) return null;
      const c = costs?.get(p.id);
      const m = p.managerId ? personById.get(p.managerId) : undefined;
      const unit = p.unitId ? s.units.find((u) => u.id === p.unitId) : undefined;
      const effort = [...p.effort]
        .sort((a, b) => (hospitalOrder.get(a.hospitalId) ?? 1e9) - (hospitalOrder.get(b.hospitalId) ?? 1e9))
        .map((e) => ({ hospitalId: e.hospitalId, name: hospitals.get(e.hospitalId)?.name ?? '', code: hospitals.get(e.hospitalId)?.code ?? '', bp: e.bp }));
      return {
        kind: 'person',
        personId: p.id,
        firstName: p.firstName,
        lastName: p.lastName,
        name: fullName(p),
        title: p.title,
        hasPhoto: p.hasPhoto,
        monthlyAvg: c ? c.monthlyAvg : null,
        annual: c ? c.annual : null,
        startDate: p.startDate,
        payrollHospital: hospitals.get(p.payrollHospitalId)?.name ?? '',
        effort,
        specialCase: p.specialCase,
        rd: p.rdBp > 0 ? { bp: p.rdBp, annual: c ? rdAnnualOf(c.annual, p.rdBp) : null } : null,
        // spec §6: yarı zamanlı / stajyer gibi özel durumlu kişiler net ya da brüt girilir, maliyet yaklaşıktır; SGDP ve
        // doğrudan maliyet kendi kuralıyla kesin hesaplanır (özel durum etiketi olsa da)
        approximate: p.specialCase !== null && p.specialCase.trim() !== '' && (p.payType === 'net' || p.payType === 'gross'),
        manager: m ? { name: fullName(m), outside: m.unitId !== p.unitId || m.departmentId !== p.departmentId } : null,
        departmentName: s.departments.find((d) => d.id === p.departmentId)?.name ?? '',
        unitName: unit?.name ?? null,
        tone: tones?.get(p.departmentId) ?? null,
      };
    }
  }
}
