import { describe, expect, it } from 'vitest';
import { DETAIL_K, type Detail } from './layout.ts';
import {
  cardFocusView, centerOn, chartPad, chooseFit, chooseFocus, contentFits, DETAIL_ENTER, ensureVisible, OVERLAY, revealView, fitView, rebasePoint, rebaseView, resolveDetail, screenRect, visibleWorld, zoomAt,
  type View,
} from './viewport.ts';

const size = { w: 1000, h: 600 };
const pad = { top: 40, right: 40, bottom: 40, left: 40 };

describe('zoomAt', () => {
  it('imleç altındaki dünya noktası yerinde kalır', () => {
    const v: View = { x: 100, y: 50, s: 0.5 };
    const p = { x: 420, y: 310 };
    const world = { x: (p.x - v.x) / v.s, y: (p.y - v.y) / v.s };
    const z = zoomAt(v, 1.6, p, { min: 0.1, max: 2 });
    expect(z.s).toBeCloseTo(0.8);
    expect(z.x + z.s * world.x).toBeCloseTo(p.x);
    expect(z.y + z.s * world.y).toBeCloseTo(p.y);
  });
  it('ölçek sınırlarda kesilir', () => {
    expect(zoomAt({ x: 0, y: 0, s: 1.9 }, 3, { x: 0, y: 0 }, { min: 0.1, max: 2 }).s).toBe(2);
    expect(zoomAt({ x: 0, y: 0, s: 0.12 }, 0.1, { x: 0, y: 0 }, { min: 0.1, max: 2 }).s).toBe(0.1);
  });
});

describe('fitView', () => {
  it('sınırlar dolgu içinde ortalanır', () => {
    const v = fitView({ w: 1840, h: 260 }, size, pad, 1);
    expect(v.s).toBeCloseTo(0.5);
    expect(v.x).toBeCloseTo(40);
    expect(v.y).toBeCloseTo(40 + (520 - 130) / 2);
  });
  it('küçük şema büyütülmez (en çok maxScale)', () => {
    expect(fitView({ w: 100, h: 100 }, size, pad, 1).s).toBe(1);
  });
});

describe('chooseFit (anlamsal sığdırma)', () => {
  it('kişi ayrıntısı rahat sığıyorsa kişilere kilitlenir', () => {
    const f = chooseFit({ people: { w: 1400, h: 600 }, units: { w: 1600, h: 650 }, departments: { w: 1800, h: 600 } }, { w: 1200, h: 800 }, pad);
    expect(f.locked).toBe(true);
    expect(f.detail).toBe('people');
    expect(f.view.s).toBeCloseTo(1120 / 1400);
  });
  it('büyük şemada departman görünümüne, eşiğin altında bir ölçekle sığar', () => {
    const f = chooseFit({ people: { w: 17000, h: 1000 }, units: { w: 9000, h: 650 }, departments: { w: 4800, h: 600 } }, { w: 1200, h: 800 }, pad);
    expect(f.locked).toBe(false);
    expect(f.detail).toBe('departments');
    expect(f.view.s).toBeCloseTo(1120 / 4800);
    expect(f.view.s).toBeLessThan(0.35);
  });
  it('birimler sığıyorsa birim görünümü; ölçek kişi eşiğinin altında kalır', () => {
    const f = chooseFit({ people: { w: 5000, h: 900 }, units: { w: 1500, h: 400 }, departments: { w: 1200, h: 300 } }, { w: 1200, h: 800 }, pad);
    expect(f.detail).toBe('units');
    expect(f.view.s).toBeLessThan(0.7);
    expect(f.view.s).toBeGreaterThanOrEqual(0.35);
  });
});

