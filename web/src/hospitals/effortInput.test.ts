import { validateEffort } from '@os/domain';
import { describe, expect, it } from 'vitest';
import { smallOrg } from '../chart/testFixtures.ts';
import { checkEffort, draftRows, editDraft, effortRows, evenSplit, formatEffortInput, parseEffortPercent, rdRow, setRdRow, setRow, type EffortRow } from './effortInput.ts';

describe('parseEffortPercent: Türkçe yüzde → baz puan', () => {
  it('tam sayı, virgüllü, yüzde işaretli', () => {
    expect(parseEffortPercent('50')).toBe(5000);
    expect(parseEffortPercent('33,33')).toBe(3333);
    expect(parseEffortPercent('12,5')).toBe(1250);
    expect(parseEffortPercent('%25')).toBe(2500);
    expect(parseEffortPercent('25 %')).toBe(2500);
    expect(parseEffortPercent(' 7 ')).toBe(700);
    expect(parseEffortPercent('0')).toBe(0);
    expect(parseEffortPercent('100')).toBe(10000);
    expect(parseEffortPercent('100,00')).toBe(10000);
    expect(parseEffortPercent('0,01')).toBe(1);
  });
  it('nokta da ondalık ayırıcı sayılır (yüzdede binlik yok)', () => {
    expect(parseEffortPercent('33.33')).toBe(3333);
  });
  it('ikiden çok ondalık: baz puana yarım çifte yuvarlanır (banker)', () => {
    expect(parseEffortPercent('33,335')).toBe(3334); // 3333,5 → çift olan 3334
    expect(parseEffortPercent('33,345')).toBe(3334); // 3334,5 → çift olan 3334
    expect(parseEffortPercent('33,3451')).toBe(3335); // yarıdan büyük → yukarı
    expect(parseEffortPercent('0,004')).toBe(0);
    expect(parseEffortPercent('99,999')).toBe(10000);
  });
  it('geçersiz: boş, harf, negatif, 100\'ü aşan, çift ayırıcı', () => {
    for (const s of ['', '  ', 'abc', '-5', '−5', '100,01', '101', '1,2,3', ',5', '5,', '1e2', '50%%']) {
      expect(parseEffortPercent(s), s).toBeNull();
    }
  });
});

describe('formatEffortInput: baz puan → alan metni', () => {
  it('gereksiz sıfır yok, virgül', () => {
    expect(formatEffortInput(3333)).toBe('33,33');
    expect(formatEffortInput(5000)).toBe('50');
    expect(formatEffortInput(1250)).toBe('12,5');
    expect(formatEffortInput(1)).toBe('0,01');
    expect(formatEffortInput(0)).toBe('0');
    expect(formatEffortInput(10000)).toBe('100');
  });
  it('parse ile gidiş-dönüş', () => {
    for (const bp of [0, 1, 99, 100, 1234, 3333, 5000, 9999, 10000]) expect(parseEffortPercent(formatEffortInput(bp))).toBe(bp);
  });
});

const s = smallOrg();
const p8 = s.people.find((p) => p.id === 'p8')!; // h1 %60, h2 %40 (kadro h2)
const p3 = s.people.find((p) => p.id === 'p3')!; // h1 %100

describe('effortRows', () => {
  it('her hastane için bir satır, hastane sırasıyla; payı olmayan 0', () => {
    expect(effortRows(p8, s.hospitals)).toEqual([
      { hospitalId: 'h1', bp: 6000, text: '60', valid: true },
      { hospitalId: 'h2', bp: 4000, text: '40', valid: true },
    ]);
    expect(effortRows(p3, s.hospitals).map((r) => r.bp)).toEqual([10000, 0]);
  });
});

describe('setRow', () => {
  it('metin geçerliyse baz puan güncellenir, değilse satır geçersiz işaretlenir ve eski baz puan kalır', () => {
    const rows = effortRows(p3, s.hospitals);
    const a = setRow(rows, 'h2', { text: '33,33' });
    expect(a[1]).toEqual({ hospitalId: 'h2', bp: 3333, text: '33,33', valid: true });
    const b = setRow(a, 'h2', { text: 'x' });
    expect(b[1]).toEqual({ hospitalId: 'h2', bp: 3333, text: 'x', valid: false });
    const c = setRow(b, 'h2', { bp: 4200 });
    expect(c[1]).toEqual({ hospitalId: 'h2', bp: 4200, text: '42', valid: true });
    expect(c[0]).toBe(rows[0]);
  });
});

