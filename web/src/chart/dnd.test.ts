import { applyOps, wouldCycle, type OrgState } from '@os/domain';
import { describe, expect, it } from 'vitest';
import { chipOffset, clampCopy, createDropJudge, dragChipText, dropToOp, hitTest, keyboardCopySpot, nextTarget, sourceOfNode, targetOfNode, type CopySpot, type DropTarget } from './dnd.ts';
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

describe('dragChipText: kopyanın üstündeki etiket (fix 4, N1)', () => {
  const body = { kind: 'movePerson', personId: 'p3', toDepartmentId: 'd1', toUnitId: 'u2', toManagerId: 'p5' } as const;

  it('geçerli hedefte iniş yeri: "<ad> altına" (değişmedi)', () => {
    expect(dragChipText({ ok: true, body }, 'Mehmet Arslan')).toBe('Mehmet Arslan altına');
  });

  it('geçersiz hedefte reddeden kartın adı ve neden: "<ad>: <neden>"', () => {
    expect(dragChipText({ ok: false, reason: 'cycle' }, 'İbrahim Bulut')).toBe('İbrahim Bulut: Kendi altındakine bağlanamaz');
    expect(dragChipText({ ok: false, reason: 'invalidTarget' }, 'Çağrı Merkezi')).toBe('Çağrı Merkezi: Buraya taşınamaz');
    expect(dragChipText({ ok: false, reason: 'self' }, 'Halil Eren')).toBe('Halil Eren: Kendi üzerine bırakılamaz');
  });

  it('"zaten burada" ret değildir: ad eklenmez', () => {
    expect(dragChipText({ ok: false, reason: 'noop' }, 'Aslı Ünal')).toBe('Zaten burada');
  });

  it('ad bilinmiyorsa yalnız neden (başta ":" kalmaz)', () => {
    expect(dragChipText({ ok: false, reason: 'cycle' }, '')).toBe('Kendi altındakine bağlanamaz');
  });
});

