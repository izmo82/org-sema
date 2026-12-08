import { applyOps, wouldCycle } from '@os/domain';
import { describe, expect, it } from 'vitest';
import { dropToOp } from '../chart/dnd.ts';
import { nodeIds } from '../chart/layout.ts';
import { largeOrg, smallOrg } from '../chart/testFixtures.ts';
import { moveDefaults, moveFormChange, moveOptions, movePlace, moveSourceFor, moveTarget, moveVerdict, type MoveForm } from './moveModel.ts';

// smallOrg: d1: p1 (müdür) · u1 (p2 → p3) · u2 (p4 → p5, p9↗p7) | d2: p6 · u3 (p7 → p8) | d3 boş (sorumlu yok); p10 ayrılmış
const P = (id: string) => ({ kind: 'person', id }) as const;
const U = (id: string) => ({ kind: 'unit', id }) as const;

describe('"Taşı…" iletişim kutusunun modeli (Task 17 fix round 1, R5b): sürüklemeye tek dokunuşluk seçenek', () => {
  const s = smallOrg();

  it('kaynak: şemadaki etkin kişi ya da birim düğümü; hayalet, departman, kök ve ayrılmış kişi değil', () => {
    expect(moveSourceFor(s, nodeIds.person('p3'))).toEqual(P('p3'));
    expect(moveSourceFor(s, nodeIds.unit('u1'))).toEqual(U('u1'));
    expect(moveSourceFor(s, `${nodeIds.person('p3')}~was`)).toBeNull();
    expect(moveSourceFor(s, nodeIds.department('d1'))).toBeNull();
    expect(moveSourceFor(s, nodeIds.root)).toBeNull();
    expect(moveSourceFor(s, nodeIds.person('p10'))).toBeNull();
    expect(moveSourceFor(s, null)).toBeNull();
  });

  it('açılışta bugünkü yer seçili: karar "Zaten burada" (gönderim kapalı)', () => {
    expect(moveDefaults(s, P('p3'))).toEqual({ departmentId: 'd1', unitId: 'u1', managerId: 'p2' });
    expect(moveVerdict(s, P('p3'), moveDefaults(s, P('p3')))).toEqual({ ok: false, reason: 'noop' });
    expect(moveDefaults(s, U('u1'))).toEqual({ departmentId: 'd1', unitId: '', managerId: '' });
    expect(moveVerdict(s, U('u1'), moveDefaults(s, U('u1')))).toEqual({ ok: false, reason: 'noop' });
  });

  it('seçenekler: birimler seçilen departmanın; yöneticiler o birimin (birimsizde departman kökünün) etkin kişileri', () => {
    const o = moveOptions(s, P('p5'), { departmentId: 'd2', unitId: 'u3', managerId: '' });
    expect(o.departments.map((d) => d.id)).toEqual(['d1', 'd2', 'd3']);
    expect(o.units.map((u) => u.id)).toEqual(['u3']);
    expect(o.managers.map((p) => p.id).sort()).toEqual(['p7', 'p8']);
    expect(moveOptions(s, P('p5'), { departmentId: 'd2', unitId: '', managerId: '' }).managers.map((p) => p.id)).toEqual(['p6']);
    // birim taşımada yalnız departman seçilir
    const u = moveOptions(s, U('u1'), moveDefaults(s, U('u1')));
    expect(u.units).toEqual([]);
    expect(u.managers).toEqual([]);
  });

  it('kendi alt ağacı ve kendisi yönetici seçeneğinde yok; ayrılmış kişi yok', () => {
    // p2'nin astı p3; p10 ayrılmış. Fix round 2 (Z8): bugünkü yerinde bugünkü yöneticisi p1 (departman kökünde) de
    // seçenektir (önceden [] bekleniyordu; açılış bu yüzden "taşınabilir" çıkıyordu). Astı p3 yine yok.
    expect(moveOptions(s, P('p2'), { departmentId: 'd1', unitId: 'u1', managerId: '' }).managers.map((m) => m.id)).toEqual(['p1']);
    // p1 (departman müdürü) birim u1'e: p2 ve p3 onun alt ağacında
    expect(moveOptions(s, P('p1'), { departmentId: 'd1', unitId: 'u1', managerId: '' }).managers).toEqual([]);
    // büyük örgütte: sunulan her yönetici geçerli (ne kendisi ne alt ağacı)
    const L = largeOrg();
    for (const p of L.people.filter((x) => x.active)) {
      for (const d of L.departments) {
        for (const unitId of ['', ...L.units.filter((u) => u.departmentId === d.id).map((u) => u.id)]) {
          for (const m of moveOptions(L, P(p.id), { departmentId: d.id, unitId, managerId: '' }).managers) {
            expect(m.id).not.toBe(p.id);
            expect(wouldCycle(L, p.id, m.id)).toBe(false);
          }
        }
      }
    }
  });

  it('işlem sürükle-bırakla aynı: yönetici seçiliyse kişiye, yoksa birime, o da yoksa departmana bırakmak', () => {
    expect(moveTarget(P('p5'), { departmentId: 'd2', unitId: 'u3', managerId: 'p8' })).toEqual(P('p8'));
    expect(moveTarget(P('p5'), { departmentId: 'd2', unitId: 'u3', managerId: '' })).toEqual(U('u3'));
    expect(moveTarget(P('p5'), { departmentId: 'd2', unitId: '', managerId: '' })).toEqual({ kind: 'department', id: 'd2' });
    expect(moveTarget(U('u1'), { departmentId: 'd2', unitId: '', managerId: '' })).toEqual({ kind: 'department', id: 'd2' });
    expect(moveVerdict(s, P('p5'), { departmentId: 'd2', unitId: 'u3', managerId: '' })).toEqual(dropToOp(s, P('p5'), U('u3')));
    expect(moveVerdict(s, P('p5'), { departmentId: 'd2', unitId: 'u3', managerId: '' })).toEqual({
      ok: true, body: { kind: 'movePerson', personId: 'p5', toDepartmentId: 'd2', toUnitId: 'u3', toManagerId: 'p7' },
    });
    expect(moveVerdict(s, U('u1'), { departmentId: 'd2', unitId: '', managerId: '' })).toEqual({ ok: true, body: { kind: 'moveUnit', unitId: 'u1', toDepartmentId: 'd2' } });
    // büyük örgütte her seçim dropToOp ile aynı ve geçerli olan applyOps ile hatasız uygulanır
    const L = largeOrg();
    const sample = L.people.filter((x) => x.active).filter((_, i) => i % 7 === 0);
    for (const p of sample) {
      for (const d of L.departments) {
        for (const unitId of ['', ...L.units.filter((u) => u.departmentId === d.id).map((u) => u.id)]) {
          const base: MoveForm = { departmentId: d.id, unitId, managerId: '' };
          for (const managerId of ['', ...moveOptions(L, P(p.id), base).managers.map((m) => m.id)]) {
            const f = { ...base, managerId };
            const v = moveVerdict(L, P(p.id), f);
            // Fix round 2 (Z8): bugünkü yer + bugünkü yönetici "Zaten burada"dır (matris yöneticide bırakma hedefi kişiyi
            // yöneticinin birimine taşırdı); diğer her seçim önceki gibi dropToOp ile aynı.
            if (d.id === p.departmentId && unitId === (p.unitId ?? '') && managerId === (p.managerId ?? '')) { expect(v).toEqual({ ok: false, reason: 'noop' }); continue; }
            expect(v).toEqual(dropToOp(L, P(p.id), moveTarget(P(p.id), f)));
            if (v.ok) expect(applyOps(L, [{ id: 'o', createdAt: '', createdBy: '', body: v.body }]).results[0]).toEqual({ opId: 'o', ok: true });
          }
        }
      }
    }
  });

  it('kendi astının sorumlu olduğu birime taşımak sürüklemedeki nedenle reddedilir (döngü)', () => {
    expect(moveVerdict(s, P('p1'), { departmentId: 'd1', unitId: 'u1', managerId: '' })).toEqual({ ok: false, reason: 'cycle' });
  });

  it('departman değişince birim ve yönetici sıfırlanır; birim değişince yönetici sıfırlanır', () => {
    const f = moveDefaults(s, P('p3'));
    expect(moveFormChange(f, 'departmentId', 'd2')).toEqual({ departmentId: 'd2', unitId: '', managerId: '' });
    expect(moveFormChange(f, 'unitId', 'u2')).toEqual({ departmentId: 'd1', unitId: 'u2', managerId: '' });
    expect(moveFormChange(f, 'managerId', '')).toEqual({ departmentId: 'd1', unitId: 'u1', managerId: '' });
  });

  it('sonuç satırı: yeni departman, birim ve yönetici adları (işlemden)', () => {
    expect(movePlace(s, { kind: 'movePerson', personId: 'p5', toDepartmentId: 'd2', toUnitId: 'u3', toManagerId: 'p7' }))
      .toEqual({ department: 'Operasyon', unit: 'Lojistik', manager: 'Ad P7' });
    expect(movePlace(s, { kind: 'movePerson', personId: 'p5', toDepartmentId: 'd3', toUnitId: null, toManagerId: null }))
      .toEqual({ department: 'Kalite', unit: null, manager: null });
    expect(movePlace(s, { kind: 'moveUnit', unitId: 'u1', toDepartmentId: 'd2' })).toEqual({ department: 'Operasyon', unit: 'Muhasebe', manager: null });
  });
});

