import { describe, expect, it } from 'vitest';
import { emptyFilter } from './filterModel.ts';
import { BUDGET_TABS, budgetUrl, parseBudgetUrl, stableIds } from './urlState.ts';

describe('bütçe URL durumu', () => {
  it('varsayılan durum boş adres üretir ve boş adres varsayılanı verir', () => {
    expect(budgetUrl({ tab: 'pano', hospitalIds: [] })).toBe('');
    const p = parseBudgetUrl('');
    expect(p).toEqual({ tab: 'pano', hospitalIds: [], filter: emptyFilter(), itemId: null });
  });

  it('gidiş-dönüş: sekme, hastaneler, süzgeç ve kalem', () => {
    const state = {
      tab: 'opex' as const,
      hospitalIds: ['h-1', 'h-2'],
      filter: {
        ...emptyFilter(), tip1: ['Yazılım', 'Donanım'], tip2: ['Lisans'], vendor: ['Acme & Oğul'], priority: ['P1'],
        currency: ['USD' as const, 'EUR' as const], runGrow: ['Run'], flags: ['saving' as const, 'noVendor' as const], q: 'sunucu odası',
      },
      itemId: 'item-9',
    };
    const url = budgetUrl(state);
    expect(url.startsWith('?')).toBe(true);
    expect(parseBudgetUrl(url)).toEqual(state);
    // '?' olmadan da okunur
    expect(parseBudgetUrl(url.slice(1))).toEqual(state);
  });

  it('anahtarlar sözleşmedeki adlar; çok değerli anahtarlar tekrarlanır, boşlar yazılmaz', () => {
    const url = budgetUrl({
      tab: 'capex', hospitalIds: ['a', 'b'], itemId: 'k1',
      filter: { ...emptyFilter(), vendor: ['F'], priority: ['P2'], currency: ['TRY'], runGrow: ['Grow'], flags: ['allocated'], tip1: ['T'], tip2: ['U'], q: 'x' },
    });
    const p = new URLSearchParams(url);
    expect(p.get('sekme')).toBe('capex');
    expect(p.getAll('hastane')).toEqual(['a', 'b']);
    expect(p.get('kalem')).toBe('k1');
    expect(p.getAll('firma')).toEqual(['F']);
    expect(p.getAll('oncelik')).toEqual(['P2']);
    expect(p.getAll('para')).toEqual(['TRY']);
    expect(p.getAll('rg')).toEqual(['Grow']);
    expect(p.getAll('bayrak')).toEqual(['allocated']);
    expect(p.getAll('tip1')).toEqual(['T']);
    expect(p.getAll('tip2')).toEqual(['U']);
    expect(p.get('q')).toBe('x');
    // boş değerler yazılmaz
    expect(budgetUrl({ tab: 'opex', hospitalIds: [''], filter: { ...emptyFilter(), tip1: [''], q: '' }, itemId: '' })).toBe('?sekme=opex');
    // yıl yok
    expect(url).not.toMatch(/yil/);
  });

  it('bilinmeyen sekme pano olur; her sekme gidiş-dönüşte korunur', () => {
    expect(parseBudgetUrl('?sekme=bilinmiyor').tab).toBe('pano');
    expect(parseBudgetUrl('?sekme=').tab).toBe('pano');
    for (const tab of BUDGET_TABS) expect(parseBudgetUrl(budgetUrl({ tab, hospitalIds: [] })).tab).toBe(tab);
    expect(BUDGET_TABS).toEqual(['pano', 'opex', 'capex', 'dagitim', 'tasarruf', 'yukleme']);
  });

  it('çok hastane sırası korunur, tekrarlar atılır', () => {
    expect(parseBudgetUrl('?hastane=c&hastane=a&hastane=c&hastane=b').hospitalIds).toEqual(['c', 'a', 'b']);
  });

  it('bilinmeyen para birimi ve bayrak düşer', () => {
    const p = parseBudgetUrl('?para=USD&para=JPY&para=try&bayrak=saving&bayrak=uydurma&bayrak=excluded');
    expect(p.filter.currency).toEqual(['USD']);
    expect(p.filter.flags).toEqual(['saving', 'excluded']);
  });

  it('kalem kimliği okunur; tutar için hiçbir anahtar yok', () => {
    expect(parseBudgetUrl('?kalem=abc').itemId).toBe('abc');
    expect(parseBudgetUrl('?kalem=').itemId).toBeNull();
    const keys = new Set([...new URLSearchParams(budgetUrl({
      tab: 'dagitim', hospitalIds: ['h'], itemId: 'i', filter: { ...emptyFilter(), q: 'a', tip1: ['x'] },
    })).keys()]);
    for (const k of keys) expect(['sekme', 'hastane', 'kalem', 'q', 'tip1', 'tip2', 'firma', 'oncelik', 'para', 'rg', 'bayrak']).toContain(k);
  });
});

describe('KUH alt etiketi süzgeci', () => {
  it('alt anahtarı gidiş-dönüş yapar; boş değer yazılmaz', () => {
    const state = { tab: 'opex' as const, hospitalIds: [], filter: { ...emptyFilter(), subLabel: ['KUH Hastane', 'KUH Eğitim'] }, itemId: null };
    const url = budgetUrl(state);
    expect(new URLSearchParams(url).getAll('alt')).toEqual(['KUH Hastane', 'KUH Eğitim']);
    expect(parseBudgetUrl(url)).toEqual(state);
    expect(budgetUrl({ tab: 'opex', hospitalIds: [], filter: { ...emptyFilter(), subLabel: [''] } })).toBe('?sekme=opex');
  });
});

describe('stableIds', () => {
  it('içerik aynıysa önceki diziyi (aynı başvuru) döner; değişince yenisini', () => {
    const prev = parseBudgetUrl('?hastane=a&hastane=b').hospitalIds;
    // yalnız q değişti: URL yeniden ayrıştırılır, dizi yeni ama içerik aynı
    const next = parseBudgetUrl('?hastane=a&hastane=b&q=x').hospitalIds;
    expect(next).not.toBe(prev);
    expect(stableIds(prev, next)).toBe(prev);
    const changed = parseBudgetUrl('?hastane=a').hospitalIds;
    expect(stableIds(prev, changed)).toBe(changed);
    expect(stableIds(prev, ['b', 'a'])).toEqual(['b', 'a']);
  });
});
