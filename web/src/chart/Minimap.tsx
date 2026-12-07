// Mini harita: şemanın küçük çizimi ve görünür alan çerçevesi. Çerçeve sürüklenir; boş yere basınca kamera oraya
// ortalanır. Klavye kullanıcısı aynı işi ok tuşları ve "ekrana sığdır" ile yapar; bu yüzden ekran okuyucudan gizli.
import { motion, useTransform, type MotionValue } from 'motion/react';
import { memo, useRef } from 'react';
import type { DeptTone } from '../components/Avatar.tsx';
import type { ChartLayout } from './layout.ts';
import type { Point, Size } from './viewport.ts';

const MW = 208;
const MH_MIN = 56;
const MH_MAX = 136;

export function minimapBox(bounds: Size): { w: number; h: number; m: number; ox: number; oy: number } {
  const bw = Math.max(1, bounds.w);
  const bh = Math.max(1, bounds.h);
  const h = Math.min(MH_MAX, Math.max(MH_MIN, (bh * MW) / bw));
  const m = Math.min(MW / bw, h / bh);
  return { w: MW, h, m, ox: (MW - bw * m) / 2, oy: (h - bh * m) / 2 };
}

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
  const fx = useTransform([x, scale], ([vx, s]: number[]) => -vx! / s!);
  const fy = useTransform([y, scale], ([vy, s]: number[]) => -vy! / s!);
  const fw = useTransform(scale, (s) => sizeRef.current.w / s);
  const fh = useTransform(scale, (s) => sizeRef.current.h / s);

  const world = (e: { clientX: number; clientY: number }): Point => {
    const r = svg.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left - box.ox) / box.m, y: (e.clientY - r.top - box.oy) / box.m };
  };
  const frameCenter = (): Point => ({ x: fx.get() + fw.get() / 2, y: fy.get() + fh.get() / 2 });

  return (
    <div className="minimap" aria-hidden="true">
      <svg
        ref={svg}
        width={box.w}
        height={box.h}
        viewBox={`${-box.ox / box.m} ${-box.oy / box.m} ${box.w / box.m} ${box.h / box.m}`}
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
        <motion.rect className="minimap__frame" x={fx} y={fy} width={fw} height={fh} />
      </svg>
    </div>
  );
}
