// Bildirimler: sağ altta yığın; bilgi/başarı kibar (polite), hata kesin (assertive) duyurulur. Üzerine gelince süre durur.
// İleti metni çağıran tarafından tr.ts'ten verilir; maaş/maliyet değeri bildirime yazılmaz.
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../i18n/tr.ts';
import { springs } from '../motion.ts';
import { Icon, type IconName } from './Icon.tsx';

export type ToastTone = 'info' | 'success' | 'error';

interface ToastItem {
  id: number;
  tone: ToastTone;
  message: string;
}

interface ToastApi {
  show(message: string, tone?: ToastTone): void;
}

const ToastContext = createContext<ToastApi>({ show: () => {} });

const DURATION: Record<ToastTone, number> = { info: 5000, success: 4000, error: 9000 };
const ICON: Record<ToastTone, IconName> = { info: 'info', success: 'check', error: 'alert' };
const MAX = 4;

/** Kalıcı kutu (showModal) açılınca ve kapanınca yayılan olay (Dialog.tsx); ayrıntıda kutu ve açık mı. */
export const TOP_LAYER_EVENT = 'app:top-layer';
export interface TopLayerDetail { dialog: HTMLDialogElement; open: boolean }

/** Kalıcı kutu açıkken bildirim yığını ile kutu arasındaki boşluk (px). */
const RESERVE_GAP = 8;
const RESERVE_VAR = '--toast-reserve';

/**
 * Bildirim yığını üst katmanda (popover="manual"): kalıcı iletişim kutusu da üst katmanda olduğundan z-index yetmez;
 * yeni bildirimde ve yeni kutu açılınca yığın yeniden gösterilerek en üste alınır (Task 17 fix round 2 Z7). Popover
 * API'si yoksa eskisi gibi sabit konum + z-index. Yığının içinde odak varsa (ör. × düğmesi) odak yerinde kalır
 * (fix round 3 Z12).
 */
export function raise(el: HTMLElement | null, doc: Pick<Document, 'activeElement'> = document) {
  // Yığının bağlı olduğu kutu aynı işlemede sökülmüş olabilir (ör. onaylayınca senaryo görünümü kapanır): kopuk öğe
  // gösterilemez; yığın sayfaya döndüğünde ([host] etkisi) gösterilir.
  if (!el || typeof el.showPopover !== 'function' || !el.isConnected) return;
  const active = doc.activeElement as HTMLElement | null;
  if (el.matches(':popover-open')) el.hidePopover();
  el.showPopover();
  if (active && doc.activeElement !== active && el.contains(active)) active.focus({ preventScroll: true });
}
function lower(el: HTMLElement | null) {
  if (el && el.isConnected && typeof el.hidePopover === 'function' && el.matches(':popover-open')) el.hidePopover();
}

/**
 * Bildirim yığınının bağlı olduğu kalıcı kutu (fix round 3 N1). Kalıcı kutu açıkken sayfanın geri kalanı etkisizdir
 * (inert): yığın sayfada kalırsa × çalışmaz, dokunuş alttaki düğmeye ya da perdeye geçer. Bu yüzden yığın en üstteki
 * açık kalıcı kutunun içine taşınır (portal; üst katmanda kalır, konumu değişmez) ve kutu yığının kapladığı alttaki
 * şeridi boş bırakır (`--toast-reserve`, components.css .dialog). Liste olaydan değil DOM'dan kurulur: bağlı ve açık
 * olanlar kalır (StrictMode'un çift etkisi kutuyu yanlışlıkla düşürmez).
 */
export function topDialog(stack: HTMLDialogElement[], detail?: TopLayerDetail): { stack: HTMLDialogElement[]; host: HTMLDialogElement | null } {
  const next = stack.filter((d) => d.isConnected && d.open);
  if (detail?.open && detail.dialog.isConnected && detail.dialog.open && !next.includes(detail.dialog)) next.push(detail.dialog);
  return { stack: next, host: next.at(-1) ?? null };
}
const canPopover = typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function';

