import { applyOps, wouldCycle, type OrgState } from '@os/domain';
import { describe, expect, it } from 'vitest';
import { clampCopy, createDropJudge, dropToOp, hitTest, keyboardCopySpot, nextTarget, sourceOfNode, targetOfNode, type DropTarget } from './dnd.ts';
import { nodeIds } from './layout.ts';
import { largeOrg, smallOrg } from './testFixtures.ts';

// smallOrg: d1: p1 (müdür) · u1 (p2 → p3) · u2 (p4 → p5, p9↗p7) | d2: p6 · u3 (p7 → p8) | d3 boş
const P = (id: string) => ({ kind: 'person', id }) as const;
const U = (id: string) => ({ kind: 'unit', id }) as const;
const D = (id: string) => ({ kind: 'department', id }) as const;

describe('dropToOp: kişi', () => {
  const s = smallOrg();
  it('kişi → kişi: o kişiye bağlanır, onun birimi ve departmanı', () => {
    expect(dropToOp(s, P('p3'), P('p5'))).toEqual({
      ok: true,
      body: { kind: 'movePerson', personId: 'p3', toDepartmentId: 'd1', toUnitId: 'u2', toManagerId: 'p5' },
    });
    expect(dropToOp(s, P('p5'), P('p8'))).toEqual({
      ok: true,
      body: { kind: 'movePerson', personId: 'p5', toDepartmentId: 'd2', toUnitId: 'u3', toManagerId: 'p8' },
    });
  });
  it('kişiyi kendi astına bırakmak döngüdür', () => {
    expect(dropToOp(s, P('p2'), P('p3'))).toEqual({ ok: false, reason: 'cycle' });
    // dolaylı ast: p1 → p2 → p3
    expect(dropToOp(s, P('p1'), P('p3'))).toEqual({ ok: false, reason: 'cycle' });
  });
  it('kişiyi kendi üstüne bırakmak: self', () => {
    expect(dropToOp(s, P('p3'), P('p3'))).toEqual({ ok: false, reason: 'self' });
  });
  it('zaten bağlı olduğu yöneticiye bırakmak: noop', () => {
    expect(dropToOp(s, P('p3'), P('p2'))).toEqual({ ok: false, reason: 'noop' });
  });
  it('kişi → birim: birimin kökü olur, yöneticisi birim sorumlusu', () => {
    expect(dropToOp(s, P('p5'), U('u3'))).toEqual({
      ok: true,
      body: { kind: 'movePerson', personId: 'p5', toDepartmentId: 'd2', toUnitId: 'u3', toManagerId: 'p7' },
    });
  });
  it('kişi → birim: sorumlu kişinin kendisiyse yöneticisiz; sorumlu kendi astıysa döngü', () => {
    expect(dropToOp(s, P('p2'), U('u1'))).toEqual({
      ok: true,
      body: { kind: 'movePerson', personId: 'p2', toDepartmentId: 'd1', toUnitId: 'u1', toManagerId: null },
    });
    // p1 → u1: sorumlu p2, p1'in astı
    expect(dropToOp(s, P('p1'), U('u1'))).toEqual({ ok: false, reason: 'cycle' });
  });
  it('kişi → birim: zaten o birimin kökündeyse noop', () => {
    expect(dropToOp(s, P('p4'), U('u2'))).toEqual({ ok: false, reason: 'noop' });
  });
  it('kişi → departman: birimsiz, yöneticisi departman sorumlusu (yoksa yöneticisiz)', () => {
    expect(dropToOp(s, P('p3'), D('d2'))).toEqual({
      ok: true,
      body: { kind: 'movePerson', personId: 'p3', toDepartmentId: 'd2', toUnitId: null, toManagerId: 'p6' },
    });
    expect(dropToOp(s, P('p3'), D('d3'))).toEqual({
      ok: true,
      body: { kind: 'movePerson', personId: 'p3', toDepartmentId: 'd3', toUnitId: null, toManagerId: null },
    });
    // departman sorumlusu kendi departmanına: zaten orada
    expect(dropToOp(s, P('p6'), D('d2'))).toEqual({ ok: false, reason: 'noop' });
  });
  it('bilinmeyen ya da ayrılmış hedef/kaynak geçersiz', () => {
    expect(dropToOp(s, P('p3'), P('p10'))).toEqual({ ok: false, reason: 'invalidTarget' });
    expect(dropToOp(s, P('p10'), P('p5'))).toEqual({ ok: false, reason: 'invalidTarget' });
    expect(dropToOp(s, P('p3'), U('yok'))).toEqual({ ok: false, reason: 'invalidTarget' });
  });
});

