// Kalıcı iletişim kutusu: yerel <dialog> + showModal (odak hapsi, Esc, üst katman tarayıcıdan).
// Yalnız kesinti ya da korunan odak gerektiren işler için (onay, geri alınamaz işlem).
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { t } from '../i18n/tr.ts';
import { Icon } from './Icon.tsx';
import { quietFocus } from './quietFocus.ts';
import { TOP_LAYER_EVENT, type TopLayerDetail } from './Toast.tsx';

/** Bildirim katmanına kutunun açıldığını/kapandığını bildirir (Toast.tsx: yığın en üstteki açık kutunun içine taşınır). */
function announce(dialog: HTMLDialogElement, open: boolean): void {
  document.dispatchEvent(new CustomEvent<TopLayerDetail>(TOP_LAYER_EVENT, { detail: { dialog, open } }));
}

export function Dialog({ open, onClose, title, children, actions, size = 'md' }: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** Alt düğme satırı; birincil eylem en sağda. */
  actions?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) { d.showModal(); announce(d, true); }
    // kapanınca tarayıcı odağı açan öğeye döndürür: bu kod odağıdır, bilgi kartı açmaz (quietFocus.ts)
    if (!open && d.open) { quietFocus().quiet(); d.close(); announce(d, false); }
  }, [open]);
  // açıkken sökülürse (sayfa değişimi) bildirim yığını kutudan çıkar
  useEffect(() => {
    const d = ref.current;
    return () => { if (d) announce(d, false); };
  }, []);

  return (
    <dialog
      ref={ref}
      className={`dialog dialog--${size}`}
      aria-labelledby={titleId}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="dialog__frame">
        <header className="dialog__head">
          <h2 id={titleId} className="dialog__title">{title}</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label={t('action.close')}>
            <Icon name="close" />
          </button>
        </header>
        <div className="dialog__body">{children}</div>
        {actions && <footer className="dialog__actions">{actions}</footer>}
      </div>
    </dialog>
  );
}
