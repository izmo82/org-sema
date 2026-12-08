import { describe, expect, it } from 'vitest';
import { closesOnBlur, computePosition } from './HoverCard.tsx';

const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height });
const vp = { width: 1000, height: 800 };
const card = { width: 300, height: 200 };

describe('HoverCard konumu', () => {
  it('yer varsa tercih edilen tarafta, ortalı', () => {
    expect(computePosition(rect(400, 100, 200, 40), card, vp, 'bottom')).toEqual({ top: 148, left: 350, placement: 'bottom' });
  });
  it('altta yer yoksa üste çevrilir', () => {
    expect(computePosition(rect(400, 700, 200, 40), card, vp, 'bottom')).toMatchObject({ top: 492, placement: 'top' });
  });
  it('sağda yer yoksa sola çevrilir', () => {
    expect(computePosition(rect(850, 300, 100, 40), card, vp, 'right')).toMatchObject({ left: 542, placement: 'left' });
  });
  it('çapraz eksende ekrana sıkıştırılır', () => {
    expect(computePosition(rect(0, 100, 40, 40), card, vp, 'bottom').left).toBe(8);
    expect(computePosition(rect(960, 100, 40, 40), card, vp, 'bottom').left).toBe(692);
  });
  it('iki taraf da sığmazsa tercih korunur ve sıkıştırılır', () => {
    const p = computePosition(rect(400, 300, 200, 40), { width: 300, height: 600 }, vp, 'bottom');
    expect(p.placement).toBe('bottom');
    expect(p.top).toBe(192);
  });
  it('yan tarafların ikisi de sığmazsa (dar ekran) bağlı öğeyi örtmemek için alta, o da olmazsa üste geçer', () => {
    const phone = { width: 375, height: 800 };
    const c = { width: 359, height: 300 };
    const below = computePosition(rect(80, 100, 216, 64), c, phone, 'right');
    expect(below.placement).toBe('bottom');
    expect(below.top).toBe(172);
    const above = computePosition(rect(80, 600, 216, 64), c, phone, 'right');
    expect(above.placement).toBe('top');
    expect(above.top + c.height).toBeLessThanOrEqual(600);
    // hiçbiri tam sığmazsa daha geniş dikey taraf seçilir (yan taraf seçilip kartın üstüne binmez)
    const tall = computePosition(rect(80, 500, 216, 64), { width: 359, height: 560 }, phone, 'right');
    expect(tall.placement).toBe('top');
  });
  it('dar ekranda kart hiçbir tarafa tam sığmazsa yüksekliği o tarafın alanına kısılır, bağlı öğeyi örtmez (içerik kayar)', () => {
    const phone = { width: 375, height: 576 };
    const c = { width: 359, height: 450 };
    const a = rect(40, 60, 295, 104);
    const p = computePosition(a, c, phone, 'right');
    expect(p.placement).toBe('bottom');
    expect(p.top).toBe(a.bottom + 8);
    expect(p.maxHeight).toBe(phone.height - 8 - (a.bottom + 8));
    const up = computePosition(rect(40, 400, 295, 104), c, phone, 'right');
    expect(up.placement).toBe('top');
    expect(up.top + up.maxHeight!).toBeLessThanOrEqual(400 - 8);
    expect(up.top).toBeGreaterThanOrEqual(8);
    // sığıyorsa kısılmaz
    expect(computePosition(a, { width: 359, height: 200 }, phone, 'right').maxHeight).toBeUndefined();
  });
});

describe('telefonda şema kartı yerleşimi (fix round 2 N1): kart düğümün altında ya da üstünde, ilk etiket/değer çifti görünür', async () => {
  const { computePosition: place, phoneCardPlan, PHONE_CARD_MIN } = await import('./HoverCard.tsx');
  const phone = { width: 375, height: 812 };
  const tall = { width: 359, height: 480 };
  it('karar: altta ya da üstte en az ~240 px varsa açılır; ikisinde de yoksa önce tuval kaydırılır', () => {
    expect(PHONE_CARD_MIN).toBe(240);
    expect(phoneCardPlan({ above: 100, below: 300 })).toBe('open');
    expect(phoneCardPlan({ above: 500, below: 140 })).toBe('open');
    expect(phoneCardPlan({ above: 239, below: 239 })).toBe('pan');
    expect(phoneCardPlan({ above: 240, below: 0 })).toBe('open');
  });
  it('alt yeterliyse altta; altta ~240 px yoksa üstte (kart tam sığıyorsa tamamı)', () => {
    const below = place(rect(80, 120, 216, 80), tall, phone, 'bottom', { minSpace: PHONE_CARD_MIN });
    expect(below.placement).toBe('bottom');
    expect(below.maxHeight).toBeUndefined();
    // düğüm tuvalin altında (alt boşluk ~140): kart üstte, bütünüyle
    const above = place(rect(80, 590, 216, 80), tall, phone, 'bottom', { minSpace: PHONE_CARD_MIN });
    expect(above.placement).toBe('top');
    expect(above.maxHeight).toBeUndefined();
    expect(above.top + tall.height).toBeLessThanOrEqual(590 - 8);
  });
  it('tam sığmıyorsa en az ~240 px olan tarafa kısılır (önce alt); kısılmış alan asla 240 px altına düşmez', () => {
    const huge = { width: 359, height: 900 };
    const b = place(rect(80, 300, 216, 80), huge, phone, 'bottom', { minSpace: PHONE_CARD_MIN });
    expect(b.placement).toBe('bottom');
    expect(b.maxHeight).toBe(812 - 8 - (380 + 8));
    const t = place(rect(80, 560, 216, 80), huge, phone, 'bottom', { minSpace: PHONE_CARD_MIN });
    expect(t.placement).toBe('top');
    expect(t.maxHeight).toBe(560 - 8 - 8);
    expect(t.maxHeight!).toBeGreaterThanOrEqual(PHONE_CARD_MIN);
    // iki taraf da dar (kaydırmadan sonra bile): geniş taraf, kart bağlı öğeyi örtmez
    const short = { width: 375, height: 400 };
    const s = place(rect(80, 150, 216, 80), huge, short, 'bottom', { minSpace: PHONE_CARD_MIN });
    expect(s.placement).toBe('bottom');
    expect(s.top).toBe(238);
  });
});

