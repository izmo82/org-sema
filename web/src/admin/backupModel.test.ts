import { describe, expect, it } from 'vitest';
import { hasKey } from '../i18n/tr.ts';
import { backupRows } from './backupModel.ts';

describe('yedek sayı tablosu', () => {
  const now = { tables: { people: 125, hospitals: 9, audit_log: 2570, efforts: 433 }, photos: 114 };
  const bk = { tables: { people: 120, hospitals: 9, audit_log: 2000 }, photos: 110 };

  it('kişi, fotoğraf, ... ve tüm tabloların toplamı; yedek yoksa yedek sütunu null', () => {
    const r = backupRows(now);
    expect(r.map((x) => x.key)).toEqual(['people', '@photos', 'hospitals', 'departments', 'units', 'scenarios', 'budget_items', 'payroll_params', 'users', 'audit_log', '@total']);
    expect(r.find((x) => x.key === '@photos')!.now).toBe(114);
    expect(r.find((x) => x.key === '@total')!.now).toBe(125 + 9 + 2570 + 433);
    expect(r.find((x) => x.key === 'units')!.now).toBe(0);
    expect(r.every((x) => x.backup === null)).toBe(true);
  });
  it('yedekle karşılaştırma; her etiket sözlükte', () => {
    const r = backupRows(now, bk);
    expect(r.find((x) => x.key === 'people')).toMatchObject({ now: 125, backup: 120 });
    expect(r.find((x) => x.key === '@total')!.backup).toBe(120 + 9 + 2000);
    for (const x of r) expect(hasKey(x.label), x.label).toBe(true);
  });
});
