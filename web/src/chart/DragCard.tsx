// Sürüklenen kartın kopyası (dünya katmanında, kameranın içinde). Konum/ölçek Motion değerleri; işaretçiye göre kayma
// (ox/oy) konuma eklenir. Kaldırma büyümesi ve gölge CSS (.is-lifted, @starting-style ile yayla girer), eğim --tilt
// CSSOM ile (satır içi stil özniteliği yok). Bırakınca .is-settling: büyüme ve eğim söner, gölge --shadow-1'e iner.
// Kopyanın üstündeki etiket (iniş yeri ya da reddeden kartın adı + neden), geçersiz durumu ve kopyanın hedefe göre yanı
// (data-side: solda etiket sağ kenarla hizalı) useChartDrag DOM'a yazar
// (data-over, .drag-card__chip-text); etiket ekranda sabit boyutta kalsın diye --chip-scale = 1 / (kamera × kart ölçeği).
import { motion, useTransform } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { Icon } from '../components/Icon.tsx';
import type { DragMV, DragOverlayState } from './useChartDrag.ts';

export function DragCard({ overlay, mv, cardRef }: {
  overlay: DragOverlayState;
  mv: DragMV;
  cardRef: RefObject<HTMLDivElement | null>;
}) {
  const inner = useRef<HTMLDivElement>(null);
  // parmağı izleyen yer (sığdırma kaymasıyla) ile üzerinde durulan kartın yanındaki yer arasında sw oranında geçiş
  const x = useTransform(() => { const f = mv.x.get() + mv.ox.get() + mv.cx.get(); return f + (mv.sx.get() - f) * mv.sw.get(); });
  const y = useTransform(() => { const f = mv.y.get() + mv.oy.get() + mv.cy.get(); return f + (mv.sy.get() - f) * mv.sw.get(); });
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
  useEffect(() => {
    const write = (k: number) => cardRef.current?.style.setProperty('--chip-scale', (1 / Math.max(0.05, overlay.cam * k)).toFixed(4));
    write(mv.k.get());
    return mv.k.on('change', write);
  }, [mv.k, overlay.cam, cardRef]);
  return (
    <motion.div ref={cardRef} className="drag-card" aria-hidden="true" style={{ x, y, scale: mv.k, opacity: mv.o, originX: 0, originY: 0 }}>
      <div className="drag-card__chip">
        <Icon name="arrowRight" size={14} className="drag-card__chip-icon drag-card__chip-icon--valid" />
        <Icon name="close" size={14} className="drag-card__chip-icon drag-card__chip-icon--invalid" />
        <span className="drag-card__chip-text" />
      </div>
      <div ref={inner} className={`drag-card__inner drag-card__inner--${overlay.kind} ${overlay.phase === 'lifted' ? 'is-lifted' : 'is-settling'}`} />
    </motion.div>
  );
}
