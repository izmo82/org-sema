// Yoğun veri ilkelleri (Task 12–15 kullanır; stiller styles/data.css, belge docs/DESIGN.md "Yoğun veri ilkelleri").
// Metin çağırandan gelir (tr.ts); bileşen kendi metnini yalnız t() ile üretir.
import { useId, type ReactNode, type SelectHTMLAttributes, type InputHTMLAttributes } from 'react';
import { t } from '../i18n/tr.ts';
import { Icon } from './Icon.tsx';
import { ariaSort, nextSort, type SortDir, type SortState } from './sort.ts';

/** Sıralanabilir tablo başlığı: <th aria-sort> içinde düğme. Sayısal sütunda align="end" ve first="desc". */
export function SortHeader({ label, sortKey, sort, onSort, align = 'start', first = 'asc' }: {
  label: string; sortKey: string; sort: SortState | null; onSort: (s: SortState) => void;
  align?: 'start' | 'end'; first?: SortDir;
}) {
  const state = ariaSort(sort, sortKey);
  const icon = state === 'ascending' ? 'sortAsc' : state === 'descending' ? 'sortDesc' : 'sort';
  return (
    <th scope="col" aria-sort={state} className={align === 'end' ? 'num' : undefined}>
      <button type="button" className="sort-button" onClick={() => onSort(nextSort(sort, sortKey, first))}>
        {label}
        <Icon name={icon} size={16} className="sort-button__icon" />
      </button>
    </th>
  );
}

/** Departman etiketi: .tag.tone-N (renk yanında her zaman ad). */
export function Tag({ tone, children }: { tone?: number; children: ReactNode }) {
  return <span className={tone ? `tag tone-${tone}` : 'tag'}>{children}</span>;
}

/** Yerel <select>; ok ikonu CSS arka plan resmi değil (CSP: data: URI yok), ayrı öğe. */
export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className={className ? `select ${className}` : 'select'}>
      <select {...rest}>{children}</select>
      <Icon name="chevronDown" size={16} className="select__icon" />
    </span>
  );
}

/** Onay kutusu: etiket tıklanabilir, en az 40 px dokunma alanı. */
export function Checkbox({ label, ...rest }: { label: ReactNode } & Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  return (
    <label className="check">
      <input type="checkbox" {...rest} />
      <span>{label}</span>
    </label>
  );
}

/** Anahtar: role="switch" olan onay kutusu (durum ekran okuyucuya açık/kapalı okunur). */
export function Switch({ label, ...rest }: { label: ReactNode } & Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'role'>) {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" {...rest} />
      <span>{label}</span>
    </label>
  );
}

/**
 * Boş durum: sıfır kayıt (ör. "Henüz kişi yok") ya da az kayıtlı ekranın altında yönlendirme (compact; ör. 5–10 kişi).
 */
export function Empty({ title, children, action, compact }: {
  title: string; children?: ReactNode; action?: ReactNode; compact?: boolean;
}) {
  return (
    <div className={compact ? 'empty empty--compact' : 'empty'}>
      <p className="empty__title">{title}</p>
      {children && <div className="empty__body">{children}</div>}
      {action && <div className="empty__action">{action}</div>}
    </div>
  );
}

/** Yükleniyor iskeleti: görsel çubuklar aria-hidden, ekran okuyucuya tek "Yükleniyor…". */
export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="skeleton" role="status">
      {Array.from({ length: rows }, (_, i) => <span key={i} className="skeleton__bar" aria-hidden="true" />)}
      <span className="sr-only">{t('app.loading')}</span>
    </div>
  );
}

/**
 * Yan panel (ayrıntı/düzenleme): yapışkan başlık ve eylem satırı, iletişim kutusuyla aynı düzen. ≥1280 px'te
 * içeriği iter (.with-panel ızgarası), daha darda üstüne açılır.
 */
export function Panel({ title, onClose, actions, children }: {
  title: string; onClose: () => void; actions?: ReactNode; children: ReactNode;
}) {
  const id = useId();
  return (
    <aside className="panel" aria-labelledby={id}>
      <header className="panel__head">
        <h2 className="panel__title" id={id}>{title}</h2>
        <button type="button" className="icon-button" onClick={onClose} aria-label={t('action.close')}>
          <Icon name="close" size={18} />
        </button>
      </header>
      <div className="panel__body">{children}</div>
      {actions && <footer className="panel__actions">{actions}</footer>}
    </aside>
  );
}