function ToastView({ item, onDone }: { item: ToastItem; onDone: (id: number) => void }) {
  const reduce = useReducedMotion();
  const timer = useRef<number | undefined>(undefined);
  const start = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => onDone(item.id), DURATION[item.tone]);
  }, [item, onDone]);
  useEffect(() => {
    start();
    return () => window.clearTimeout(timer.current);
  }, [start]);

  return (
    <motion.li
      layout={!reduce}
      className={`toast toast--${item.tone}`}
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduce ? { opacity: 0, transition: { duration: 0.08 } } : { opacity: 0, x: 24, transition: { duration: 0.16 } }}
      transition={reduce ? { duration: 0.12 } : springs.snappy}
      onPointerEnter={() => window.clearTimeout(timer.current)}
      onPointerLeave={start}
    >
      <Icon name={ICON[item.tone]} className="toast__icon" />
      <p className="toast__text">{item.message}</p>
      <button type="button" className="icon-button icon-button--sm" onClick={() => onDone(item.id)} aria-label={t('action.dismiss')}>
        <Icon name="close" size={16} />
      </button>
    </motion.li>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  // Ekran okuyucu duyurusu sürekli var olan canlı bölgelerden yapılır (sonradan eklenen öğe güvenilir okunmaz).
  const [polite, setPolite] = useState('');
  const [assertive, setAssertive] = useState('');
  const seq = useRef(0);
  const layer = useRef<HTMLElement>(null);
  const itemsRef = useRef(items);
  useEffect(() => { itemsRef.current = items; }, [items]);
  const shown = items.length > 0;
  const newest = items.at(-1)?.id;
  const dialogs = useRef<HTMLDialogElement[]>([]);
  const [host, setHost] = useState<HTMLDialogElement | null>(null);
  // yeni bildirimde ve yığın başka kutuya taşınınca en üste; son bildirim çıkış yayını bitirince katman kapanır
  useLayoutEffect(() => { if (newest !== undefined) raise(layer.current); }, [newest, host]);
  useEffect(() => {
    const up = (e: Event) => {
      const r = topDialog(dialogs.current, (e as CustomEvent<TopLayerDetail | undefined>).detail);
      dialogs.current = r.stack;
      if (canPopover) setHost(r.host);
      if (layer.current?.matches(':popover-open')) raise(layer.current);
    };
    document.addEventListener(TOP_LAYER_EVENT, up);
    return () => document.removeEventListener(TOP_LAYER_EVENT, up);
  }, []);
  // Kutunun boş bırakacağı alt şerit: yığının üst kenarından ekranın altına (+ boşluk). Yığın kapanınca kaldırılır.
  useLayoutEffect(() => {
    const el = layer.current;
    if (!el || !shown) return;
    const root = document.documentElement;
    const set = () => {
      const r = el.getBoundingClientRect();
      if (r.height > 0) root.style.setProperty(RESERVE_VAR, `${Math.ceil(window.innerHeight - r.top + RESERVE_GAP)}px`);
    };
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    window.addEventListener('resize', set);
    return () => { ro.disconnect(); window.removeEventListener('resize', set); };
  }, [shown, host]);
  // Yığın başka kutuya taşınınca (portal yeniden kurulur) çıkış yayı yarıda kalır ve onExitComplete gelmez: yığın boşsa
  // pay burada kaldırılır, katman kapanır (F-T1). Aksi hâlde sonraki kutular gereksiz kısa kalırdı.
  const shownRef = useRef(shown);
  shownRef.current = shown;
  useLayoutEffect(() => {
    if (shownRef.current) return;
    lower(layer.current);
    document.documentElement.style.removeProperty(RESERVE_VAR);
  }, [host]);
  useEffect(() => () => { document.documentElement.style.removeProperty(RESERVE_VAR); }, []);
  const remove = useCallback((id: number) => setItems((xs) => xs.filter((x) => x.id !== id)), []);
  const api = useMemo<ToastApi>(() => ({
    show(message, tone = 'info') {
      seq.current += 1;
      const item = { id: seq.current, tone, message };
      setItems((xs) => [...xs.slice(-(MAX - 1)), item]);
      if (tone === 'error') setAssertive(message); else setPolite(message);
    },
  }), []);

  const stack = (
    <section ref={layer} className="toasts" aria-label={t('toast.region')} popover="manual">
      <ol className="toasts__list" aria-hidden={!shown}>
        <AnimatePresence
          initial={false}
          onExitComplete={() => {
            if (itemsRef.current.length) return;
            lower(layer.current);
            document.documentElement.style.removeProperty(RESERVE_VAR);
          }}
        >
          {items.map((item) => <ToastView key={item.id} item={item} onDone={remove} />)}
        </AnimatePresence>
      </ol>
    </section>
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="sr-only" aria-live="polite" aria-atomic="true">{polite}</div>
      <div className="sr-only" aria-live="assertive" aria-atomic="true">{assertive}</div>
      {host ? createPortal(stack, host) : stack}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  return useContext(ToastContext);
}
