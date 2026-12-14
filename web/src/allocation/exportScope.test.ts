import { describe, expect, it } from 'vitest';
import { allocationExport, allocationExportQuery } from './exportScope.ts';

describe('allocationExportQuery: dosya ekranla aynı kapsamı ister (yalnız kimlikler)', () => {
  it('kaynak + departman + birim + senaryo', () => {
    expect(allocationExportQuery('h1', { departmentId: 'd1', unitId: 'u1' }, 's1')).toBe('hospitalId=h1&departmentId=d1&unitId=u1&scenarioId=s1');
  });
  it('boş kapsam ve canlı: yalnız kaynak', () => {
    expect(allocationExportQuery('h1', { departmentId: null, unitId: null }, null)).toBe('hospitalId=h1');
  });
  it('çoklu kaynak (2026-12-14): hospitalId her kaynak için tekrarlanır', () => {
    expect(allocationExportQuery(['h1', 'h2'], { departmentId: 'd1', unitId: null }, null)).toBe('hospitalId=h1&hospitalId=h2&departmentId=d1');
  });
});

describe('allocationExport: ekran dosyadan farklıysa görünür söylenir (Task 12 deseni)', () => {
  it('canlı, artışsız: düz etiket, not yok', () => {
    expect(allocationExport({ liveRaise: false, scenario: 'none' })).toEqual({ label: 'allocation.export', notes: [], differs: false, disabled: false });
  });
  it('canlıda artışlı görünüm: etiket "(artışsız)", görünür not, bildirim eki', () => {
    expect(allocationExport({ liveRaise: true, scenario: 'none' })).toEqual({ label: 'allocation.exportNoRaiseLabel', notes: ['list.exportNoRaise'], differs: true, disabled: false });
  });
  it('senaryo: dosya senaryonun görünümü (artış senaryonun kendi alanı, dosyada da var)', () => {
    expect(allocationExport({ liveRaise: true, scenario: 'draft' })).toEqual({ label: 'allocation.export', notes: ['list.exportScenario'], differs: false, disabled: false });
  });
  it('onaylanmış senaryo: ekran canlı, dosya canlı; onay notu (liste ile aynı ortak not, fix 1 D3)', () => {
    expect(allocationExport({ liveRaise: true, scenario: 'approved' })).toEqual({ label: 'allocation.export', notes: ['list.exportApproved'], differs: false, disabled: false });
  });
  it('arşivlenmiş senaryo dışa aktarılamaz', () => {
    expect(allocationExport({ liveRaise: false, scenario: 'archived' })).toEqual({ label: 'allocation.export', notes: ['list.exportArchived'], differs: false, disabled: true });
  });
});
