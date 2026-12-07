// Mini harita: şemanın küçük çizimi ve görünür alan çerçevesi. Çerçeve sürüklenir; boş yere basınca kamera oraya
// ortalanır. Klavye kullanıcısı aynı işi ok tuşları ve "ekrana sığdır" ile yapar; bu yüzden ekran okuyucudan gizli.
import { motion, useTransform, type MotionValue } from 'motion/react';
import { memo, useRef } from 'react';
import type { DeptTone } from '../components/Avatar.tsx';
import type { ChartLayout } from './layout.ts';
import { clampFrame, minimapBox } from './minimapGeom.ts';
import type { Point, Size } from './viewport.ts';

export { minimapBox };
/** Çerçeve çizgisi kutu kenarında yarıya kesilmesin: içerik çevresinde bu kadar piksel boşluk. */
const EDGE_PX = 2;

const Shapes = memo(function Shapes({ layout, tones, deptOf }: {
  layout: ChartLayout;
  tones: ReadonlyMap<string, DeptTone>;
  deptOf: (nodeId: string) => string | null;
}) {
  return (
    <g>
      {layout.nodes.map((n) => {
        const dep = deptOf(n.id);
        const tone = dep ? tones.get(dep) : undefined;
        return (
          <rect
            key={n.id}
            x={n.x}
            y={n.y}
            width={n.w}
            height={n.h}
            className={['minimap__node', `minimap__node--${n.kind}`, tone ? `tone-${tone}` : '', n.dimmed ? 'is-dimmed' : ''].filter(Boolean).join(' ')}
          />
        );
      })}
    </g>
  );
});

export function Minimap({ layout, x, y, scale, size, tones, deptOf, onCenter }: {
  layout: ChartLayout;
  x: MotionValue<number>;
  y: MotionValue<number>;
  scale: MotionValue<number>;
  size: Size;
  tones: ReadonlyMap<string, DeptTone>;
  deptOf: (nodeId: string) => string | null;
  /** Dünya noktasını ekranın ortasına getir. */
  onCenter: (p: Point) => void;
}) {
  const box = minimapBox(layout.bounds);
  const svg = useRef<SVGSVGElement>(null);
  const grab = useRef<Point | null>(null);
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const boundsRef = useRef(layout.bounds);
  boundsRef.current = layout.bounds;
  // ham görünür alan (dünya) ve kutuya çizilen, şema sınırına kesilmiş hâli
  const fx = useTransform([x, scale], ([vx, s]: number[]) => -vx! / s!);
  const fy = useTransform([y, scale], ([vy, s]: number[]) => -vy! / s!);
  const fw = useTransform(scale, (s) => sizeRef.current.w / s);
  const fh = useTransform(scale, (s) => sizeRef.current.h / s);
  const frame = () => clampFrame({ x: fx.get(), y: fy.get(), w: fw.get(), h: fh.get() }, boundsRef.current);
  const cx = useTransform([fx, fy, fw, fh], () => frame().x);
  const cy = useTransform([fx, fy, fw, fh], () => frame().y);
  const cw = useTransform([fx, fy, fw, fh], () => frame().w);
  const ch = useTransform([fx, fy, fw, fh], () => frame().h);
  const pad = EDGE_PX / box.m;

  const world = (e: { clientX: number; clientY: number }): Point => {
    const r = svg.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left - EDGE_PX - box.ox) / box.m, y: (e.clientY - r.top - EDGE_PX - box.oy) / box.m };
  };
  const frameCenter = (): Point => ({ x: fx.get() + fw.get() / 2, y: fy.get() + fh.get() / 2 });

  return (
    <div className="minimap" aria-hidden="true">
      <svg
        ref={svg}
        width={box.w + 2 * EDGE_PX}
        height={box.h + 2 * EDGE_PX}
        viewBox={`${-box.ox / box.m - pad} ${-box.oy / box.m - pad} ${box.w / box.m + 2 * pad} ${box.h / box.m + 2 * pad}`}
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const p = world(e);
          const inFrame = p.x >= fx.get() && p.x <= fx.get() + fw.get() && p.y >= fy.get() && p.y <= fy.get() + fh.get();
          const c = frameCenter();
          grab.current = inFrame ? { x: p.x - c.x, y: p.y - c.y } : { x: 0, y: 0 };
          if (!inFrame) onCenter(p);
        }}
        onPointerMove={(e) => {
          if (!grab.current) return;
          const p = world(e);
          onCenter({ x: p.x - grab.current.x, y: p.y - grab.current.y });
        }}
        onPointerUp={() => { grab.current = null; }}
        onPointerCancel={() => { grab.current = null; }}
      >
        <Shapes layout={layout} tones={tones} deptOf={deptOf} />
        <motion.rect className="minimap__frame" x={cx} y={cy} width={cw} height={ch} />
      </svg>
    </div>
  );
}
