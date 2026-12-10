import { applyOps, costPeople, summarize, type OpBody, type OrgState, type ScenarioOp } from '@os/domain';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../api.ts';
import { person, smallOrg } from '../chart/testFixtures.ts';
import {
  commitOnce,
  commitWithRetry,
  compareRows,
  describeOps,
  displayState,
  editReducer,
  effectiveOps,
  initialEdit,
  shortName,
  loadErrorOf,
  isNotFound,
  comparable,
  compareChoice,
  type EditState,
} from './model.ts';

const op = (id: string, body: OpBody): ScenarioOp => ({ id, createdAt: '2026-12-07T10:00:00Z', createdBy: 'u', body });
const move = (personId: string, toDepartmentId: string, toUnitId: string | null, toManagerId: string | null): OpBody =>
  ({ kind: 'movePerson', personId, toDepartmentId, toUnitId, toManagerId });

describe('editReducer: iyimser işlem durumu', () => {
  const loaded = editReducer(initialEdit, { type: 'loaded', ops: [op('o1', move('p3', 'd1', 'u2', 'p4'))], revision: 1 });

  it('yükleme sunucu işlemlerini ve sürümü alır', () => {
    expect(loaded.revision).toBe(1);
    expect(effectiveOps(loaded).map((o) => o.id)).toEqual(['o1']);
  });
  it('ekleme hemen etkin listeye girer; onaylanınca geçici kimlik sunucununkiyle değişir', () => {
    const s1 = editReducer(loaded, { type: 'addStart', tempId: 't1', body: move('p5', 'd2', 'u3', 'p7') });
    expect(effectiveOps(s1).map((o) => o.id)).toEqual(['o1', 't1']);
    expect(s1.pendingAdds).toHaveLength(1);
    const s2 = editReducer(s1, { type: 'addDone', tempId: 't1', op: op('o2', move('p5', 'd2', 'u3', 'p7')), revision: 2 });
    expect(effectiveOps(s2).map((o) => o.id)).toEqual(['o1', 'o2']);
    expect(s2.pendingAdds).toHaveLength(0);
    expect(s2.revision).toBe(2);
  });
  it('başarısız ekleme geri alınır', () => {
    const s1 = editReducer(loaded, { type: 'addStart', tempId: 't1', body: move('p5', 'd2', 'u3', 'p7') });
    const s2 = editReducer(s1, { type: 'addFailed', tempId: 't1' });
    expect(effectiveOps(s2).map((o) => o.id)).toEqual(['o1']);
    expect(s2.revision).toBe(1);
  });
  it('geri alma (silme) hemen etkin listeden düşer; başarısızsa geri gelir', () => {
    const s1 = editReducer(loaded, { type: 'removeStart', opId: 'o1' });
    expect(effectiveOps(s1)).toEqual([]);
    expect(editReducer(s1, { type: 'removeFailed', opId: 'o1' }).pendingRemovals).toEqual([]);
    expect(effectiveOps(editReducer(s1, { type: 'removeFailed', opId: 'o1' })).map((o) => o.id)).toEqual(['o1']);
    const s3 = editReducer(s1, { type: 'removeDone', opId: 'o1', revision: 2 });
    expect(effectiveOps(s3)).toEqual([]);
    expect(s3.serverOps).toEqual([]);
    expect(s3.revision).toBe(2);
  });
  it('yeniden yükleme bekleyen eklemeleri korur; çakışmalar yalnız var olan işlemler için kalır', () => {
    const s1 = editReducer(loaded, { type: 'conflicts', results: [{ opId: 'o1', ok: false, error: 'cycle' }, { opId: 'x', ok: false, error: 'notFound' }] });
    expect(s1.conflicts).toEqual({ o1: 'cycle' });
    const s2 = editReducer(editReducer(s1, { type: 'addStart', tempId: 't1', body: move('p5', 'd2', 'u3', 'p7') }), {
      type: 'loaded', ops: [], revision: 3,
    });
    expect(s2.conflicts).toEqual({});
    expect(effectiveOps(s2).map((o) => o.id)).toEqual(['t1']);
    expect(s2.revision).toBe(3);
  });
  it('başka senaryoya geçişte sıfırlanır (bekleyenler ve çakışmalar taşınmaz)', () => {
    const s1 = editReducer(editReducer(loaded, { type: 'addStart', tempId: 't1', body: move('p5', 'd2', 'u3', 'p7') }), {
      type: 'conflicts', results: [{ opId: 'o1', ok: false, error: 'cycle' }],
    });
    expect(editReducer(s1, { type: 'reset' })).toEqual(initialEdit);
  });
  it('başarılı onay çakışma sonuçlarını boş bırakır (ok olanlar listeye girmez)', () => {
    const s = editReducer(loaded, { type: 'conflicts', results: [{ opId: 'o1', ok: true }] });
    expect(s.conflicts).toEqual({});
  });
});