describe('telefonda kart üst sekme çubuğunu örtmez (fix round 3 M1): çerçevenin üstü çubuğun altı', async () => {
  const { cardFrame, computePosition: place, PHONE_CARD_MIN } = await import('./HoverCard.tsx');
  const win = { width: 375, height: 812 };
  it('çerçeve: üst boşluk verilirse pencerenin üstü yerine çubuğun altından başlar', () => {
    expect(cardFrame(win, null, 0)).toEqual({ ox: 0, oy: 0, vw: 375, vh: 812 });
    expect(cardFrame(win, null, 56)).toEqual({ ox: 0, oy: 56, vw: 375, vh: 756 });
    // sınır öğesi daha aşağıdaysa sınır kazanır; boşluk negatifse yok sayılır
    expect(cardFrame(win, { left: 0, top: 120, right: 375, bottom: 812 }, 56)).toEqual({ ox: 0, oy: 120, vw: 375, vh: 692 });
    expect(cardFrame(win, null, -10)).toEqual({ ox: 0, oy: 0, vw: 375, vh: 812 });
  });
  it('üstte açılan kart çubuğun altında kalır; ilk etiket/değer çifti için yer kalır', () => {
    const f = cardFrame(win, null, 56);
    const node = rect(80, 538 - f.oy, 216, 104); // düğüm tuvalin üstünde (sayfada 538)
    const p = place(node, { width: 359, height: 540 }, { width: f.vw, height: f.vh }, 'bottom', { minSpace: PHONE_CARD_MIN });
    expect(p.placement).toBe('top');
    expect(p.top + f.oy).toBeGreaterThanOrEqual(56 + 8);
    expect(p.maxHeight!).toBeGreaterThanOrEqual(PHONE_CARD_MIN);
  });
});

describe('kart açıkken bağlı öğeden odak çıkınca (Task 17 fix round 1)', () => {
  it('odak kartın içine geçerse açık kalır', () => {
    expect(closesOnBlur({ intoCard: true, pressingCard: false })).toBe(false);
  });
  it('odak başka yere geçerse kapanır', () => {
    expect(closesOnBlur({ intoCard: false, pressingCard: false })).toBe(true);
  });
  it('Safari: karttaki düğmeye basılırken odak gövdeye düşer (düğme odak almaz); kart kapanmaz, düğmenin tıklaması gelir', () => {
    expect(closesOnBlur({ intoCard: false, pressingCard: true })).toBe(false);
  });
});

describe('tablette kart tuvalde kalır, sığmazsa içi kayar (Task 17 fix round 2, F2)', async () => {
  const { placeCard } = await import('./HoverCard.tsx');
  // 768×1024: tuval y 240…1024; düğüm tuvalin ortasında; kart 330×520 (4 hastaneli efor listesi)
  const win = { width: 768, height: 1024 };
  const chart = { left: 86, top: 240, right: 768, bottom: 1024 };
  const anchor = { top: 588, left: 310, right: 528, bottom: 656, width: 218, height: 68 };
  const card = { width: 342, height: 520 };
  it('tuvalde sığmıyor: tuvalin dışına (komut satırının üstüne) taşmaz; kısılır ve kaydırma ipucu (scrolls)', () => {
    const pos = placeCard(anchor, card, win, chart, 0, 'right');
    expect(pos.top).toBeGreaterThanOrEqual(chart.top);
    expect(pos.top + (pos.maxHeight ?? card.height)).toBeLessThanOrEqual(chart.bottom);
    expect(pos.maxHeight).toBeGreaterThan(0);
    expect(pos.scrolls).toBe(true);
  });
  it('tuvalde sığıyorsa kısılmaz, ipucu yok', () => {
    const small = { width: 342, height: 200 };
    const pos = placeCard(anchor, small, win, chart, 0, 'right');
    expect(pos.maxHeight).toBeUndefined();
    expect(pos.scrolls).toBe(false);
    expect(pos.top).toBeGreaterThanOrEqual(chart.top);
  });
  it('sınır öğesi yoksa pencere çerçevesi (önceki davranış)', () => {
    const pos = placeCard(anchor, { width: 342, height: 200 }, win, null, 0, 'right');
    expect(pos.maxHeight).toBeUndefined();
    expect(pos.top).toBeGreaterThanOrEqual(0);
  });
});
