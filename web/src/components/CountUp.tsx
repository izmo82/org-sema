// Değişen sayı yayla sayarak yeni değerine akar (spec §10: "maliyet rakamları sayarak değişir").
// Ekran okuyucu yalnız son değeri okur; ara kareler aria-hidden. Azaltılmış harekette anlık.
// Yay ham değeri (kuruş) değil 0 → 1 ilerlemeyi sürer: süre tutarın büyüklüğünden bağımsız (~700 ms; ham kuruşu
// yaylamak milyonlarca liralık farkta son basamakları ~2 sn oynatıyordu). Bitince tam değer yazılır.
import { animate, useReducedMotion } from 'motion/react';
import { useLayoutEffect, useRef } from 'react';
import { springs } from '../motion.ts';

/** İlerleme yayı: springs.count (aşmasız), 0,001'de durur. */
export const COUNT_TRANSITION = { ...springs.count, restDelta: 0.001 } as const;

/** İlerleme `p` (0 → 1) için ekrandaki tamsayı değer. */
export const countFrame = (from: number, to: number, p: number) => (p >= 1 ? to : Math.round(from + (to - from) * p));

export function CountUp({ value, format, className, from: initial }: {
  /** Tamsayı (ör. kuruş). Ara değerler tamsayıya yuvarlanır. */
  value: number;
  format: (n: number) => string;
  className?: string;
  /** İlk çizimde bu değerden sayarak açılır (ör. dağıtım sonucu 0'dan); verilmezse ilk değer anında yazılır. */
  from?: number;
}) {
  const reduce = useReducedMotion();
  const visual = useRef<HTMLSpanElement>(null);
  /** Ekranda o an görünen değer: yarıda kesilen animasyon buradan devam eder. */
  const shown = useRef<number | null>(initial ?? null);

  useLayoutEffect(() => {
    const el = visual.current;
    if (!el) return;
    const from = shown.current;
    const draw = (n: number) => {
      shown.current = n;
      el.textContent = format(n);
    };
    if (from === null || from === value || reduce || !Number.isFinite(from) || !Number.isFinite(value)) {
      draw(value);
      return;
    }
    draw(from);
    const controls = animate(0, 1, {
      ...COUNT_TRANSITION,
      onUpdate: (p) => draw(countFrame(from, value, p)),
      onComplete: () => draw(value),
    });
    return () => controls.stop();
  }, [value, format, reduce]);

  const final = format(value);
  return (
    <span className={className ? `count-up ${className}` : 'count-up'}>
      <span ref={visual} aria-hidden="true" />
      <span className="sr-only">{final}</span>
    </span>
  );
}