describe('commitWithRetry: eski sürümde bir kez yenile ve yeniden dene', () => {
  const stale = () => new ApiError(409, 'staleRevision', { revision: 5 });
  it('ilk denemede başarı', async () => {
    const calls: number[] = [];
    const r = await commitWithRetry({ send: async (rev) => { calls.push(rev); return 'ok'; }, revision: () => 4, refetch: async () => 9 });
    expect(r).toEqual({ ok: true, value: 'ok' });
    expect(calls).toEqual([4]);
  });
  it('staleRevision: yeniler, yeni sürümle bir kez daha dener', async () => {
    const calls: number[] = [];
    let refetched = 0;
    const r = await commitWithRetry({
      send: async (rev) => { calls.push(rev); if (rev === 4) throw stale(); return 'ok'; },
      revision: () => 4,
      refetch: async () => { refetched++; return 5; },
    });
    expect(r).toEqual({ ok: true, value: 'ok' });
    expect(calls).toEqual([4, 5]);
    expect(refetched).toBe(1);
  });
  it('ikinci deneme de başarısızsa vazgeçer (geri alma çağıranın işi)', async () => {
    const calls: number[] = [];
    const r = await commitWithRetry({ send: async (rev) => { calls.push(rev); throw stale(); }, revision: () => 4, refetch: async () => 5 });
    expect(r.ok).toBe(false);
    expect(calls).toEqual([4, 5]);
  });
  it('başka hata: yeniden denemez', async () => {
    const calls: number[] = [];
    const err = new ApiError(409, 'scenarioClosed');
    const r = await commitWithRetry({ send: async (rev) => { calls.push(rev); throw err; }, revision: () => 4, refetch: async () => 5 });
    expect(r).toEqual({ ok: false, error: err });
    expect(calls).toEqual([4]);
  });
});

