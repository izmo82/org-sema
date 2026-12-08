import type { CostMap } from '@os/domain';
import { describe, expect, it } from 'vitest';
import { largeOrg, smallOrg } from './chart/testFixtures.ts';
import { EMPTY_FILTER } from './filter.ts';
import { buildList, exportScope } from './listModel.ts';

/** Sentetik maliyet: kişi sırası × 1000 kuruş aylık, ×12 yıllık (gerçek bordro hesabı değil). */
function fakeCosts(ids: string[]): CostMap {
  return new Map(ids.map((id, i) => [id, { months: null, monthlyAvg: (i + 1) * 1000, annual: (i + 1) * 12000 }]));
}

describe('buildList', () => {
  const s = smallOrg();
  const costs = fakeCosts(s.people.map((p) => p.id));

  it('gruplar: departman sırası, birimsizler önce, sonra birimler ada göre; ayrılan kişi ve boş grup yok', () => {
    const { groups } = buildList(s, costs, EMPTY_FILTER, null);
    expect(groups.map((g) => [g.departmentName, g.unitName])).toEqual([
      ['Finans', null], ['Finans', 'Bütçe'], ['Finans', 'Muhasebe'], ['Operasyon', null], ['Operasyon', 'Lojistik'],
    ]);
    expect(groups.flatMap((g) => g.rows.map((r) => r.person.id))).not.toContain('p10');
  });

  it('grup ve genel toplam kişi maliyetlerinin toplamıdır (kuruş tamsayı)', () => {
    const { groups, total } = buildList(s, costs, EMPTY_FILTER, null);
    const muhasebe = groups.find((g) => g.unitName === 'Muhasebe')!;
    const ids = muhasebe.rows.map((r) => r.person.id).sort();
    expect(ids).toEqual(['p2', 'p3']);
    expect(muhasebe.annual).toBe(costs.get('p2')!.annual + costs.get('p3')!.annual);
    expect(total.count).toBe(9);
    const all = s.people.filter((p) => p.active).reduce((n, p) => n + costs.get(p.id)!.annual, 0);
    expect(total.annual).toBe(all);
    expect(Number.isSafeInteger(total.monthlyAvg)).toBe(true);
  });

  it('bordro parametresi yoksa tutarlar null (ekranda "—")', () => {
    const { groups, total } = buildList(s, null, EMPTY_FILTER, null);
    expect(groups[0]!.rows[0]!.annual).toBeNull();
    expect(groups[0]!.annual).toBeNull();
    expect(total).toEqual({ count: 9, monthlyAvg: null, annual: null });
  });

  it('filtre uygulanır; toplamlar yalnız eşleşenlerden', () => {
    const { groups, total } = buildList(s, costs, { ...EMPTY_FILTER, servesHospitalIds: ['h1'], departmentIds: ['d2'] }, null);
    expect(groups.flatMap((g) => g.rows.map((r) => r.person.id)).sort()).toEqual(['p7', 'p8']);
    expect(total.annual).toBe(costs.get('p7')!.annual + costs.get('p8')!.annual);
  });

  it('sıralama grup içinde: yıllık azalan, eşitlikte ada göre; grup sırası değişmez', () => {
    const big = largeOrg();
    const c = fakeCosts(big.people.map((p) => p.id));
    const asc = buildList(big, c, EMPTY_FILTER, null);
    const desc = buildList(big, c, EMPTY_FILTER, { key: 'annual', dir: 'desc' });
    expect(desc.groups.map((g) => g.key)).toEqual(asc.groups.map((g) => g.key));
    for (const g of desc.groups) {
      const v = g.rows.map((r) => r.annual!);
      expect(v).toEqual([...v].sort((a, b) => b - a));
    }
    expect(desc.total.count).toBe(big.people.filter((p) => p.active).length);
  });

  it('hizmet verilen hastaneler: efor > 0, hastane sırasıyla, kod ve pay', () => {
    const { groups } = buildList(s, costs, EMPTY_FILTER, null);
    const p8 = groups.flatMap((g) => g.rows).find((r) => r.person.id === 'p8')!;
    expect(p8.served).toEqual([
      { hospitalId: 'h1', code: 'MRK', name: 'Merkez Hastanesi', bp: 6000 },
      { hospitalId: 'h2', code: 'KZY', name: 'Kuzey Tıp Merkezi', bp: 4000 },
    ]);
    expect(p8.payrollHospital).toBe('Kuzey Tıp Merkezi');
  });
});

