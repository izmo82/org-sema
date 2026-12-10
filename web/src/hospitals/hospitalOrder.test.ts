import { describe, expect, it } from 'vitest';
import { columnUnder, moveHospital, moveOptions, reorder, sameOrder, sortByOrder } from './hospitalOrder.ts';

const ids = ['GM', 'MRK', 'KZY', 'GNY'] as const;

describe('moveHospital: sütun menüsünde Sola / Sağa taşı', () => {
  it('bir adım sola ya da sağa; yeni dizi döner (girdi değişmez)', () => {
    const before = [...ids];
    expect(moveHospital(before, 'MRK', 1)).toEqual(['GM', 'KZY', 'MRK', 'GNY']);
    expect(moveHospital(before, 'MRK', -1)).toEqual(['MRK', 'GM', 'KZY', 'GNY']);
    expect(before).toEqual([...ids]);
  });
  it('uçta değişmez: ilk sola, son sağa', () => {
    expect(moveHospital(ids, 'GM', -1)).toEqual([...ids]);
    expect(moveHospital(ids, 'GNY', 1)).toEqual([...ids]);
  });
  it('bilinmeyen kimlik ya da tek hastane: değişmez', () => {
    expect(moveHospital(ids, 'YOK', 1)).toEqual([...ids]);
    expect(moveHospital(['GM'], 'GM', 1)).toEqual(['GM']);
  });
});

describe('moveOptions: uçtaki girişler kapalı', () => {
  it('ilk sütun sola, son sütun sağa gidemez; ortadaki iki yöne', () => {
    expect(moveOptions(ids, 'GM')).toEqual({ left: false, right: true });
    expect(moveOptions(ids, 'KZY')).toEqual({ left: true, right: true });
    expect(moveOptions(ids, 'GNY')).toEqual({ left: true, right: false });
    expect(moveOptions(['GM'], 'GM')).toEqual({ left: false, right: false });
    expect(moveOptions(ids, 'YOK')).toEqual({ left: false, right: false });
  });
});

describe('reorder: tutamaçla sürükle-bırak (sürüklenen, bırakılan sütunun yerine geçer)', () => {
  it('sağa doğru: bırakılan sütunun sağına', () => {
    expect(reorder(ids, 'GM', 'KZY')).toEqual(['MRK', 'KZY', 'GM', 'GNY']);
    expect(reorder(ids, 'MRK', 'GNY')).toEqual(['GM', 'KZY', 'GNY', 'MRK']);
  });
  it('sola doğru: bırakılan sütunun soluna', () => {
    expect(reorder(ids, 'GNY', 'MRK')).toEqual(['GM', 'GNY', 'MRK', 'KZY']);
    expect(reorder(ids, 'KZY', 'GM')).toEqual(['KZY', 'GM', 'MRK', 'GNY']);
  });
  it('kendi üstüne, bilinmeyen kimlik: değişmez', () => {
    expect(reorder(ids, 'MRK', 'MRK')).toEqual([...ids]);
    expect(reorder(ids, 'YOK', 'MRK')).toEqual([...ids]);
    expect(reorder(ids, 'MRK', 'YOK')).toEqual([...ids]);
  });
  it('sonuç her zaman aynı kimliklerin tam permütasyonu', () => {
    for (const a of ids) for (const b of ids) expect([...reorder(ids, a, b)].sort()).toEqual([...ids].sort());
  });
});

describe('sameOrder', () => {
  it('aynı uzunluk ve sıra', () => {
    expect(sameOrder(ids, [...ids])).toBe(true);
    expect(sameOrder(ids, ['MRK', 'GM', 'KZY', 'GNY'])).toBe(false);
    expect(sameOrder(ids, ['GM', 'MRK', 'KZY'])).toBe(false);
  });
});

describe('sortByOrder: iyimser sıra (kayıt sürerken pano bu sırayla çizilir)', () => {
  const items = ids.map((id) => ({ id }));
  it('sıra yoksa olduğu gibi', () => {
    expect(sortByOrder(items, null, (x) => x.id)).toBe(items);
  });
  it('verilen sırayla; sırada olmayanlar sonda, kendi sıralarıyla', () => {
    expect(sortByOrder(items, ['KZY', 'GM'], (x) => x.id).map((x) => x.id)).toEqual(['KZY', 'GM', 'MRK', 'GNY']);
    expect(sortByOrder(items, ['GNY', 'KZY', 'MRK', 'GM'], (x) => x.id).map((x) => x.id)).toEqual(['GNY', 'KZY', 'MRK', 'GM']);
  });
  it('sırada olup panoda olmayan kimlik yok sayılır', () => {
    expect(sortByOrder(items, ['SILINDI', 'GNY'], (x) => x.id).map((x) => x.id)).toEqual(['GNY', 'GM', 'MRK', 'KZY']);
  });
});

describe('columnUnder: işaretçinin altındaki sütun (sürükleme hedefi)', () => {
  const cols = [
    { id: 'GM', left: 0, right: 100 },
    { id: 'MRK', left: 112, right: 212 },
    { id: 'KZY', left: 224, right: 324 },
  ];
  it('sütunun içinde: o sütun', () => {
    expect(columnUnder(cols, 50)).toBe('GM');
    expect(columnUnder(cols, 112)).toBe('MRK');
    expect(columnUnder(cols, 300)).toBe('KZY');
  });
  it('aralıkta: en yakın sütun', () => {
    expect(columnUnder(cols, 104)).toBe('GM');
    expect(columnUnder(cols, 110)).toBe('MRK');
  });
  it('panonun dışında: uçtaki sütun; sütun yoksa null', () => {
    expect(columnUnder(cols, -40)).toBe('GM');
    expect(columnUnder(cols, 900)).toBe('KZY');
    expect(columnUnder([], 10)).toBeNull();
  });
});
