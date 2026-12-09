// Yoğun veri ilkelleri (Task 12–15 kullanır; stiller styles/data.css, belge docs/DESIGN.md "Yoğun veri ilkelleri").
// Metin çağırandan gelir (tr.ts); bileşen kendi metnini yalnız t() ile üretir.
import { Fragment, useId, useLayoutEffect, useRef, useState, type ReactNode, type SelectHTMLAttributes, type InputHTMLAttributes } from 'react';
import { dayInputTR, parseDayTR } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { Icon } from './Icon.tsx';
import { createPanelFocus } from './panelFocus.ts';
import { ariaSort, nextSort, type SortDir, type SortState } from './sort.ts';

/** Sıralanabilir tablo başlığı: <th aria-sort> içinde düğme. Sayısal sütunda align="end" ve first="desc". */
export function SortHeader({ label, sortKey, sort, onSort, align = 'start', first = 'asc', className }: {
  label: string; sortKey: string; sort: SortState | null; onSort: (s: SortState) => void;
  align?: 'start' | 'end'; first?: SortDir;
  /** Ek sınıf (ör. sütun grubunu düzenden seçmek için); verilmezse önceki çıktı birebir aynı. */
  className?: string;
}) {
  const state = ariaSort(sort, sortKey);
  const icon = state === 'ascending' ? 'sortAsc' : state === 'descending' ? 'sortDesc' : 'sort';
  const cls = [align === 'end' ? 'num' : '', className ?? ''].filter(Boolean).join(' ') || undefined;
  return (
    <th scope="col" role="columnheader" aria-sort={state} className={cls}>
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
 * Türkçe tarih alanı (gg.aa.yyyy). Tarayıcının yerel tarih kutusu işletim sistemi diline göre ABD sırası gösterebildiği
 * için metin alanı: değer ISO gün olarak gelir/gider; yazılan metin geçersizken üst bileşene '' gider (doğrulama hatası
 * gösterilir) ama alanın metni korunur.
 */
export function DayInput({ value, onChange, ...rest }: {
  value: string; onChange: (iso: string) => void;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'>) {
  const [text, setText] = useState(() => dayInputTR(value));
  const [seen, setSeen] = useState(value);
  // dışarıdan gelen değişiklik (ör. form sıfırlama) metni günceller; kendi yazdığımız değer metni ezmez
  if (value !== seen) {
    setSeen(value);
    if (value !== (parseDayTR(text) ?? '')) setText(dayInputTR(value));
  }
  return (
    <input
      {...rest}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      placeholder={t('fmt.dayPlaceholder')}
      className={rest.className ?? 'input'}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const iso = parseDayTR(e.target.value) ?? '';
        setSeen(iso);
        onChange(iso);
      }}
    />
  );
}

/**
 * Tablo taşıyıcısı. ≤1024 px'te yatay kayar: ilk (ad) sütunu sola yapışır, kaydırılacak içerik varken kenarda gölge
 * görünür (data-more-start / data-more-end). Taşma varken bölge klavyeyle odaklanıp ok tuşlarıyla kaydırılabilir.
 * Daha genişte taşmaz; başlık satırı sayfaya yapışır. `stickyEnd`: son (eylem) sütunu tablette (721–1024) sağa yapışır;
 * kenar gölgesi bu sütunun sol kenarına düşer, düğmeleri kesmez (telefonda sütun kayar, sona kaydırarak erişilir).
 */
export function TableWrap({ label, stickyEnd = false, children }: { label: string; stickyEnd?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: false, end: false });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const update = () => {
      const max = el.scrollWidth - el.clientWidth;
      const start = el.scrollLeft > 1;
      const end = max - el.scrollLeft > 1;
      setEdge((p) => (p.start === start && p.end === end ? p : { start, end }));
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => {
      el.removeEventListener('scroll', update);
      ro.disconnect();
    };
  }, []);
  const scrolls = edge.start || edge.end;
  return (
    <div className={stickyEnd ? 'table-scroll table-scroll--sticky-end' : 'table-scroll'} data-more-start={edge.start ? '' : undefined} data-more-end={edge.end ? '' : undefined}>
      <div
        ref={ref}
        className="table-wrap"
        role={scrolls ? 'region' : undefined}
        aria-label={scrolls ? label : undefined}
        tabIndex={scrolls ? 0 : undefined}
      >
        {children}
      </div>
    </div>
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

/** Panelin içeriğin üstüne açıldığı genişlik (data.css ile aynı kırılma). */
const PANEL_OVERLAY_MQ = '(max-width: 1279px)';
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Yan panel (ayrıntı/düzenleme): yapışkan başlık ve eylem satırı, iletişim kutusuyla aynı düzen. ≥1280 px'te
 * içeriği iter (.with-panel ızgarası), daha darda üstüne açılır. Üstüne açıkken odak panele geçer, Esc kapatır ve
 * kapanınca odak açan öğeye döner (odak kuralları panelFocus.ts'te, testli).
 */
export function Panel({ title, onClose, actions, children, className }: {
  title: string; onClose: () => void; actions?: ReactNode; children: ReactNode; className?: string;
}) {
  const id = useId();
  const ref = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const focusRef = useRef<ReturnType<typeof createPanelFocus<HTMLElement>> | null>(null);
  if (focusRef.current === null) {
    focusRef.current = createPanelFocus<HTMLElement>({
      isOverlay: () => typeof window !== 'undefined' && window.matchMedia(PANEL_OVERLAY_MQ).matches,
      activeElement: () => (document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null),
      inPanel: (el) => ref.current?.contains(el) ?? false,
      focusPanel: () => {
        const panel = ref.current;
        if (!panel) return;
        const body = panel.querySelector<HTMLElement>('.panel__body');
        const first = body?.querySelector<HTMLElement>(FOCUSABLE) ?? panel.querySelector<HTMLElement>(FOCUSABLE);
        (first ?? panel).focus({ preventScroll: true });
      },
      restore: (el) => el.focus({ preventScroll: true }),
      isConnected: (el) => el.isConnected,
    });
  }

  // Yerleşim etkisi: kapanırken temizlik, panel DOM'dan çıkmadan çalışır (odak hâlâ paneldeyken ölçülür).
  useLayoutEffect(() => {
    const f = focusRef.current!;
    f.opened();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('dialog[open]')) return; // açık iletişim kutusu Esc'i kendi alır
      if (f.escape()) {
        e.preventDefault();
        closeRef.current();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      f.closed();
    };
  }, []);

  return (
    <aside ref={ref} className={className ? `panel ${className}` : 'panel'} aria-labelledby={id} tabIndex={-1}>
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

/** Uzun metin (e-posta içeren denetim özeti): yalnız "@" önünde ve "." sonrasında satır kırılabilir, kelime ortasında değil. */
export function BreakText({ text }: { text: string }) {
  const parts = text.split(/(?=@)|(?<=\.)(?=\S)/);
  return <>{parts.map((p, i) => (i === 0 ? p : <Fragment key={i}><wbr />{p}</Fragment>))}</>;
}

/** E-posta metni: dar sütunda "@" işaretinden sonra satır kırılabilir (adres ortasından bölünmez). */
export function EmailText({ email }: { email: string }) {
  const at = email.indexOf('@');
  if (at < 0) return <>{email}</>;
  return <>{email.slice(0, at)}<wbr />{email.slice(at)}</>;
}
