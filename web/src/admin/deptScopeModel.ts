// Kullanıcının departman yetkisi (docs/superpowers/specs/2026-12-11-departman-yetkisi-design.md): tüm departmanlar ya da
// seçili departmanlar (tek ya da birden çok). Yalnız `user` rolünde uygulanır; yönetici her zaman tümünü görür.
import { t } from '../i18n/tr.ts';
import type { Role } from '../session.tsx';

export type Departments = 'all' | string[];
export interface DeptOption { id: string; name: string }

const collator = new Intl.Collator('tr');

/** Departmanlar sütunu ve özetler: rol + kapsam → tek satır metin. Artık olmayan departman atlanır. */
export function deptLabel(role: Role, deps: Departments, options: readonly DeptOption[]): string {
  if (role === 'admin') return t('users.deps.admin');
  if (deps === 'all') return t('users.deps.all');
  const names = options.filter((o) => deps.includes(o.id)).map((o) => o.name).sort(collator.compare);
  return names.length === 0 ? t('users.deps.none') : names.join(', ');
}

/** Düzenleyici durumu → sunucuya gidecek değer; seçili kipte hiç departman yoksa null (gönderilemez). */
export function toDepartments(mode: 'all' | 'some', selected: readonly string[]): Departments | null {
  if (mode === 'all') return 'all';
  return selected.length > 0 ? [...selected] : null;
}

/** Kayıtlı kapsamdan düzenleyici başlangıcı (artık olmayan departmanlar seçimden düşer). */
export function fromDepartments(deps: Departments, options: readonly DeptOption[]): { mode: 'all' | 'some'; selected: string[] } {
  if (deps === 'all') return { mode: 'all', selected: [] };
  return { mode: 'some', selected: options.filter((o) => deps.includes(o.id)).map((o) => o.id) };
}

export const sortedOptions = (options: readonly DeptOption[]): DeptOption[] => [...options].sort((a, b) => collator.compare(a.name, b.name));
