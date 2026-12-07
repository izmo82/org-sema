// Şema klavye modeli (saf): görünür düğümler üzerinde ağaç gezinmesi ve ARIA ağaç bilgileri.
// Düğüm listesi yerleşimin ağaç sırasıdır (ön sıra, kardeşler soldan sağa / ızgarada satır satır).
import type { LaidOutNode } from './layout.ts';

export type NavKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End';
export const NAV_KEYS: readonly string[] = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];

function childrenOf(nodes: readonly LaidOutNode[]): Map<string | null, string[]> {
  const m = new Map<string | null, string[]>();
  for (const n of nodes) {
    const list = m.get(n.parentId) ?? [];
    list.push(n.id);
    m.set(n.parentId, list);
  }
  return m;
}

/** Ok tuşu: yukarı ebeveyn, aşağı ilk çocuk, sol/sağ önceki/sonraki kardeş; Home kök, End son görünür düğüm. */
export function navTarget(nodes: readonly LaidOutNode[], current: string, key: string): string | null {
  const cur = nodes.find((n) => n.id === current);
  if (!cur || nodes.length === 0) return null;
  const kids = childrenOf(nodes);
  switch (key) {
    case 'ArrowUp': return cur.parentId;
    case 'ArrowDown': return kids.get(cur.id)?.[0] ?? null;
    case 'ArrowLeft':
    case 'ArrowRight': {
      const sibs = kids.get(cur.parentId) ?? [];
      const i = sibs.indexOf(cur.id) + (key === 'ArrowLeft' ? -1 : 1);
      return sibs[i] ?? null;
    }
    case 'Home': return nodes[0]!.id;
    case 'End': return nodes[nodes.length - 1]!.id;
    default: return null;
  }
}

export interface TreeItemInfo {
  level: number;
  setSize: number;
  posInSet: number;
  /** Açılacak/kapanacak bir şeyi yoksa undefined (aria-expanded yazılmaz). */
  expanded: boolean | undefined;
}

export function treeInfo(nodes: readonly LaidOutNode[]): Map<string, TreeItemInfo> {
  const kids = childrenOf(nodes);
  const level = new Map<string, number>();
  const out = new Map<string, TreeItemInfo>();
  for (const n of nodes) {
    const lv = n.parentId === null ? 1 : (level.get(n.parentId) ?? 0) + 1;
    level.set(n.id, lv);
    const sibs = kids.get(n.parentId) ?? [n.id];
    const visibleKids = kids.get(n.id)?.length ?? 0;
    out.set(n.id, {
      level: lv,
      setSize: sibs.length,
      posInSet: sibs.indexOf(n.id) + 1,
      expanded: visibleKids > 0 ? true : n.hiddenChildCount > 0 ? false : undefined,
    });
  }
  return out;
}

/** Görünmeyen (daraltılmış ya da uzak görünümde gizli) düğüm yerine odaklanacak en yakın görünür ata; yoksa kök. */
export function visibleFallback(id: string, visible: ReadonlySet<string>, parentOf: ReadonlyMap<string, string | null>): string {
  let cur: string | null | undefined = id;
  while (cur) {
    if (visible.has(cur)) return cur;
    cur = parentOf.get(cur);
  }
  return 'root';
}
