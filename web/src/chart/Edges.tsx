// Bağlantı çizgileri: her yolun uçları düğümlerin aynı Motion değerlerinden türetilir (useTransform), bu yüzden
// yeniden düzende çizgi kartlardan kopmaz. Çizgi kalınlığı ekranda sabit (vector-effect: non-scaling-stroke).
import { motion, useTransform, type MotionValue } from 'motion/react';
import { memo } from 'react';
import type { NodeMV } from './ChartNode.tsx';
import { BASE, GAP_LEVEL, GRID_COL_GAP, type ChartNodeKind, type LaidOutEdge } from './layout.ts';

export interface EdgeEnd { mv: NodeMV; kind: ChartNodeKind }

const R = 6;

/** Dik açılı ağaç bağı: ebeveynin altından ortak hatta, oradan çocuğun üstüne; köşeler hafif yuvarlak. */
export function elbowPath(px: number, py: number, busY: number, cx: number, cy: number): string {
  const dx = cx - px;
  if (Math.abs(dx) < 1) return `M${px},${py}V${cy}`;
  const r = Math.min(R, Math.abs(dx) / 2, Math.max(0, busY - py), Math.max(0, cy - busY));
  const sx = Math.sign(dx);
  return `M${px},${py}V${busY - r}Q${px},${busY} ${px + sx * r},${busY}H${cx - sx * r}Q${cx},${busY} ${cx},${busY + r}V${cy}`;
}

/** Izgara/sütun bağı: ortak hattan sütunun solundaki omurgaya, omurgadan karta kısa çentik. */
export function combPath(px: number, py: number, busY: number, spineX: number, cy: number, cx: number): string {
  return `M${px},${py}V${busY}H${spineX}V${cy}H${cx}`;
}

/** Kap dışı yönetici bağı: yöneticinin altından kişinin üstüne yumuşak eğri. */
export function curvePath(mx: number, my: number, cx: number, cy: number): string {
  const d = Math.max(40, Math.abs(cy - my) / 2);
  return `M${mx},${my}C${mx},${my + d} ${cx},${cy - d} ${cx},${cy}`;
}

function useEdgeD(edge: LaidOutEdge, from: EdgeEnd, to: EdgeEnd): MotionValue<string> {
  const fb = BASE[from.kind];
  const tb = BASE[to.kind];
  return useTransform(
    [from.mv.x, from.mv.y, from.mv.k, to.mv.x, to.mv.y, to.mv.k],
    ([fx, fy, fk, tx, ty, tk]: number[]) => {
      const px = fx! + (fb.w * fk!) / 2;
      const py = fy! + fb.h * fk!;
      if (edge.route === 'curve') return curvePath(px, py, tx! + (tb.w * tk!) / 2, ty!);
      const busY = py + (GAP_LEVEL * fk!) / 2;
      if (edge.route === 'comb') {
        return combPath(px, py, busY, tx! - (GRID_COL_GAP * tk!) / 2, ty! + (tb.h * tk!) / 2, tx!);
      }
      return elbowPath(px, py, busY, tx! + (tb.w * tk!) / 2, ty!);
    },
  );
}

const EdgePath = memo(function EdgePath({ edge, from, to, dimmed, dash }: {
  edge: LaidOutEdge; from: EdgeEnd; to: EdgeEnd; dimmed: boolean; dash: MotionValue<string>;
}) {
  const d = useEdgeD(edge, from, to);
  const cls = ['edge', edge.style === 'dashed' ? 'edge--dashed' : '', dimmed ? 'is-dimmed' : ''].filter(Boolean).join(' ');
  return <motion.path className={cls} d={d} style={edge.style === 'dashed' ? { opacity: to.mv.o, strokeDasharray: dash } : { opacity: to.mv.o }} />;
});

const STROKE = 1.25;

export function Edges({ edges, ends, dimmed, scale }: {
  edges: readonly LaidOutEdge[];
  /** Kamera ölçeği (çizgi ekranda STROKE px kalsın). */
  scale: MotionValue<number>;
  ends: (id: string) => EdgeEnd | undefined;
  dimmed: (edge: LaidOutEdge) => boolean;
}) {
  const strokeWidth = useTransform(scale, (s) => STROKE / s);
  const dash = useTransform(scale, (s) => `${5 / s} ${4 / s}`);
  return (
    <motion.svg className="chart__edges" aria-hidden="true" focusable="false" style={{ strokeWidth }}>
      {edges.map((e) => {
        const from = ends(e.from);
        const to = ends(e.to);
        if (!from || !to) return null;
        return <EdgePath key={`${e.id}:${e.route}`} edge={e} from={from} to={to} dimmed={dimmed(e)} dash={dash} />;
      })}
    </motion.svg>
  );
}