describe('displayState: farkın şemada gösterimi', () => {
  const live = smallOrg();
  const view = (bodies: OpBody[]): OrgState => applyOps(live, bodies.map((b, i) => op(`o${i}`, b))).state;

  it('değişiklik yoksa görünüm aynen, işaret yok', () => {
    const d = displayState(live, live);
    expect(d.state).toEqual(live);
    expect(d.diff.size).toBe(0);
  });
  it('taşınan kişi: yeni yerinde "moved", eski yerinde hayalet', () => {
    const d = displayState(live, view([move('p3', 'd1', 'u2', 'p4')]));
    expect(d.diff.get('per:p3')).toBe('moved');
    expect(d.diff.get('per:p3~was')).toBe('ghost');
    const ghost = d.state.people.find((p) => p.id === 'p3~was')!;
    expect(ghost).toMatchObject({ unitId: 'u1', managerId: 'p2', active: true });
    expect(d.ghostOf.get('per:p3~was')).toBe('per:p3');
  });
  it('yalnız yöneticisi değişen kişi de taşınmış sayılır', () => {
    const d = displayState(live, view([move('p9', 'd1', 'u2', 'p4')]));
    expect(d.diff.get('per:p9')).toBe('moved');
  });
  it('eklenen kişi, birim ve departman "added"', () => {
    const np = person({ id: 'n1', departmentId: 'd3' });
    const d = displayState(live, view([
      { kind: 'addDepartment', department: { id: 'd9', name: 'Yeni', description: '', accent: '', headPersonId: null } },
      { kind: 'addUnit', unit: { id: 'u9', departmentId: 'd3', name: 'Yeni birim', description: '', headPersonId: null } },
      { kind: 'addPerson', person: np },
    ]));
    expect(d.diff.get('dep:d9')).toBe('added');
    expect(d.diff.get('unit:u9')).toBe('added');
    expect(d.diff.get('per:n1')).toBe('added');
  });
  it('ayrılan kişi canlıdaki yerinde "removed" olarak kalır (görünümde etkin, sayıma girmez)', () => {
    const d = displayState(live, view([{ kind: 'removePerson', personId: 'p5' }]));
    expect(d.diff.get('per:p5')).toBe('removed');
    expect(d.state.people.find((p) => p.id === 'p5')).toMatchObject({ active: true, unitId: 'u2', managerId: 'p4' });
  });
  it('ayrılanın astları yalnız bu yüzden yönetici değiştirdiyse taşınmış sayılmaz', () => {
    const d = displayState(live, view([{ kind: 'removePerson', personId: 'p2' }]));
    expect(d.diff.get('per:p2')).toBe('removed');
    expect(d.diff.has('per:p3')).toBe(false);
  });
  it('taşınan birim: birim "moved", eski departmanda hayalet; üyeleri tek tek taşınmış sayılmaz', () => {
    const d = displayState(live, view([{ kind: 'moveUnit', unitId: 'u1', toDepartmentId: 'd2' }]));
    expect(d.diff.get('unit:u1')).toBe('moved');
    expect(d.diff.get('unit:u1~was')).toBe('ghost');
    expect(d.state.units.find((u) => u.id === 'u1~was')).toMatchObject({ departmentId: 'd1' });
    expect(d.diff.has('per:p2')).toBe(false);
    expect(d.diff.has('per:p3')).toBe(false);
  });
  it('kaldırılan birim canlıdaki yerinde "removed"; üyeleri taşınmış', () => {
    const d = displayState(live, view([{ kind: 'removeUnit', unitId: 'u2', moveMembersToUnitId: 'u1' }]));
    expect(d.diff.get('unit:u2')).toBe('removed');
    expect(d.state.units.some((u) => u.id === 'u2')).toBe(true);
    expect(d.diff.get('per:p5')).toBe('moved');
  });
});