describe('checkEffort', () => {
  const ids = new Set(s.hospitals.map((h) => h.id));
  it('toplam tam 10000 ve değişmişse kaydedilebilir; gövde payı olan hastaneler, hastane sırasıyla', () => {
    const rows: EffortRow[] = setRow(setRow(effortRows(p3, s.hospitals), 'h1', { bp: 7000 }), 'h2', { bp: 3000 });
    const c = checkEffort(rows, p3.effort, ids);
    expect(c).toEqual({ total: 10000, status: 'ok', block: null, effort: [{ hospitalId: 'h1', bp: 7000 }, { hospitalId: 'h2', bp: 3000 }] });
    expect(validateEffort(c.effort, ids)).toBeNull();
  });
  it('eksik ya da fazla toplam: neden sum, fark baz puan olarak', () => {
    const under = checkEffort(setRow(effortRows(p3, s.hospitals), 'h1', { bp: 9334 }), p3.effort, ids);
    expect(under).toMatchObject({ total: 9334, status: 'under', block: 'sum' });
    const over = checkEffort(setRow(effortRows(p3, s.hospitals), 'h2', { bp: 300 }), p3.effort, ids);
    expect(over).toMatchObject({ total: 10300, status: 'over', block: 'sum' });
  });
  it('değişmemiş dağılım: same; geçersiz alan: invalid (toplamdan önce)', () => {
    expect(checkEffort(effortRows(p8, s.hospitals), p8.effort, ids)).toMatchObject({ status: 'ok', block: 'same' });
    const bad = setRow(effortRows(p8, s.hospitals), 'h1', { text: '1,2,3' });
    expect(checkEffort(bad, p8.effort, ids)).toMatchObject({ block: 'invalid' });
  });
  it('alanlar geçerli ve toplam %100 ama kural reddederse (bilinmeyen hastane): ayrı neden rule, sum değil (M6)', () => {
    const rows: EffortRow[] = [{ hospitalId: 'hX', bp: 10000, text: '100', valid: true }];
    expect(checkEffort(rows, p3.effort, ids)).toMatchObject({ total: 10000, status: 'ok', block: 'rule' });
  });
  it('sıra farkı değişiklik sayılmaz', () => {
    const reversed = [...p8.effort].reverse();
    expect(checkEffort(effortRows(p8, s.hospitals), reversed, ids).block).toBe('same');
  });
});

describe('evenSplit (splitEvenly)', () => {
  it('payı olan hastaneler arasında eşit; kalan ilk hastaneye', () => {
    const hs = [...s.hospitals, { id: 'h3', code: 'GNY', name: 'Güney', isDistributor: false, sortOrder: 3 }];
    const rows = effortRows({ ...p3, effort: [{ hospitalId: 'h1', bp: 5000 }, { hospitalId: 'h2', bp: 2000 }, { hospitalId: 'h3', bp: 100 }] }, hs);
    const split = evenSplit(rows)!;
    expect(split.map((r) => r.bp)).toEqual([3334, 3333, 3333]);
    expect(split.map((r) => r.text)).toEqual(['33,34', '33,33', '33,33']);
    expect(split.reduce((a, r) => a + r.bp, 0)).toBe(10000);
  });
  it('payı olan hastane ikiden azsa null (Eşit böl kapalı)', () => {
    expect(evenSplit(effortRows(p3, s.hospitals))).toBeNull();
  });
  it('geçersiz metinli satır, metnine göre değil baz puanına göre sayılır ve düzeltilir', () => {
    const rows = setRow(setRow(effortRows(p3, s.hospitals), 'h2', { bp: 2000 }), 'h2', { text: 'x' });
    expect(evenSplit(rows)!.map((r) => [r.bp, r.valid])).toEqual([[5000, true], [5000, true]]);
  });
});

describe('taslak kişiye bağlı (Task 13 fix round 1, M1)', () => {
  const edited = editDraft(null, p3, s.hospitals, (rs) => setRow(rs, 'h1', { text: '60' }));
  it('ilk çizimde taslak yoksa kişinin kayıtlı eforu (önceki kişinin satırları değil)', () => {
    expect(draftRows(null, p3, s.hospitals)).toEqual(effortRows(p3, s.hospitals));
    expect(draftRows(edited, p8, s.hospitals)).toEqual(effortRows(p8, s.hospitals));
  });
  it('aynı kişinin nesnesi yenilense de (ör. bekleyen işlem sonuçlandı) yazılan taslak kalır', () => {
    const refreshed = { ...p3, effort: [...p3.effort] };
    expect(draftRows(edited, refreshed, s.hospitals).find((r) => r.hospitalId === 'h1')?.text).toBe('60');
  });
  it('düzenleme taslağın üstüne yazılır; başka kişi için baştan kurulur', () => {
    const twice = editDraft(edited, p3, s.hospitals, (rs) => setRow(rs, 'h2', { text: '40' }));
    expect(twice.rows.map((r) => r.text)).toEqual(['60', '40']);
    const other = editDraft(twice, p8, s.hospitals, (rs) => rs);
    expect(other).toEqual({ personId: p8.id, rows: effortRows(p8, s.hospitals) });
  });
  it('kişi yoksa satır yok', () => {
    expect(draftRows(edited, null, s.hospitals)).toEqual([]);
  });
});

