// Yedekleme ekranının sayı tablosu: şu an ve (varsa) yedekteki satır sayıları, anlamlı kalemler + tüm tabloların toplamı.
import type { TrKey } from '../i18n/tr.ts';

export interface BackupCounts { tables: Record<string, number>; photos: number }

export interface BackupRow { key: string; label: TrKey; now: number; backup: number | null }

/** Tablo adı → etiket. Fotoğraf ayrı (tablo değil); toplam her tabloyu sayar. */
const ROWS: { key: string; label: TrKey }[] = [
  { key: 'people', label: 'backup.row.people' },
  { key: '@photos', label: 'backup.row.photos' },
  { key: 'hospitals', label: 'backup.row.hospitals' },
  { key: 'departments', label: 'backup.row.departments' },
  { key: 'units', label: 'backup.row.units' },
  { key: 'scenarios', label: 'backup.row.scenarios' },
  { key: 'budget_items', label: 'backup.row.budgetItems' },
  { key: 'payroll_params', label: 'backup.row.params' },
  { key: 'users', label: 'backup.row.users' },
  { key: 'audit_log', label: 'backup.row.audit' },
];

const value = (c: BackupCounts, key: string): number =>
  key === '@photos' ? c.photos : key === '@total' ? Object.values(c.tables).reduce((a, b) => a + b, 0) : c.tables[key] ?? 0;

export function backupRows(now: BackupCounts, backup?: BackupCounts): BackupRow[] {
  const all: { key: string; label: TrKey }[] = [...ROWS, { key: '@total', label: 'backup.row.total' }];
  return all.map((r) => ({
    key: r.key, label: r.label, now: value(now, r.key), backup: backup ? value(backup, r.key) : null,
  }));
}