describe('dropToOp: birim', () => {
  const s = smallOrg();
  it('birim → departman: moveUnit', () => {
    expect(dropToOp(s, U('u1'), D('d2'))).toEqual({ ok: true, body: { kind: 'moveUnit', unitId: 'u1', toDepartmentId: 'd2' } });
  });
  it('birim → kendi departmanı: noop', () => {
    expect(dropToOp(s, U('u1'), D('d1'))).toEqual({ ok: false, reason: 'noop' });
  });
  it('birim → kişi ya da birim: invalidTarget', () => {
    expect(dropToOp(s, U('u1'), P('p6'))).toEqual({ ok: false, reason: 'invalidTarget' });
    expect(dropToOp(s, U('u1'), U('u3'))).toEqual({ ok: false, reason: 'invalidTarget' });
    expect(dropToOp(s, U('u1'), U('u1'))).toEqual({ ok: false, reason: 'invalidTarget' });
  });
});

describe('dropToOp ile alan modeli tutarlı', () => {
  it('her geçerli bırakma applyOps ile hatasız uygulanır; döngü kararı wouldCycle ile aynı', () => {
    const s = largeOrg();
    const people = s.people.filter((p) => p.active);
    const targets: DropTarget[] = [
      ...people.map((p) => P(p.id)),
      ...s.units.map((u) => U(u.id)),
      ...s.departments.map((d) => D(d.id)),
    ];
    let valid = 0;
    for (const src of people.filter((_, i) => i % 7 === 0)) {
      for (const dst of targets) {
        const r = dropToOp(s, P(src.id), dst);
        if (r.ok) {
          valid++;
          const { results } = applyOps(s, [{ id: 'o', createdAt: '', createdBy: '', body: r.body }]);
          expect(results[0]).toEqual({ opId: 'o', ok: true });
        }
        if (dst.kind === 'person' && dst.id !== src.id) {
          expect(r.ok === false && r.reason === 'cycle').toBe(wouldCycle(s, src.id, dst.id));
        }
      }
    }
    expect(valid).toBeGreaterThan(1000);
  });
});

describe('createDropJudge: sürükleme başına önceden hesap', () => {
  it('her hedef için dropToOp ile aynı kararı verir (büyük örgüt)', () => {
    const s: OrgState = largeOrg();
    const targets: DropTarget[] = [
      ...s.people.map((p) => P(p.id)),
      ...s.units.map((u) => U(u.id)),
      ...s.departments.map((d) => D(d.id)),
    ];
    const sources = [...s.people.filter((p, i) => p.active && i % 11 === 0).map((p) => P(p.id)), ...s.units.slice(0, 5).map((u) => U(u.id))];
    for (const src of sources) {
      const judge = createDropJudge(s, src);
      for (const dst of targets) expect(judge(dst)).toEqual(dropToOp(s, src, dst));
    }
  });
});

describe('düğüm kimliği ↔ sürükleme kaynağı / bırakma hedefi', () => {
  it('kişi ve birim sürüklenir; departman ve kök sürüklenmez', () => {
    expect(sourceOfNode(nodeIds.person('p3'))).toEqual(P('p3'));
    expect(sourceOfNode(nodeIds.unit('u1'))).toEqual(U('u1'));
    expect(sourceOfNode(nodeIds.department('d1'))).toBeNull();
    expect(sourceOfNode(nodeIds.root)).toBeNull();
  });
  it('kişi, birim ve departman hedeftir; kök ve hayalet (eski yer) değildir', () => {
    expect(targetOfNode(nodeIds.person('p3'))).toEqual(P('p3'));
    expect(targetOfNode(nodeIds.unit('u1'))).toEqual(U('u1'));
    expect(targetOfNode(nodeIds.department('d1'))).toEqual(D('d1'));
    expect(targetOfNode(nodeIds.root)).toBeNull();
    expect(targetOfNode(`${nodeIds.person('p3')}~was`)).toBeNull();
    expect(sourceOfNode(`${nodeIds.unit('u1')}~was`)).toBeNull();
  });
});

