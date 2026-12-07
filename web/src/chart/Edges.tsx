// Bağlantı çizgileri: her yolun uçları düğümlerin aynı Motion değerlerinden türetilir (useTransform), bu yüzden
// yeniden düzende çizgi kartlardan kopmaz. Çizgi kalınlığı ve kesik aralığı kamera ölçeğine bölünür (ekranda sabit).
import { motion, useTransform, type MotionValue } from 'motion/react';
import { memo } from 'react';
import type { NodeMV } from './ChartNode.tsx';
import { BASE, GAP_LEVEL, GRID_COL_GAP, type ChartNodeKind, type LaidOutEdge } from './layout.ts';
import { combPath, elbowPath, managerPath } from './paths.ts';

export interface EdgeEnd { mv: NodeMV; kind: ChartNodeKind }

function useEdgeD(edge: LaidOutEdge, from: EdgeEnd, to: EdgeEnd): MotionValue<string> {
  const fb = BASE[from.kind];
  const tb = BASE[to.kind];
  return useTransform(
    [from.mv.x, from.mv.y, from.mv.k, to.mv.x, to.mv.y, to.mv.k],
    ([fx, fy, fk, tx, ty, tk]: number[]) => {
      const px = fx! + (fb.w * fk!) / 2;
      const py = fy! + fb.h * fk!;
      if (edge.route === 'curve') {
        return managerPath({ x: fx!, y: fy!, w: fb.w * fk!, h: fb.h * fk! }, { x: tx!, y: ty!, w: tb.w * tk!, h: tb.h * tk! });
      }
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
