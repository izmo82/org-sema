// Değişen sayı yayla sayarak yeni değerine akar (spec §10: "maliyet rakamları sayarak değişir").
// Ekran okuyucu yalnız son değeri okur; ara kareler aria-hidden. Azaltılmış harekette anlık.
import { animate, useReducedMotion } from 'motion/react';
import { useLayoutEffect, useRef } from 'react';
import { springs } from '../motion.ts';

export function CountUp({ value, format, className }: {
  /** Tamsayı (ör. kuruş). Ara değerler tamsayıya yuvarlanır. */
  value: number;
  format: (n: number) => string;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const visual = useRef<HTMLSpanElement>(null);
  /** Ekranda o an görünen değer: yarıda kesilen animasyon buradan devam eder. */
  const shown = useRef<number | null>(null);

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
    const controls = animate(from, value, {
      ...springs.count,
      restDelta: 0.5,
      onUpdate: (v) => draw(Math.round(v)),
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