describe('klavye: oklarla geçerli hedefler arasında', () => {
  const pts = [
    { id: 'a', cx: 100, cy: 100 },
    { id: 'b', cx: 300, cy: 110 },
    { id: 'c', cx: 220, cy: 400 },
    { id: 'd', cx: -200, cy: 90 },
    { id: 'e', cx: 120, cy: -150 },
  ];
  it('yönde en yakın (dik sapma iki kat cezalı)', () => {
    expect(nextTarget(pts, { cx: 100, cy: 100 }, 'ArrowRight', 'a')).toBe('b');
    expect(nextTarget(pts, { cx: 100, cy: 100 }, 'ArrowLeft', 'a')).toBe('d');
    expect(nextTarget(pts, { cx: 100, cy: 100 }, 'ArrowDown', 'a')).toBe('c');
    expect(nextTarget(pts, { cx: 100, cy: 100 }, 'ArrowUp', 'a')).toBe('e');
  });
  it('o yönde hedef yoksa null; geçerli olan hariç tutulur', () => {
    expect(nextTarget(pts, { cx: 300, cy: 110 }, 'ArrowRight', 'b')).toBeNull();
    expect(nextTarget([pts[0]!], { cx: 100, cy: 100 }, 'ArrowRight', 'a')).toBeNull();
  });
  it('başlangıç (kaynak) noktasından ilk hedef', () => {
    expect(nextTarget(pts, { cx: 0, cy: 100 }, 'ArrowRight', null)).toBe('a');
  });
});

describe('işaretçi altındaki düğüm', () => {
  const nodes = [
    { id: 'x', x: 0, y: 0, w: 100, h: 50 },
    { id: 'y', x: 200, y: 0, w: 100, h: 50 },
  ];
  it('dikdörtgen içindeki düğüm; boşlukta null; yoksayılan atlanır', () => {
    expect(hitTest(nodes, { x: 10, y: 10 })).toBe('x');
    expect(hitTest(nodes, { x: 299, y: 49 })).toBe('y');
    expect(hitTest(nodes, { x: 150, y: 10 })).toBeNull();
    expect(hitTest(nodes, { x: 10, y: 10 }, (id) => id !== 'x')).toBeNull();
  });
});

describe('keyboardCopySpot: klavye sürüklemesinde kopya hedefin yanında (fix 2, R3)', () => {
  const target = { id: 't', x: 100, y: 100, w: 200, h: 60 };
  const copy = { w: 180, h: 60 };
  const opts = { gap: 16, chip: 30 };
  const overlaps = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  it('yer varsa sağda, üst kenarla hizalı; hedefi örtmez', () => {
    const s = keyboardCopySpot(target, copy, [target], opts);
    expect(s).toEqual({ x: 316, y: 100, side: 'right' });
    expect(overlaps({ ...s, ...copy }, target)).toBe(false);
  });

  it('sağda başka kart varsa solda', () => {
    const right = { id: 'r', x: 330, y: 90, w: 200, h: 60 };
    const s = keyboardCopySpot(target, copy, [target, right], opts);
    expect(s.side).toBe('left');
    expect(s).toMatchObject({ x: 100 - 16 - 180, y: 100 });
  });

  it('iki yan da doluysa altta; etiket payı kadar aşağıda (etiket hedefin adına binmez)', () => {
    const right = { id: 'r', x: 330, y: 90, w: 200, h: 60 };
    const left = { id: 'l', x: -120, y: 90, w: 200, h: 60 };
    const s = keyboardCopySpot(target, copy, [target, right, left], opts);
    expect(s).toEqual({ x: 100, y: 100 + 60 + 16 + 30, side: 'below' });
  });

  it('telefonda önce altta', () => {
    const s = keyboardCopySpot(target, copy, [target], { ...opts, phone: true });
    expect(s.side).toBe('below');
  });

  it('kaynak kart (yalnız iz) ve hedefin kendisi engel sayılmaz', () => {
    const ghost = { id: 'src', x: 330, y: 100, w: 200, h: 60 };
    const s = keyboardCopySpot(target, copy, [target, ghost], { ...opts, ignore: 'src' });
    expect(s.side).toBe('right');
  });

  it('her yer doluysa ilk tercih (masaüstünde sağ)', () => {
    const all = [target, { id: 'r', x: 330, y: 90, w: 200, h: 60 }, { id: 'l', x: -120, y: 90, w: 200, h: 60 }, { id: 'b', x: 100, y: 200, w: 200, h: 60 }];
    expect(keyboardCopySpot(target, copy, all, opts).side).toBe('right');
  });
});