describe('resolveDetail (eşik geçişi)', () => {
  it('aynı bantta ölçek değişmez', () => {
    expect(resolveDetail('units', 0.5, false)).toEqual({ detail: 'units', scale: 0.5 });
  });
  it('departmandan birime geçerken kamera ölçeği kart boyunu korur', () => {
    const r = resolveDetail('departments', 0.36, false);
    expect(r.detail).toBe('units');
    expect(r.scale * DETAIL_K.units).toBeCloseTo(0.36 * DETAIL_K.departments);
  });
  it('kişiden geriye büyük adımda iki düzey birden geçer', () => {
    const r = resolveDetail('people', 0.5, false);
    expect(r.detail).toBe('departments');
    expect(r.scale * DETAIL_K.departments).toBeCloseTo(0.5 * DETAIL_K.people);
  });
  it('geçişten sonra yeni ölçek yeni bandın içindedir (titreme yok)', () => {
    for (const s of [0.35, 0.4, 0.69, 0.7, 1.2]) {
      for (const d of ['departments', 'units', 'people'] as const) {
        const r = resolveDetail(d, s, false);
        expect(resolveDetail(r.detail, r.scale, false)).toEqual(r);
      }
    }
  });
  it('kilitliyken her ölçekte kişiler', () => {
    expect(resolveDetail('people', 0.2, true)).toEqual({ detail: 'people', scale: 0.2 });
  });
});

describe('resolveDetail yönlü (uzaklaşma düzeyi inceltmez, yakınlaşma kabalaştırmaz; histerezis)', () => {
  const RANK: Record<Detail, number> = { departments: 0, units: 1, people: 2 };
  const floor = 1 / DETAIL_K.departments; // telefon genel bakış tabanı (PHONE_DEPT_FLOOR = 1), eşiğin (0,35) üstünde
  it('taban ölçekte departman görünümü + uzaklaşma adımı departmanda kalır', () => {
    for (const f of [0.98, 0.9, 0.8]) {
      expect(resolveDetail('departments', floor * f, false, 'out')).toEqual({ detail: 'departments', scale: floor * f });
    }
  });
  it('tabandan yakınlaşma histerezis bandını geçmeden birime geçmez', () => {
    expect(floor).toBeLessThan(DETAIL_ENTER.units);
    expect(resolveDetail('departments', floor * 1.02, false, 'in').detail).toBe('departments');
    expect(resolveDetail('departments', DETAIL_ENTER.units - 1e-6, false, 'in').detail).toBe('departments');
    const r = resolveDetail('departments', DETAIL_ENTER.units + 0.01, false, 'in');
    expect(r.detail).toBe('units');
    expect(r.scale * DETAIL_K.units).toBeCloseTo((DETAIL_ENTER.units + 0.01) * DETAIL_K.departments);
  });
  it('birimden kişiye yakınlaşma da bant üstünde; geri uzaklaşma eski eşikte', () => {
    expect(resolveDetail('units', DETAIL_ENTER.people - 1e-6, false, 'in').detail).toBe('units');
    expect(resolveDetail('units', DETAIL_ENTER.people + 0.01, false, 'in').detail).toBe('people');
    expect(resolveDetail('people', 0.69, false, 'out').detail).toBe('units');
    expect(resolveDetail('units', 0.34, false, 'out').detail).toBe('departments');
  });
  it('uzaklaşma hiçbir ölçekte düzeyi inceltmez, yakınlaşma kabalaştırmaz; geçişte kart boyu korunur', () => {
    for (let s = 0.05; s <= 2; s += 0.01) {
      for (const d of ['departments', 'units', 'people'] as const) {
        const o = resolveDetail(d, s, false, 'out');
        const i = resolveDetail(d, s, false, 'in');
        expect(RANK[o.detail]).toBeLessThanOrEqual(RANK[d]);
        expect(RANK[i.detail]).toBeGreaterThanOrEqual(RANK[d]);
        expect(o.scale * DETAIL_K[o.detail]).toBeCloseTo(s * DETAIL_K[d]);
        expect(i.scale * DETAIL_K[i.detail]).toBeCloseTo(s * DETAIL_K[d]);
        // geçişten sonra aynı yönde aynı ölçek yeni geçiş üretmez (titreme yok)
        expect(resolveDetail(o.detail, o.scale, false, 'out')).toEqual(o);
        expect(resolveDetail(i.detail, i.scale, false, 'in')).toEqual(i);
      }
    }
  });
  it('kilitliyken yön ne olursa olsun kişiler', () => {
    expect(resolveDetail('people', 0.2, true, 'out')).toEqual({ detail: 'people', scale: 0.2 });
  });
});

