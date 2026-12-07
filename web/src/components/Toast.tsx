// Bildirimler: sağ altta yığın; bilgi/başarı kibar (polite), hata kesin (assertive) duyurulur. Üzerine gelince süre durur.
// İleti metni çağıran tarafından tr.ts'ten verilir; maaş/maliyet değeri bildirime yazılmaz.
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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
  const remove = useCallback((id: number) => setItems((xs) => xs.filter((x) => x.id !== id)), []);
  const api = useMemo<ToastApi>(() => ({
    show(message, tone = 'info') {
      seq.current += 1;
      const item = { id: seq.current, tone, message };
      setItems((xs) => [...xs.slice(-(MAX - 1)), item]);
      if (tone === 'error') setAssertive(message); else setPolite(message);
    },
  }), []);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="sr-only" aria-live="polite" aria-atomic="true">{polite}</div>
      <div className="sr-only" aria-live="assertive" aria-atomic="true">{assertive}</div>
      <section className="toasts" aria-label={t('toast.region')}>
        <ol className="toasts__list" aria-hidden={items.length === 0}>
          <AnimatePresence initial={false}>
            {items.map((item) => <ToastView key={item.id} item={item} onDone={remove} />)}
          </AnimatePresence>
        </ol>
      </section>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  return useContext(ToastContext);
}