describe('shortName ve describeOps: değişiklik listesi metni', () => {
  const live = smallOrg();
  live.people.find((p) => p.id === 'p3')!.firstName = 'Ayşe';
  live.people.find((p) => p.id === 'p3')!.lastName = 'kaya';
  live.units.find((u) => u.id === 'u1')!.name = 'Ağ Birimi';
  live.units.find((u) => u.id === 'u2')!.name = 'Sistem Birimi';

  it('ad + soyadın Türkçe büyük ilk harfi', () => {
    expect(shortName({ firstName: 'Ayşe', lastName: 'kaya' })).toBe('Ayşe K.');
    expect(shortName({ firstName: 'Can', lastName: 'ışık' })).toBe('Can I.');
    expect(shortName({ firstName: 'Cem', lastName: 'işler' })).toBe('Cem İ.');
    expect(shortName({ firstName: 'Tek', lastName: '' })).toBe('Tek');
  });
  it('kişi taşıma: "Ayşe K. · Ağ Birimi → Sistem Birimi"', () => {
    const rows = describeOps(live, [op('o1', move('p3', 'd1', 'u2', 'p4'))]);
    expect(rows).toEqual([{ opId: 'o1', kind: 'movePerson', text: 'Ayşe K. · Ağ Birimi → Sistem Birimi', focus: 'per:p3' }]);
  });
  it('yalnız yönetici değişimi ve departmana (birimsiz) taşıma', () => {
    const rows = describeOps(live, [op('a', move('p9', 'd1', 'u2', 'p4')), op('b', move('p3', 'd2', null, 'p6'))]);
    // p9 (u2) yöneticisi p7 → p4; kap değişmez
    expect(rows[0]!.text).toBe('Ad P. · Yönetici: Ad P. → Ad P.');
    expect(rows[1]!.text).toBe('Ayşe K. · Ağ Birimi → Operasyon');
  });
  it('işlemler sırayla anlatılır (önceki işlemin sonucu sonrakinin "önce"si)', () => {
    const rows = describeOps(live, [op('a', move('p3', 'd1', 'u2', 'p4')), op('b', move('p3', 'd2', 'u3', 'p7'))]);
    expect(rows[1]!.text).toBe('Ayşe K. · Sistem Birimi → Lojistik');
  });
  it('diğer işlem türleri', () => {
    const np = person({ id: 'n1', firstName: 'Deniz', lastName: 'Ak', departmentId: 'd1', unitId: 'u1' });
    const rows = describeOps(live, [
      op('1', { kind: 'addPerson', person: np }),
      op('2', { kind: 'removePerson', personId: 'p5' }),
      op('3', { kind: 'moveUnit', unitId: 'u1', toDepartmentId: 'd2' }),
      op('4', { kind: 'addUnit', unit: { id: 'u9', departmentId: 'd3', name: 'Denetim', description: '', headPersonId: null } }),
      op('5', { kind: 'addDepartment', department: { id: 'd9', name: 'Strateji', description: '', accent: '', headPersonId: null } }),
      op('6', { kind: 'setPayrollHospital', personIds: ['p8'], hospitalId: 'h1' }),
      op('7', { kind: 'removeUnit', unitId: 'u2', moveMembersToUnitId: null }),
    ]);
    expect(rows.map((r) => r.text)).toEqual([
      'Yeni kişi: Deniz A. · Ağ Birimi',
      'Ayrılış: Ad P. · Sistem Birimi',
      'Ağ Birimi · Finans → Operasyon',
      'Yeni birim: Denetim · Kalite',
      'Yeni departman: Strateji',
      'Ad P. · Kadro: Kuzey Tıp Merkezi → Merkez Hastanesi',
      'Birim kaldırıldı: Sistem Birimi',
    ]);
    expect(rows.map((r) => r.focus)).toEqual(['per:n1', 'per:p5', 'unit:u1', 'unit:u9', 'dep:d9', 'per:p8', 'unit:u2']);
  });
  it('hiçbir metinde tutar yok (setPay yalnız "ücret değişti")', () => {
    const rows = describeOps(live, [op('1', { kind: 'setPay', personId: 'p3', payType: 'gross', payAmount: 12_345_678 })]);
    expect(rows[0]!.text).toBe('Ayşe K. · Ücret değişti');
    expect(rows[0]!.text).not.toMatch(/\d/);
  });
  it('ARGE süresi (setRd): kişi ve yeni yüzde; odak kişi', () => {
    const rows = describeOps(live, [op('1', { kind: 'setRd', personId: 'p3', rdBp: 4000 }), op('2', { kind: 'setRd', personId: 'p3', rdBp: 1250 }), op('3', { kind: 'setRd', personId: 'p3', rdBp: 0 })]);
    expect(rows.map((r) => [r.kind, r.text, r.focus])).toEqual([
      ['setRd', 'Ayşe K. · ARGE süresi %40', 'per:p3'],
      ['setRd', 'Ayşe K. · ARGE süresi %12,5', 'per:p3'],
      ['setRd', 'Ayşe K. · ARGE süresi %0', 'per:p3'],
    ]);
  });
  it('efor ve ARGE birlikte (setEffort rdBp, Task 2b): ARGE yüzdesi de yazılır; rdBp yoksa metin eskisi gibi', () => {
    const rows = describeOps(live, [
      op('1', { kind: 'setEffort', personId: 'p3', effort: [{ hospitalId: 'h1', bp: 6000 }], rdBp: 4000 }),
      op('2', { kind: 'setEffort', personId: 'p3', effort: [{ hospitalId: 'h1', bp: 10000 }] }),
    ]);
    expect(rows.map((r) => [r.kind, r.text, r.focus])).toEqual([
      ['setEffort', 'Ayşe K. · Efor dağılımı değişti, ARGE süresi %40', 'per:p3'],
      ['setEffort', 'Ayşe K. · Efor dağılımı değişti', 'per:p3'],
    ]);
  });
});