describe('rebase', () => {
  it('çapa düğümü ekranda yerinde kalır; diğer noktalar ekranda aynı yerde başlar', () => {
    const v: View = { x: 30, y: 20, s: 0.3 };
    const aOld = { x: 1000, y: 200 };
    const aNew = { x: 700, y: 150 };
    const v2 = rebaseView(v, aOld, aNew, 0.45);
    expect(v2.s).toBe(0.45);
    expect(v2.x + v2.s * aNew.x).toBeCloseTo(v.x + v.s * aOld.x);
    expect(v2.y + v2.s * aNew.y).toBeCloseTo(v.y + v.s * aOld.y);
    const p = { x: 123, y: 456 };
    const p2 = rebasePoint(p, v, v2);
    expect(v2.x + v2.s * p2.x).toBeCloseTo(v.x + v.s * p.x);
    expect(v2.y + v2.s * p2.y).toBeCloseTo(v.y + v.s * p.y);
  });
});

describe('ensureVisible', () => {
  it('görünürse kamera değişmez', () => {
    const v: View = { x: 0, y: 0, s: 1 };
    expect(ensureVisible(v, { x: 100, y: 100, w: 200, h: 60 }, size, 24)).toBe(v);
  });
  it('sağda taşan düğüm için en az kaydırma', () => {
    const v: View = { x: 0, y: 0, s: 1 };
    const r = ensureVisible(v, { x: 900, y: 100, w: 200, h: 60 }, size, 24);
    expect(r.s).toBe(1);
    expect(screenRect(r, { x: 900, y: 100, w: 200, h: 60 }).x + 200).toBeCloseTo(1000 - 24);
    expect(r.y).toBe(0);
  });
  it('solda ve yukarıda taşan düğüm', () => {
    const v: View = { x: 0, y: 0, s: 0.5 };
    const r = ensureVisible(v, { x: -400, y: -300, w: 200, h: 60 }, size, 24);
    const sr = screenRect(r, { x: -400, y: -300, w: 200, h: 60 });
    expect(sr.x).toBeCloseTo(24);
    expect(sr.y).toBeCloseTo(24);
  });
});

describe('visibleWorld', () => {
  it('ekranın dünya dikdörtgeni, pay ile', () => {
    const w = visibleWorld({ x: 100, y: 50, s: 0.5 }, size, 10);
    expect(w).toEqual({ x0: -220, y0: -120, x1: 1820, y1: 1120 });
  });
});

describe('revealView (alt düzeye inince ya da dal açılınca açılan dal görünür olur)', () => {
  it('alt ağaç ekranın altından taşarsa düğüm üst paya çıkar (üst yarı boş kalmaz)', () => {
    const v: View = { x: 0, y: 0, s: 1 };
    const node = { x: 400, y: 500, w: 200, h: 100 };
    const sub = { x: 200, y: 500, w: 600, h: 900 };
    const r = revealView(v, node, sub, size, pad);
    expect(r.s).toBe(1);
    expect(r.y + r.s * node.y).toBeCloseTo(pad.top);
  });
  it('sığan alt ağaç en az kaydırmayla pay içine alınır', () => {
    const v: View = { x: 0, y: 0, s: 1 };
    const node = { x: 400, y: 300, w: 200, h: 100 };
    const sub = { x: 300, y: 300, w: 400, h: 400 };
    const r = revealView(v, node, sub, size, pad);
    expect(r.y + sub.y + sub.h).toBeCloseTo(size.h - pad.bottom);
    expect(r.x).toBe(0);
  });
  it('zaten görünürse aynı görünüm döner', () => {
    const v: View = { x: 0, y: 0, s: 1 };
    const node = { x: 400, y: 100, w: 200, h: 100 };
    expect(revealView(v, node, { x: 300, y: 100, w: 400, h: 300 }, size, pad)).toBe(v);
  });
  it('alt ağaç yatayda sığmazsa düğüm yatayda ortalanır', () => {
    const v: View = { x: 0, y: 0, s: 1 };
    const node = { x: 1400, y: 100, w: 200, h: 100 };
    const r = revealView(v, node, { x: 0, y: 100, w: 3000, h: 300 }, size, pad);
    expect(r.x + r.s * (node.x + node.w / 2)).toBeCloseTo(size.w / 2);
  });
});