// ---- Kural A (kullanıcı 2026-12-10): hastane eforu + ARGE = %100; tek düzenleyicide ARGE satırı ----
describe('ARGE satırı (birleşik efor ve ARGE düzenleyici)', () => {
  const ids = new Set(s.hospitals.map((h) => h.id));
  it('rdRow / setRdRow: en çok bir ondalık; boş alan %0; geçersizde son geçerli bp kalır', () => {
    expect(rdRow(4000)).toEqual({ bp: 4000, text: '40', valid: true });
    expect(setRdRow(rdRow(0), { text: '12,5' })).toEqual({ bp: 1250, text: '12,5', valid: true });
    expect(setRdRow(rdRow(4000), { text: '' })).toEqual({ bp: 0, text: '', valid: true });
    expect(setRdRow(rdRow(4000), { text: '12,55' })).toEqual({ bp: 4000, text: '12,55', valid: false });
    expect(setRdRow(rdRow(4000), { text: '101' })).toMatchObject({ bp: 4000, valid: false });
    expect(setRdRow(rdRow(0), { bp: 3500 })).toEqual({ bp: 3500, text: '35', valid: true });
  });
  it('ARGE %40 + AH %60 → toplam %100, kaydedilebilir; ARGE %40 + AH %100 → toplam %140, sum engeli', () => {
    const rows = setRow(effortRows(p3, s.hospitals), 'h1', { bp: 6000 });
    const ok = checkEffort(rows, p3.effort, ids, { row: rdRow(4000), current: 0 });
    expect(ok).toEqual({ total: 10000, status: 'ok', block: null, effort: [{ hospitalId: 'h1', bp: 6000 }] });
    expect(validateEffort(ok.effort, ids, 4000)).toBeNull();
    const over = checkEffort(effortRows(p3, s.hospitals), p3.effort, ids, { row: rdRow(4000), current: 0 });
    expect(over).toMatchObject({ total: 14000, status: 'over', block: 'sum' });
  });
  it('yalnız ARGE değişse de değişiklik sayılır; ikisi de aynıysa same; geçersiz ARGE alanı invalid', () => {
    const p = { ...p8, effort: [{ hospitalId: 'h1', bp: 3000 }, { hospitalId: 'h2', bp: 3000 }], rdBp: 4000 };
    const rows = effortRows(p, s.hospitals);
    expect(checkEffort(rows, p.effort, ids, { row: rdRow(4000), current: 4000 }).block).toBe('same');
    const moved = setRow(rows, 'h1', { bp: 4000 });
    expect(checkEffort(moved, p.effort, ids, { row: rdRow(3000), current: 4000 })).toMatchObject({ total: 10000, block: null });
    expect(checkEffort(rows, p.effort, ids, { row: setRdRow(rdRow(4000), { text: 'x' }), current: 4000 }).block).toBe('invalid');
  });
  it('ARGE %100: hastane payı yok (efor boş) kaydedilebilir', () => {
    const rows = setRow(effortRows(p3, s.hospitals), 'h1', { bp: 0 });
    expect(checkEffort(rows, p3.effort, ids, { row: rdRow(10000), current: 0 })).toEqual({ total: 10000, status: 'ok', block: null, effort: [] });
  });
  it('Eşit böl yalnız hastane satırlarını (100 − ARGE) üzerinden böler; ARGE varken tek hastane de kalan payın tamamını alır', () => {
    const rows = setRow(effortRows(p3, s.hospitals), 'h2', { bp: 100 });
    expect(evenSplit(rows, 4000)!.map((r) => r.bp)).toEqual([3000, 3000]);
    const hs = [...s.hospitals, { id: 'h3', code: 'GNY', name: 'Güney', isDistributor: false, sortOrder: 3 }];
    const three = effortRows({ ...p3, effort: [{ hospitalId: 'h1', bp: 1 }, { hospitalId: 'h2', bp: 1 }, { hospitalId: 'h3', bp: 1 }] }, hs);
    expect(evenSplit(three, 5000)!.map((r) => r.bp)).toEqual([1668, 1666, 1666]);
    expect(evenSplit(effortRows(p3, s.hospitals), 4000)!.map((r) => r.bp)).toEqual([6000, 0]);
    expect(evenSplit(setRow(effortRows(p3, s.hospitals), 'h1', { bp: 0 }), 4000)).toBeNull();
    // ARGE yokken davranış aynı: tek hastanede null
    expect(evenSplit(effortRows(p3, s.hospitals), 0)).toBeNull();
  });
});
