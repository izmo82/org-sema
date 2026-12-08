// Sürüklenen kartın kopyası (dünya katmanında, kameranın içinde). Konum/ölçek Motion değerleri; kaldırma büyümesi ve
// gölge CSS (.is-lifted, @starting-style ile yayla girer), eğim --tilt CSSOM ile (satır içi stil özniteliği yok).
// Bırakınca .is-settling: büyüme ve eğim söner, gölge --shadow-1'e iner.
import { motion, type MotionValue } from 'motion/react';
import { useEffect, useLayoutEffect, useRef } from 'react';
import type { DragOverlayState } from './useChartDrag.ts';

export function DragCard({ overlay, mv }: {
  overlay: DragOverlayState;
  mv: { x: MotionValue<number>; y: MotionValue<number>; k: MotionValue<number>; o: MotionValue<number>; tilt: MotionValue<number> };
}) {
  const inner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    if (overlay.clone) el.replaceChildren(overlay.clone);
    el.style.transformOrigin = `${overlay.grab.x}px ${overlay.grab.y}px`;
  }, [overlay.clone, overlay.grab]);
  useEffect(() => {
    const write = (v: number) => inner.current?.style.setProperty('--tilt', `${v.toFixed(3)}deg`);
    write(mv.tilt.get());
    return mv.tilt.on('change', write);
  }, [mv.tilt]);
  return (
    <motion.div className="drag-card" aria-hidden="true" style={{ x: mv.x, y: mv.y, scale: mv.k, opacity: mv.o, originX: 0, originY: 0 }}>
      <div ref={inner} className={`drag-card__inner drag-card__inner--${overlay.kind} ${overlay.phase === 'lifted' ? 'is-lifted' : 'is-settling'}`} />
    </motion.div>
  );
}