describe('chartPad (gösterge, mini harita ve tuval düğmelerinin alanı sığdırma/odakta ayrılır)', () => {
  it('mini harita varken alt pay onun yüksekliğini de kapsar', () => {
    const plain = chartPad({ w: 1280, h: 800 }, { minimapH: 0, controlsH: 0 });
    const withMap = chartPad({ w: 1280, h: 800 }, { minimapH: 120, controlsH: 0 });
    expect(withMap.bottom).toBeGreaterThanOrEqual(120 + 2 * 16);
    expect(withMap.bottom).toBeGreaterThan(plain.bottom);
    expect(plain.bottom).toBeGreaterThanOrEqual(16 + 28 + 8);
  });
  it('tuval düğmeleri ve mini harita üst üste: ikisinin toplamı', () => {
    const p = chartPad({ w: 768, h: 900 }, { minimapH: 100, controlsH: 44 });
    expect(p.bottom).toBeGreaterThanOrEqual(16 + 44 + 8 + 100 + 8);
  });
  it('telefonda yan paylar dar', () => {
    expect(chartPad({ w: 375, h: 700 }, { minimapH: 0, controlsH: 44 }).left).toBeLessThan(chartPad({ w: 1280, h: 800 }, { minimapH: 0, controlsH: 0 }).left);
  });
});

describe('chooseFit: telefonda departman görünümü tam boyda (alt sınır)', () => {
  it('departmentsFloor verilince departman kartı ekranda en az o ölçekte; üste yaslanır, dikeyde kaydırılır', () => {
    const phone = { w: 375, h: 640 };
    const pp = chartPad(phone, { minimapH: 0, controlsH: 44 });
    const bounds = { people: { w: 30000, h: 2000 }, units: { w: 9000, h: 700 }, departments: { w: 600, h: 2900 } };
    const plain = chooseFit(bounds, phone, pp);
    expect(plain.detail).toBe('departments');
    expect(plain.view.s * DETAIL_K.departments).toBeLessThan(0.5);
    const f = chooseFit(bounds, phone, pp, bounds.people, { departmentsFloor: 1 });
    expect(f.detail).toBe('departments');
    expect(f.view.s * DETAIL_K.departments).toBeCloseTo(1);
    expect(f.view.y).toBeCloseTo(pp.top);
    // yatayda ortalı
    expect(f.view.x + (f.view.s * bounds.departments.w) / 2).toBeCloseTo(pp.left + (phone.w - pp.left - pp.right) / 2);
  });
  it('sığarsa alt sınır etkisiz (zaten büyük)', () => {
    const bounds = { people: { w: 30000, h: 2000 }, units: { w: 9000, h: 700 }, departments: { w: 1200, h: 300 } };
    const a = chooseFit(bounds, { w: 1200, h: 800 }, pad);
    const b = chooseFit(bounds, { w: 1200, h: 800 }, pad, bounds.people, { departmentsFloor: 0.5 });
    expect(b).toEqual(a);
  });
});