describe('compareRows: iki taraf, fark ve yön', () => {
  const live = smallOrg();
  const fakeSummary = (s: OrgState) => {
    // maliyet: kişi başına payAmount (sentetik; parametresiz)
    const costs = new Map(s.people.filter((p) => p.active).map((p) => [p.id, { months: [], annual: p.payAmount, monthlyAvg: Math.round(p.payAmount / 12) }]));
    return summarize(s, costs as unknown as ReturnType<typeof costPeople>);
  };
  it('toplam, kişi sayısı, departman ve kadro hastanesi satırları; yön işaretli', () => {
    const b = applyOps(live, [op('1', { kind: 'removePerson', personId: 'p3' }), op('2', { kind: 'addDepartment', department: { id: 'd9', name: 'Strateji', description: '', accent: '', headPersonId: null } })]).state;
    const rows = compareRows({ state: live, summary: fakeSummary(live) }, { state: b, summary: fakeSummary(b) });
    expect(rows.total).toMatchObject({ a: rows.total.a, b: rows.total.a - 5_000_000, diff: -5_000_000, dir: 'down' });
    expect(rows.headcount).toMatchObject({ diff: -1, dir: 'down' });
    const fin = rows.departments.find((r) => r.id === 'd1')!;
    expect(fin).toMatchObject({ name: 'Finans', diff: -5_000_000, dir: 'down' });
    expect(rows.departments.find((r) => r.id === 'd2')).toMatchObject({ diff: 0, dir: 'same' });
    expect(rows.departments.find((r) => r.id === 'd9')).toMatchObject({ name: 'Strateji', a: 0, b: 0, dir: 'same' });
    expect(rows.hospitals.map((r) => r.id)).toEqual(['h1', 'h2']);
    expect(rows.hospitals[0]).toMatchObject({ name: 'Merkez Hastanesi', dir: 'down' });
  });
  it('artış "up"', () => {
    const b = applyOps(live, [op('1', { kind: 'setPay', personId: 'p3', payType: 'net', payAmount: 6_000_000 })]).state;
    const rows = compareRows({ state: live, summary: fakeSummary(live) }, { state: b, summary: fakeSummary(b) });
    expect(rows.total).toMatchObject({ diff: 1_000_000, dir: 'up' });
  });
});

// EditState tipi dışa açık (bileşenler kullanır)
const _typecheck: EditState = initialEdit;
void _typecheck;

describe('loadErrorOf: sayfanın yükleme hatası (fix 1, C1)', () => {
  const boom = new ApiError(500, 'internal', {});
  const gone = new ApiError(404, 'notFound', {});
  it('senaryo ayrıntısının 404 dışı hatası sayfa hatasıdır (sonsuz iskelet olmasın)', () => {
    expect(loadErrorOf([null, null], boom)).toBe(boom);
    expect(loadErrorOf([null, null], new TypeError('ağ'))).toBeInstanceOf(TypeError);
  });
  it('404 sayfa hatası değil ("bulunamadı" bildirimi ayrı)', () => {
    expect(loadErrorOf([null, null], gone)).toBeNull();
    expect(isNotFound(gone)).toBe(true);
    expect(isNotFound(boom)).toBe(false);
    expect(isNotFound(null)).toBe(false);
  });
  it('canlı ve parametre hataları önce gelir', () => {
    const e1 = new ApiError(503, 'x', {});
    expect(loadErrorOf([e1, null], boom)).toBe(e1);
    expect(loadErrorOf([null, e1], null)).toBe(e1);
    expect(loadErrorOf([null, null], null)).toBeNull();
  });
});