describe('exportScope (dışa aktarılan dosyanın kapsamı görünür)', () => {
  it('ekranla dosya aynıysa düz etiket, not yok, bildirim eki yok', () => {
    expect(exportScope({ filtered: false, liveRaise: false, scenario: 'none' })).toEqual({ label: 'list.export', notes: [], allStaffToast: false, disabled: false });
  });
  it('filtre etkinse "tüm kadro" etiketi, not ve bildirim eki', () => {
    expect(exportScope({ filtered: true, liveRaise: false, scenario: 'none' })).toEqual({ label: 'list.exportAllStaff', notes: ['list.exportAll'], allStaffToast: true, disabled: false });
  });
  it('canlı artışlı görünümde dosyada artış yok: aynı etiket, artış notu', () => {
    expect(exportScope({ filtered: false, liveRaise: true, scenario: 'none' })).toEqual({ label: 'list.exportAllStaff', notes: ['list.exportNoRaise'], allStaffToast: true, disabled: false });
    expect(exportScope({ filtered: true, liveRaise: true, scenario: 'none' }).notes).toEqual(['list.exportAll', 'list.exportNoRaise']);
  });
  it('senaryoda dosya senaryonun; artış anahtarı senaryoda yok sayılır', () => {
    expect(exportScope({ filtered: false, liveRaise: true, scenario: 'draft' })).toEqual({ label: 'list.export', notes: ['list.exportScenario'], allStaffToast: false, disabled: false });
    expect(exportScope({ filtered: true, liveRaise: false, scenario: 'draft' }).label).toBe('list.exportAllStaff');
  });
  it('onaylanmış senaryo: dosya ve ekran güncel canlı veri; onay notu (fix 1, D3)', () => {
    expect(exportScope({ filtered: false, liveRaise: false, scenario: 'approved' })).toEqual({ label: 'list.export', notes: ['list.exportApproved'], allStaffToast: false, disabled: false });
    expect(exportScope({ filtered: true, liveRaise: false, scenario: 'approved' }).notes).toEqual(['list.exportApproved', 'list.exportAll']);
  });
  it('arşivlenmiş senaryoda dışa aktarma kapalı, neden görünür', () => {
    expect(exportScope({ filtered: true, liveRaise: false, scenario: 'archived' })).toEqual({ label: 'list.export', notes: ['list.exportArchived'], allStaffToast: false, disabled: true });
  });
});

describe('kadro hastanesi kısa kodu (dar sütun; tam ad başlıkta)', () => {
  it('satır kadro hastanesinin kodunu ve adını taşır', () => {
    const s = smallOrg();
    const { groups } = buildList(s, null, EMPTY_FILTER, null, () => '');
    const row = groups[0]!.rows[0]!;
    const h = s.hospitals.find((x) => x.id === row.person.payrollHospitalId)!;
    expect(row.payrollCode).toBe(h.code);
    expect(row.payrollHospital).toBe(h.name);
  });
});

describe('listBarCommands (fix round 1 Z1): boş kuruluş çıkmaz sokak değildir', async () => {
  const { listBarCommands } = await import('./listModel.ts');
  it('hiç çalışan yokken yöneticide "Yeni kişi (işe giriş)" yine görünür; daralt/dışa aktar gizli', () => {
    expect(listBarCommands(0, true)).toEqual({ bar: true, toggle: false, exportFile: false, hire: true });
    expect(listBarCommands(0, false)).toEqual({ bar: false, toggle: false, exportFile: false, hire: false });
  });
  it('çalışan varken önceki eylemler değişmez', () => {
    expect(listBarCommands(5, false)).toEqual({ bar: true, toggle: true, exportFile: true, hire: false });
    expect(listBarCommands(5, true)).toEqual({ bar: true, toggle: true, exportFile: true, hire: true });
  });
});

describe('liste boş durumu (fix round 2 Z6): filtre yokken kişi yoksa "Henüz kişi yok", filtre varsa "Filtreye uyan kişi yok"', async () => {
  const { listEmptyState } = await import('./listModel.ts');
  it('kişi yok: yöneticide Yeni kişi + Excel içe aktarma, kullanıcıda salt okunur metin', () => {
    expect(listEmptyState({ activeTotal: 0, shown: 0, filtered: false, isAdmin: true, canHire: true }))
      .toEqual({ kind: 'noPeople', title: 'list.noPeopleTitle', body: 'list.noPeopleBodyAdmin', actions: ['hire', 'import'] });
    expect(listEmptyState({ activeTotal: 0, shown: 0, filtered: false, isAdmin: false, canHire: false }))
      .toEqual({ kind: 'noPeople', title: 'list.noPeopleTitle', body: 'list.noPeopleBodyUser', actions: [] });
    // yönetici senaryo açıkken (canlı işe giriş kapalı): yalnız içe aktarma
    expect(listEmptyState({ activeTotal: 0, shown: 0, filtered: false, isAdmin: true, canHire: false })?.actions).toEqual(['import']);
  });
  it('filtre yokken satır yoksa filtre iletisi değil kişi-yok durumu; filtre varken filtre iletisi ve temizle', () => {
    expect(listEmptyState({ activeTotal: 3, shown: 0, filtered: false, isAdmin: true, canHire: true })?.kind).toBe('noPeople');
    expect(listEmptyState({ activeTotal: 3, shown: 0, filtered: true, isAdmin: false, canHire: false }))
      .toEqual({ kind: 'noMatch', title: 'list.emptyTitle', body: 'list.emptyBody', actions: ['clearFilter'] });
    expect(listEmptyState({ activeTotal: 3, shown: 2, filtered: true, isAdmin: true, canHire: true })).toBeNull();
  });
});