describe('revealView: hedefin üst kartı ve gelen çizgisi pay içinde', () => {
  it('alt ağaç dikeyde sığmazsa üst kart (ebeveyn) üst paya yaslanır, düğüm onun altında', () => {
    const v: View = { x: 0, y: 0, s: 1 };
    const parent = { x: 400, y: 356, w: 200, h: 100 };
    const node = { x: 400, y: 500, w: 200, h: 100 };
    const sub = { x: 200, y: 500, w: 600, h: 900 };
    const r = revealView(v, node, sub, size, pad, parent);
    expect(r.y + r.s * parent.y).toBeCloseTo(pad.top);
    expect(r.y + r.s * node.y).toBeGreaterThan(pad.top);
  });
  it('ebeveyn yatayda çok uzaksa (ör. geniş kökün ortası) yalnız gelen çizgi: düğümün üstündeki boşluk pay içinde', () => {
    const v: View = { x: 0, y: 0, s: 1 };
    const parent = { x: 4000, y: 356, w: 200, h: 100 };
    const node = { x: 400, y: 500, w: 200, h: 100 };
    const sub = { x: 200, y: 500, w: 600, h: 900 };
    const r = revealView(v, node, sub, size, pad, parent);
    expect(r.y + r.s * (parent.y + parent.h)).toBeCloseTo(pad.top);
  });
  it('sığan alt ağaçta ebeveyn de pay içine alınır', () => {
    const v: View = { x: 0, y: -250, s: 1 };
    const parent = { x: 400, y: 200, w: 200, h: 100 };
    const node = { x: 400, y: 344, w: 200, h: 100 };
    const sub = { x: 300, y: 344, w: 400, h: 200 };
    const r = revealView(v, node, sub, size, pad, parent);
    expect(r.y + parent.y).toBeGreaterThanOrEqual(pad.top - 0.5);
    expect(r.y + sub.y + sub.h).toBeLessThanOrEqual(size.h - pad.bottom + 0.5);
  });
});

describe('cardFocusView (telefonda kart açılırken düğüm, üst kartı ve gelen çizgisiyle üst payda)', () => {
  const phone = { w: 375, h: 640 };
  const pp = { top: 16, right: 16, bottom: 76, left: 16 };
  it('üst kart yakınsa üst kart üst paya, düğüm altında', () => {
    const v: View = { x: 0, y: -400, s: 1 };
    const parent = { x: 40, y: 600, w: 216, h: 64 };
    const node = { x: 40, y: 708, w: 216, h: 64 };
    const r = cardFocusView(v, node, parent, phone, pp, 44);
    expect(r.y + parent.y).toBeCloseTo(pp.top);
    expect(r.s).toBe(1);
  });
  it('üst kart uzaktaysa (ör. uzun sütunun dibi) yalnız gelen çizginin ucu: düğüm üst pay + çizgi payı', () => {
    const v: View = { x: 0, y: 0, s: 1 };
    const parent = { x: 40, y: 100, w: 216, h: 64 };
    const node = { x: 56, y: 900, w: 216, h: 64 };
    const r = cardFocusView(v, node, parent, phone, pp, 44);
    expect(r.y + node.y).toBeCloseTo(pp.top + 44);
  });
  it('ebeveyn yoksa (kök) düğüm üst paya', () => {
    const r = cardFocusView({ x: 0, y: 300, s: 1 }, { x: 40, y: 10, w: 248, h: 92 }, null, phone, pp, 44);
    expect(r.y + 10).toBeCloseTo(pp.top);
  });
});

describe('contentFits (mini harita yalnız şema görünüme sığmıyorken)', () => {
  it('tüm sınırlar tuval içindeyse true, taşıyorsa false', () => {
    expect(contentFits({ x: 40, y: 40, s: 0.5 }, { w: 1000, h: 800 }, size)).toBe(true);
    expect(contentFits({ x: 40, y: 40, s: 1 }, { w: 1000, h: 800 }, size)).toBe(false);
    expect(contentFits({ x: -10, y: 40, s: 0.5 }, { w: 1000, h: 800 }, size)).toBe(false);
  });
});

