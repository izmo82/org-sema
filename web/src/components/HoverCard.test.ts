import { describe, expect, it } from 'vitest';
import { computePosition } from './HoverCard.tsx';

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
