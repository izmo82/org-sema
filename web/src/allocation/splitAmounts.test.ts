// Elle dağıtım penceresinin tutar sütunu (2026-12-22, son inceleme I2): düzenlenmemişken gerçek tutar, düzenlenince önizleme.
import { describe, expect, it } from 'vitest';
import type { Hospital } from '@os/domain';
import { setSplitText, splitAmounts, type SplitRow } from './manualSplit.ts';

const h = (id: string): Hospital => ({ id, code: id, name: id, isDistributor: false, sortOrder: 0 });
// Gerçek tutarlar 1/3'lük bölünme: yüzdeler yuvarlanmış (3333 / 3333 / 3334); yeniden bölmek tutarları kaydırır
const ROWS: SplitRow[] = [
  { hospital: h('A'), annual: 33_333_334, text: '33,33', bp: 3333 },
  { hospital: h('B'), annual: 33_333_333, text: '33,33', bp: 3333 },
  { hospital: h('C'), annual: 33_333_333, text: '33,34', bp: 3334 },
];

describe('splitAmounts', () => {
  it('hiçbir pay değişmemişken gerçek tutarları gösterir', () => {
    expect(splitAmounts(ROWS, ROWS)).toEqual([33_333_334, 33_333_333, 33_333_333]);
  });

  it('bir pay değişince ARGE dışı dağıtılanı yeni paylarla böler (toplam sabit)', () => {
    const edited = setSplitText(ROWS, 'C', '33,33');
    const edited2 = setSplitText(edited, 'A', '33,34');
    const a = splitAmounts(edited2, ROWS);
    expect(a.reduce((x, y) => x + y, 0)).toBe(100_000_000);
    expect(a).toEqual([33_340_000, 33_330_000, 33_330_000]);
  });

  it('hiç pay yokken sıfırlar', () => {
    expect(splitAmounts(ROWS.map((r) => ({ ...r, bp: 0, text: '0' })), ROWS)).toEqual([0, 0, 0]);
  });
});