describe('chooseFocus (filtre eşleşmelerine kamera)', () => {
  const r = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
  it('eşleşme yoksa null', () => {
    expect(chooseFocus({ people: null, units: null, departments: null }, size, pad, false)).toBeNull();
  });
  it('kişi düzeyinde okunur ölçekte sığıyorsa kişi; tek kart büyütülmez (ölçek ≤ 1) ve ortalanır', () => {
    const one = chooseFocus({ people: r(500, 300, 180, 60), units: r(100, 100, 200, 60), departments: r(0, 0, 200, 60) }, size, pad, false)!;
    expect(one.detail).toBe('people');
    expect(one.view.s).toBe(1);
    // yatayda dolgu içinin ortasında; dikeyde görünür tuvalin (tuval üstü → alt katman bandı) ortasında (tur 2, E1)
    expect(one.view.x + one.view.s * (500 + 90)).toBeCloseTo(40 + (1000 - 80) / 2);
    expect(one.view.y + one.view.s * (300 + 30)).toBeCloseTo((600 - 40 + 16) / 2); // bant üstü = alt pay − 16
  });
  it('kişi düzeyinde çok küçük kalırsa birim, o da sığmazsa departman (bant içinde)', () => {
    const wide = chooseFocus({ people: r(0, 0, 4000, 900), units: r(0, 0, 1800, 300), departments: r(0, 0, 900, 120) }, size, pad, false)!;
    expect(wide.detail).toBe('units');
    expect(wide.view.s).toBeGreaterThanOrEqual(0.35);
    expect(wide.view.s).toBeLessThan(0.7);
    const huge = chooseFocus({ people: r(0, 0, 9000, 900), units: r(0, 0, 6000, 300), departments: r(0, 0, 2000, 120) }, size, pad, false)!;
    expect(huge.detail).toBe('departments');
    expect(huge.view.s).toBeLessThan(0.35);
  });
  it('küçük eşleşme kümesi (kişi bandında alanı en çok iki ekran) kişi düzeyinde açılır: ilk eşleşme yatayda ortada', () => {
    // telefon: 375×600, dolgu 16; 9 kişilik birim ağacı 950×400 → 0,7'de 665×280 (ekrandan geniş, alanı iki ekrandan az)
    const phone = { w: 375, h: 600 };
    const p16 = { top: 16, right: 16, bottom: 16, left: 16 };
    const first = r(365, 0, 220, 64);
    const c = chooseFocus({ people: r(0, 0, 950, 400), units: r(380, -120, 240, 90), departments: r(300, -300, 300, 90), first }, phone, p16, false, { compact: true })!;
    expect(c.detail).toBe('people');
    expect(c.view.s).toBeCloseTo(0.7);
    // ilk eşleşmenin ortası yatayda dolgu içinin ortasında; küme dikeyde sığdığı için dikeyde ortalı
    expect(c.view.x + c.view.s * (365 + 110)).toBeCloseTo(16 + (375 - 32) / 2);
    expect(c.view.y).toBeCloseTo(16 + (568 - 280) / 2);
    // dikeyde sığmayan küme üstten başlar, üst kenarda en az 24 px boşluk (tur 2, E1)
    const tall = chooseFocus({ people: r(0, 0, 300, 1200), units: null, departments: null, first: r(40, 0, 220, 64) }, phone, p16, false, { compact: true })!;
    expect(tall.detail).toBe('people');
    expect(tall.view.y).toBeCloseTo(24);
  });
  it('ilk eşleşmeye ortalamak kümenin dışında boşluk bırakacaksa küme kenarı ekran kenarına yaslanır', () => {
    const phone = { w: 375, h: 600 };
    const p16 = { top: 16, right: 16, bottom: 16, left: 16 };
    const c = chooseFocus({ people: r(0, 0, 900, 300), units: null, departments: null, first: r(0, 0, 220, 64) }, phone, p16, false, { compact: true })!;
    expect(c.detail).toBe('people');
    expect(c.view.x).toBeCloseTo(16); // küme solu dolgu kenarında (solunda boş tuval yok)
  });
  it('büyük eşleşme kümesi (alanı iki ekrandan büyük) yine birim ya da departman düzeyine iner', () => {
    const phone = { w: 375, h: 600 };
    const p16 = { top: 16, right: 16, bottom: 16, left: 16 };
    const c = chooseFocus({ people: r(0, 0, 3000, 900), units: r(0, 0, 900, 300), departments: r(0, 0, 400, 100), first: r(0, 0, 220, 64) }, phone, p16, false, { compact: true })!;
    expect(c.detail).not.toBe('people');
    // masaüstünde (geniş ekran) kural uygulanmaz: departman filtresi birim düzeyinde kalır
    const desk = chooseFocus({ people: r(0, 0, 950, 400), units: r(380, -120, 240, 90), departments: null, first: r(365, 0, 220, 64) }, { w: 375, h: 600 }, p16, false)!;
    expect(desk.detail).toBe('units');
    // ince uzun şerit (üç ekran genişliğinden uzun) da kişi düzeyinde açılmaz
    const strip = chooseFocus({ people: r(0, 0, 1600, 90), units: r(0, 0, 900, 120), departments: null, first: r(0, 0, 220, 64) }, phone, p16, false, { compact: true })!;
    expect(strip.detail).not.toBe('people');
  });
  it('kişi düzeyi odağı görünür tuvalde dikeyde ortalanır: alt katman bandı (Görünüm/mini harita) payı dışarıda, üstte ≥24 px (tur 2, E1)', () => {
    // 1366×768: tuval 1278×607, alt bant payı 86 (mini harita); kutu = eşleşen kişiler + üst birim kartı
    const canvas = { w: 1278, h: 607 };
    const p = { top: 24, right: 40, bottom: 86, left: 40 };
    const c = chooseFocus({ people: r(100, -150, 984, 410), units: null, departments: null }, canvas, p, false)!;
    expect(c.detail).toBe('people');
    expect(c.view.s).toBe(1);
    const top = c.view.y + c.view.s * -150;
    const bottom = top + 410 * c.view.s;
    expect(top - 0).toBeCloseTo(607 - 86 + 16 - bottom); // üst boşluk = bandın üstüne kalan boşluk (bant üstü = alt pay − 16)
    expect(top).toBeGreaterThanOrEqual(24);
    // banda ancak sığan kutu: üstte 24 px, alt bant üstünü geçmez (ölçek gerekirse biraz küçülür)
    const tight = chooseFocus({ people: r(0, 0, 900, 505), units: null, departments: null }, canvas, p, false)!;
    expect(tight.detail).toBe('people');
    expect(tight.view.y).toBeCloseTo(24);
    expect(tight.view.y + 505 * tight.view.s).toBeLessThanOrEqual(607 - 86 + 1e-6);
    // küçük küme (küçük tohum, 1280): üste yapışmaz, görünür tuvalin ortasında
    const small = chooseFocus({ people: r(0, 0, 400, 250), units: null, departments: null }, { w: 1192, h: 639 }, p, false)!;
    expect(small.view.y + 125 * small.view.s).toBeCloseTo((639 - 86 + 16) / 2);
  });
  it('küme görünür tuvali en çok %5 aşıyorsa kişi düzeyinde kalarak sığdırılır; daha çoksa kaydırılır, ilk eşleşme bütün (tur 2, E3)', () => {
    // 768 tablet: tuval 680×795, dolgu 16/16/230/16; 0,7'de 960 → 672 (tuvale sığar ama dolguyu aşar) ve 984 → 689
    // (tuvali %1,3 aşar): ikisi de dolgu içine sığdırılır
    const tab = { w: 680, h: 795 };
    const p = { top: 16, right: 16, bottom: 230, left: 16 };
    const fit = chooseFocus({ people: r(0, 0, 960, 400), units: r(0, 0, 400, 90), departments: null, first: r(370, 0, 220, 64) }, tab, p, false, { compact: true })!;
    expect(fit.detail).toBe('people');
    expect(fit.view.s).toBeCloseTo(648 / 960);
    expect(fit.view.s).toBeLessThan(0.7);
    expect(fit.view.x).toBeCloseTo(16);
    expect(fit.view.x + 960 * fit.view.s).toBeCloseTo(680 - 16);
    // masaüstünde de aynı pay (kompakt değil): %5'e kadar taşan küme kişi düzeyinde sığdırılır
    const reviewed = chooseFocus({ people: r(0, 0, 984, 400), units: r(0, 0, 400, 90), departments: null, first: r(380, 0, 220, 64) }, tab, p, false, { compact: true })!;
    expect(reviewed.detail).toBe('people');
    expect(reviewed.view.s).toBeCloseTo(648 / 984);
    expect(reviewed.view.x + 984 * reviewed.view.s).toBeLessThanOrEqual(680 - 16 + 1e-6);
    const desk = chooseFocus({ people: r(0, 0, 960, 400), units: r(0, 0, 400, 90), departments: null }, tab, p, false)!;
    expect(desk.detail).toBe('people');
    expect(desk.view.s).toBeCloseTo(648 / 960);
    // dikeyde %5'e kadar taşma da sığdırılır
    const tallish = chooseFocus({ people: r(0, 0, 400, 790), units: null, departments: null }, tab, p, false, { compact: true })!;
    expect(tallish.detail).toBe('people');
    expect(tallish.view.s).toBeCloseTo((795 - 230 - 24) / 790);
    // %5'ten çok (0,7'de 770 → tuvali %13 aşar): ölçek eşikte kalır, kaydırılır; ilk eşleşme kartı tümüyle görünür
    const first = r(740, 0, 220, 64);
    const pan = chooseFocus({ people: r(0, 0, 1100, 400), units: r(0, 0, 400, 90), departments: null, first }, tab, p, false, { compact: true })!;
    expect(pan.detail).toBe('people');
    expect(pan.view.s).toBeCloseTo(0.7);
    const fx = pan.view.x + first.x * pan.view.s;
    expect(fx).toBeGreaterThanOrEqual(16 - 1e-6);
    expect(fx + first.w * pan.view.s).toBeLessThanOrEqual(680 - 16 + 1e-6);
  });
  it('kişilere kilitli şemada (küçük örgüt) her zaman kişi düzeyi', () => {
    const c = chooseFocus({ people: r(0, 0, 4000, 900), units: r(0, 0, 1800, 300), departments: r(0, 0, 900, 120) }, size, pad, true)!;
    expect(c.detail).toBe('people');
    expect(c.locked).toBe(true);
  });
});