describe('clampCopy: kopya + etiket görünür tuvalin içinde (fix 3, S3)', () => {
  // görünür tuval (dünya birimi) 0..400 × 0..800; kopya 200×60; etiket kopyanın üstünde, 240 geniş, 30 yüksek
  const bounds = { x: 0, y: 0, w: 400, h: 800 };
  const size = { w: 200, h: 60, chipW: 240, chipH: 30 };
  const pad = 8;

  it('içerideyse dokunmaz', () => {
    expect(clampCopy({ x: 50, y: 100 }, size, bounds, pad)).toEqual({ x: 50, y: 100 });
  });

  it('sağdan taşan etiket içeri çekilir (etiket kesilmez)', () => {
    const p = clampCopy({ x: 300, y: 100 }, size, bounds, pad);
    expect(p.x + size.chipW).toBeLessThanOrEqual(400 - pad);
    expect(p.y).toBe(100);
  });

  it('üstten taşan etiket ve alttan taşan kopya içeri çekilir', () => {
    expect(clampCopy({ x: 50, y: 10 }, size, bounds, pad).y).toBe(pad + size.chipH);
    expect(clampCopy({ x: 50, y: 790 }, size, bounds, pad).y).toBe(800 - pad - size.h);
  });

  it('soldan taşan kopya içeri çekilir', () => {
    expect(clampCopy({ x: -40, y: 100 }, size, bounds, pad).x).toBe(pad);
  });

  it('tuval daha darsa sol/üst kenara yaslanır', () => {
    const p = clampCopy({ x: 100, y: 100 }, size, { x: 0, y: 0, w: 150, h: 50 }, pad);
    expect(p).toEqual({ x: pad, y: pad + size.chipH });
  });
});

describe('keyboardCopySpot + bounds: dar tuvalde kopya hedefi örtmez (fix 3, S3)', () => {
  // telefon: tuval 0..375; hedef ortada 75..300; altında başka kart (Ali), üstünde kaynağın izi
  const target = { id: 't', x: 75, y: 400, w: 225, h: 64 };
  const copy = { w: 216, h: 64 };
  const below = { id: 'ali', x: 75, y: 508, w: 225, h: 64 };
  const ghost = { id: 'src', x: 75, y: 292, w: 225, h: 64 };
  const bounds = { x: 0, y: 260, w: 375, h: 550 };
  const opts = { gap: 16, chip: 30, phone: true, bounds, pad: 8 };
  const overlap = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
    Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

  it('yanlar tuvalden taşıyorsa ve alt/üst doluysa bile hedefi örtmeyen yer seçilir', () => {
    const s = keyboardCopySpot(target, copy, [target, below, ghost], opts);
    expect(overlap({ ...s, ...copy }, target)).toBe(0);
    expect(s.x).toBeGreaterThanOrEqual(bounds.x);
    expect(s.x + copy.w).toBeLessThanOrEqual(bounds.x + bounds.w);
  });

  it('tuval içinde boş yer varsa onu seçer (üst)', () => {
    const s = keyboardCopySpot(target, copy, [target, below], opts);
    expect(s.side).toBe('above');
    expect(s.y + copy.h).toBeLessThanOrEqual(target.y);
  });

  it('tuval sınırı verilmezse davranış aynı (ilk tercih)', () => {
    // sınırsız: alt dolu → sağ (tuvalden taşsa da); üst seçeneği yalnız sınır verilince denenir
    expect(keyboardCopySpot(target, copy, [target, below, ghost], { gap: 16, chip: 30, phone: true }).side).toBe('right');
  });
});

describe('keyboardCopySpot + bounds: sığdırma boşluğu yok ederse başka yer (fix 3, S3)', () => {
  it('sağ yer kenara sığdırılınca hedefe yapışacaksa, boş alt yer seçilir', () => {
    const target = { id: 't', x: 316, y: 630, w: 220, h: 64 };
    const copy = { w: 222, h: 66 };
    const nodes = [target, { id: 'fd', x: 576, y: 630, w: 216, h: 64 }, { id: 'ali', x: 316, y: 740, w: 216, h: 64 }];
    const s = keyboardCopySpot(target, copy, nodes, { gap: 16, chip: 30, bounds: { x: 88, y: 300, w: 680, h: 600 }, pad: 8 });
    expect(s.x + copy.w <= target.x - 16 || s.x >= target.x + target.w + 16 || s.y - 30 >= target.y + target.h + 16 || s.y + copy.h <= target.y - 16).toBe(true);
  });
});