describe('"Taşı…" açılışı her kaynakta "Zaten burada" (Task 17 fix round 2, Z8)', () => {
  // Yöneticisi kendi biriminin dışında olan kişi (matris; smallOrg p9 ↗ p7): açılışta yönetici seçeneklerde yoktu,
  // varsayılan birim sorumlusuna düşüyor ve karar "taşınabilir" çıkıyordu (tek tık yeniden bağlardı).
  it('smallOrg p9 (yöneticisi p7 başka departmanda): açılış bugünkü yönetici seçili, karar noop', () => {
    const s = smallOrg();
    const f = moveDefaults(s, P('p9'));
    expect(f).toEqual({ departmentId: 'd1', unitId: 'u2', managerId: 'p7' });
    expect(moveOptions(s, P('p9'), f).managers.map((p) => p.id)).toContain('p7');
    expect(moveVerdict(s, P('p9'), f)).toEqual({ ok: false, reason: 'noop' });
  });
  it('büyük ve küçük örgütte her etkin kişi ve her birim: açılış kararı noop; seçili yönetici seçeneklerde', () => {
    for (const s of [smallOrg(), largeOrg()]) {
      for (const p of s.people.filter((x) => x.active)) {
        const f = moveDefaults(s, P(p.id));
        expect(moveVerdict(s, P(p.id), f), p.id).toEqual({ ok: false, reason: 'noop' });
        if (f.managerId) expect(moveOptions(s, P(p.id), f).managers.some((m) => m.id === f.managerId), p.id).toBe(true);
      }
      for (const u of s.units) expect(moveVerdict(s, U(u.id), moveDefaults(s, U(u.id))), u.id).toEqual({ ok: false, reason: 'noop' });
    }
  });
  it('bugünkü yerde başka bir yönetici seçmek gerçek taşımadır; bugünkü yöneticiyi yeniden seçmek noop', () => {
    const s = smallOrg();
    const f = moveDefaults(s, P('p9'));
    expect(moveVerdict(s, P('p9'), moveFormChange(f, 'managerId', 'p4'))).toMatchObject({ ok: true, body: { kind: 'movePerson', personId: 'p9', toManagerId: 'p4' } });
    expect(moveVerdict(s, P('p9'), moveFormChange(f, 'managerId', 'p7'))).toEqual({ ok: false, reason: 'noop' });
  });
});