describe('tuval üstü denetimlerin güvenli payı (Task 17 fix round 2 Z4)', () => {
  it('ölçülen gösterge yüksekliği alt payı büyütür (telefonda gösterge üç satıra sarar)', () => {
    const size = { w: 375, h: 700 };
    const plain = chartPad(size, { minimapH: 0, controlsH: 44 });
    const tall = chartPad(size, { minimapH: 0, controlsH: 44, legendH: 104 });
    expect(tall.bottom).toBeGreaterThanOrEqual(OVERLAY.edge + 104 + OVERLAY.edge);
    expect(tall.bottom).toBeGreaterThan(plain.bottom);
    // ölçü yoksa ya da sabit paydan kısaysa eski pay aynen
    expect(chartPad(size, { minimapH: 0, controlsH: 44, legendH: 10 })).toEqual(plain);
  });
  it('ortalama paylı alanın ortasına yapılır (alt bant kartı örtmez)', () => {
    const size = { w: 375, h: 600 };
    const pad = { top: 16, right: 16, bottom: 136, left: 16 };
    const r = { x: 100, y: 100, w: 200, h: 60 };
    const v = centerOn({ s: 1, x: 0, y: 0 }, r, size, 1, pad);
    const top = v.y + r.y;
    const bottom = top + r.h;
    expect(top).toBeGreaterThanOrEqual(pad.top);
    expect(bottom).toBeLessThanOrEqual(size.h - pad.bottom);
    // dikey orta: paylı alanın ortası
    expect((top + bottom) / 2).toBeCloseTo(pad.top + (size.h - pad.top - pad.bottom) / 2, 5);
    // pay verilmezse eski davranış (tuvalin tam ortası)
    expect(centerOn({ s: 1, x: 0, y: 0 }, r, size, 1)).toEqual({ s: 1, x: size.w / 2 - 200, y: size.h / 2 - 130 });
  });
});