describe('keyboardCopySpot: kopya üzerinde durulan karta ait görünür (fix 4, N1)', () => {
  type B = { x: number; y: number; w: number; h: number };
  const gapOf = (a: B, b: B) => Math.hypot(Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w)), Math.max(0, a.y - (b.y + b.h), b.y - (a.y + a.h)));
  const area = (a: B, b: B) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  // drag-invalid-1366x768 (ölçülen yerleşim, sıra aralığı 108): Halil Eren, altındaki İbrahim Bulut'un üstünde. Sağda
  // Fatma, altta Ali, üstte kaynağın izi; sol yer boş ama tam üstünde Mehmet var: etiket Mehmet'e (12) İbrahim'den (16)
  // yakın, kopya Mehmet'e ait görünüyordu.
  const target = { id: 'ibrahim', x: 411, y: 446, w: 216, h: 64 };
  const mehmet = { id: 'mehmet', x: 163, y: 338, w: 216, h: 64 };
  const ghost = { id: 'halil', x: 403, y: 338, w: 216, h: 64 };
  const fatma = { id: 'fatma', x: 667, y: 446, w: 216, h: 64 };
  const ali = { id: 'ali', x: 411, y: 554, w: 216, h: 64 };
  const copy = { w: 222, h: 66 };
  const bounds = { x: 88, y: 189, w: 862, h: 579 };
  const opts = { gap: 16, chip: 32, chipW: 200, bounds, pad: 8 };
  const LEFT = 411 - 16 - 222;
  /** Kopya ve üstündeki etiket (sol yerde sağ kenarlar hizalı). */
  const parts = (s: CopySpot, chipW: number, chip = 32): B[] => [{ x: s.x + chipOffset(s.side, copy.w, chipW), y: s.y - chip, w: chipW, h: chip }, { x: s.x, y: s.y, ...copy }];
  const nearest = (s: CopySpot, to: B[], chipW: number) => Math.min(...to.flatMap((n) => parts(s, chipW).map((p) => gapOf(p, n))));

  it('komşu kart hedeften yakınsa o yer atlanır: kopya hedefin yanında, etiketi hedefin üst kenarı hizasında', () => {
    const others = [mehmet, ghost, fatma, ali];
    const s = keyboardCopySpot(target, copy, [target, ...others], opts);
    expect(s).toEqual({ x: LEFT, y: 446 + 32, side: 'left' });
    // hedef en yakın kart (eski yerde Mehmet 12 uzaktaydı); hedefle ve başka kartla örtüşme yok
    expect(nearest({ x: LEFT, y: 446, side: 'left' }, others, 200)).toBe(12);
    expect(nearest(s, [target], 200)).toBe(16);
    expect(nearest(s, others, 200)).toBeGreaterThan(16);
    expect(parts(s, 200).reduce((sum, p) => sum + [target, ...others].reduce((a, n) => a + area(p, n), 0), 0)).toBe(0);
  });

  it('komşu hedeften yakın değilse yer aynı kalır (sol, üst kenarla hizalı)', () => {
    const far = { ...mehmet, y: 280 };
    expect(keyboardCopySpot(target, copy, [target, far, fatma, ali], opts)).toEqual({ x: LEFT, y: 446, side: 'left' });
  });

  it('her boş yerde bir komşu daha yakınsa komşusuna en uzak boş yer seçilir (örtüşme yok)', () => {
    // kaydırılmış sol yerin hemen altında da kart var (10); üst hizalı sol yer Mehmet'e 12: o seçilir
    const lowLeft = { id: 'low', x: 163, y: 554, w: 216, h: 64 };
    const s = keyboardCopySpot(target, copy, [target, mehmet, ghost, fatma, ali, lowLeft], opts);
    expect(s).toEqual({ x: LEFT, y: 446, side: 'left' });
  });

  it('klavyede (sınırsız) de aynı tercih', () => {
    const s = keyboardCopySpot(target, copy, [target, mehmet, ghost, fatma, ali], { gap: 16, chip: 32, chipW: 200 });
    expect(s).toEqual({ x: LEFT, y: 446 + 32, side: 'left' });
  });

  it('kopyadan geniş, iki satırlık etiket (ad + neden): etiket de başka karta ve hedefe binmez', () => {
    const wide = { ...opts, chipW: 280, chip: 46 };
    // sağ boşsa sağ: etiket hedefin sağ üst köşesinden başlar
    const r = keyboardCopySpot(target, copy, [target, mehmet, ghost, ali], wide);
    expect(r).toEqual({ x: 411 + 216 + 16, y: 446, side: 'right' });
    // sağ doluysa: üst hizalı sol yerde etiket Mehmet'e binerdi → kaydırılmış sol; etiket sağ kenarı hedefin 16 solunda
    const all = [target, mehmet, ghost, fatma, ali];
    const l = keyboardCopySpot(target, copy, all, wide);
    expect(l).toEqual({ x: LEFT, y: 446 + 46, side: 'left' });
    const [chip, body] = parts(l, 280, 46) as [B, B];
    expect(chip.x + chip.w).toBe(411 - 16);
    for (const n of all) expect(area(chip, n) + area(body, n)).toBe(0);
  });

  it('geniş etiket tuvalden taşıyorsa o yer boş sayılmaz', () => {
    // sağ yer: kopya sığar (643 + 222 ≤ 942) ama 330 genişliğindeki etiket sığmaz (973); solda etiket soldan taşar (65 < 96)
    const s = keyboardCopySpot(target, copy, [target], { ...opts, chipW: 330 });
    expect(s.side).toBe('below');
    expect(s.x + 330).toBeLessThanOrEqual(bounds.x + bounds.w - 8);
  });
});

describe('clampCopy + chipOffset: sol yerde etiket sağa hizalı (fix 4, N1)', () => {
  it('chipOffset: solda sağ kenarlar hizalı, öbür yerlerde sol kenarlar', () => {
    expect(chipOffset('left', 222, 280)).toBe(-58);
    expect(chipOffset('left', 222, 180)).toBe(42);
    expect(chipOffset('right', 222, 280)).toBe(0);
    expect(chipOffset('below', 222, 280)).toBe(0);
    expect(chipOffset(null, 222, 280)).toBe(0);
  });

  it('kopyanın soluna taşan etiket de tuvalin içinde tutulur', () => {
    const bounds = { x: 0, y: 0, w: 400, h: 800 };
    const size = { w: 200, h: 60, chipW: 260, chipH: 30, chipDx: -60 };
    // etiket kopyanın 60 solundan başlar: kopya en az 8 + 60'ta durur
    expect(clampCopy({ x: 20, y: 100 }, size, bounds, 8)).toEqual({ x: 68, y: 100 });
    // sağda sınır kopyanın kendisi (etiket sağ kenarla hizalı)
    expect(clampCopy({ x: 390, y: 100 }, size, bounds, 8).x).toBe(400 - 8 - 200);
  });
});