describe('compareChoice: karşılaştırmada yalnız canlı ve taslak (fix 1, C2)', () => {
  const list = [
    { id: 'd', status: 'draft' as const },
    { id: 'a', status: 'approved' as const },
    { id: 'r', status: 'archived' as const },
  ];
  it('seçicide yalnız taslaklar', () => {
    expect(comparable(list).map((s) => s.id)).toEqual(['d']);
  });
  it('URL kapalı senaryoyu adlandırırsa "kapalı" (rakam gösterilmez)', () => {
    expect(compareChoice('canli', list, 'canli')).toBe('live');
    expect(compareChoice('d', list, 'canli')).toBe('draft');
    expect(compareChoice('a', list, 'canli')).toBe('closed');
    expect(compareChoice('r', list, 'canli')).toBe('closed');
    expect(compareChoice('yok', list, 'canli')).toBe('unknown');
  });
  it('liste henüz yoksa bekler', () => {
    expect(compareChoice('d', undefined, 'canli')).toBe('pending');
  });
});

// Final fix wave F-B1: onay yalnız bir kez gönderilir; eski sürümde yeniden denenmez (kullanıcının görmediği işlemler
// uygulanmasın), senaryo yenilenir ve `stale` döner.
describe('commitOnce: onay eski sürümde yeniden denenmez', () => {
  const stale = () => new ApiError(409, 'staleRevision', { revision: 5 });
  it('ilk denemede başarı', async () => {
    const calls: number[] = [];
    const r = await commitOnce({ send: async (rev) => { calls.push(rev); return 'ok'; }, revision: () => 4, refetch: async () => 9 });
    expect(r).toEqual({ ok: true, value: 'ok' });
    expect(calls).toEqual([4]);
  });
  it('staleRevision: bir kez gönderir, yeniler, yeniden göndermez; stale döner', async () => {
    const calls: number[] = [];
    let refetched = 0;
    const r = await commitOnce({
      send: async (rev) => { calls.push(rev); if (rev === 4) throw stale(); return 'ok'; },
      revision: () => 4,
      refetch: async () => { refetched++; return 5; },
    });
    expect(r).toEqual({ ok: false, stale: true });
    expect(calls).toEqual([4]);
    expect(refetched).toBe(1);
  });
  it('başka hata: yenilemeden başarısız döner', async () => {
    let refetched = 0;
    const err = new ApiError(409, 'conflicts', { conflicts: [] });
    const r = await commitOnce({ send: async () => { throw err; }, revision: () => 4, refetch: async () => { refetched++; return 5; } });
    expect(r).toEqual({ ok: false, stale: false, error: err });
    expect(refetched).toBe(0);
  });
});

describe('describeOps: maliyeti sıfırla', () => {
  const live = smallOrg();
  live.people.find((p) => p.id === 'p3')!.firstName = 'Ayşe';
  live.people.find((p) => p.id === 'p3')!.lastName = 'kaya';
  it('açma ve kapama ayrı girdi (costZeroOn / costZeroOff)', () => {
    const rows = describeOps(live, [
      op('a', { kind: 'setCostZero', personId: 'p3', on: true }),
      op('b', { kind: 'setCostZero', personId: 'p3', on: false }),
    ]);
    expect(rows[0]).toEqual({ opId: 'a', kind: 'setCostZero', variant: 'costZeroOn', text: 'Ayşe K.: maliyet sıfırlandı (çıkış)', focus: 'per:p3' });
    expect(rows[1]).toMatchObject({ variant: 'costZeroOff', text: 'Ayşe K.: maliyet sıfırlama geri alındı' });
  });
});
