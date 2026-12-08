// Organizasyon şeması tuvali. Veri almaz: durum (canlı ya da senaryo), maliyetler ve özet prop olarak gelir.
//
// Çizim: tüm düğümler tek dönüşüm katmanında mutlak konumlu DOM kartlarıdır. Her düğümün konumu (x, y), ayrıntı
// ölçeği (k) ve opaklığı (o) kararlı düğüm kimliğine bağlı Motion değerleridir; yeniden düzende hedefe yayla
// (springs.gentle; azaltılmış harekette ≤120 ms) gider (FLIP: yalnız transform/opacity). Çizgiler aynı değerlerden
// türetilir. Ekranın dışındaki düğümler çizilmez (ayıklama).
//
// Anlamsal yakınlaştırma: kamera ölçeği eşiği geçince ayrıntı düzeyi değişir; yeni yerleşimde kart dünya boyu
// küçülür/büyür (DETAIL_K), kamera ölçeği aynı oranda ters değişir ve tüm düğümlerin Motion değerleri yeni dünya
// birimine taşınır (ekranda hiçbir şey zıplamaz); sonra kartlar yeni yerlerine akar. İmlece en yakın ortak düğüm
// çapa olur, ekranda yerinde kalır.
//
// Erişilebilirlik: role=tree, düğümler treeitem (aria-level/setsize/posinset/expanded), dolaşan tabindex; ok tuşları,
// Home/End, Enter/boşluk dalı açar-kapatır. Odak alan düğüm görünür alana getirilir ve bilgi kartı açılır.
//
// Senaryo (Task 11): `diff` düğümlere fark durumunu (eklendi / taşındı + eski yer hayaleti / kaldırıldı) verir;
// `edit` verilince kişi ve birim kartları sürüklenir (useChartDrag; dnd-kit işaretçi + klavye algılayıcıları).
import { DragDropProvider } from '@dnd-kit/react';
import type { CostMap, Id, OpBody, OrgState, Person, Summary } from '@os/domain';
import { animate, motion, motionValue, useReducedMotion, type Transition } from 'motion/react';
import { useCallback, useEffect, useId, useSyncExternalStore, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type FocusEvent as ReactFocusEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type Ref, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import type { DeptTone } from '../components/Avatar.tsx';
import { HoverCard, OPEN_DELAY_MS, PHONE_CARD_MIN, phoneCardPlan } from '../components/HoverCard.tsx';
import { Icon } from '../components/Icon.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { reducedTransition, springs } from '../motion.ts';
import { nodeCardData, type CardData } from './cardData.ts';
import { nodeSrLabel } from './nodeLabel.ts';
import { badgeAction, branchButtonLabel, navTarget, NAV_KEYS, nextDetail, toggleAction, treeInfo, visibleFallback, type NodeAction } from './chartNav.ts';
import { ChartNode, type NodeMV } from './ChartNode.tsx';
import { DragCard } from './DragCard.tsx';
import { sourceOfNode } from './dnd.ts';
import { pressCue as sharedPressCue } from './dragShared.ts';
import { DRAG_PLUGINS, DRAG_SENSORS, useChartDrag } from './useChartDrag.ts';
import { describeOps, GHOST_SUFFIX, type DiffMark } from '../scenario/model.ts';
import { Edges, type EdgeEnd } from './Edges.tsx';
import { BASE, buildStructure, departmentColumnsFor, DETAIL_K, DETAIL_THRESHOLDS, GAP_LEVEL, layoutChart, nodeIds, peopleArrangementFor, shownEdges, type ChartLayout, type Detail, type LaidOutNode, type ChartNodeKind } from './layout.ts';
import { Minimap, minimapBox } from './Minimap.tsx';
import { NodeCard, type CardAction } from './NodeCard.tsx';
import { quietFocus } from '../components/quietFocus.ts';
import { departmentTones } from './tones.ts';
import { useViewport } from './useViewport.ts';
import {
  cardFocusView, chartPad, chooseFit, chooseFocus, contentFits, fitScale, intersects, MAX_SCALE, OVERLAY, rebasePoint, rebaseView, resolveDetail, revealView, visibleWorld, zoomAt,
  type Pad, type Point, type Rect, type Size, type View,
} from './viewport.ts';

/** Telefonda kart ile düğüm/ekran kenarı arası (HoverCard GAP + MARGIN). */
const CARD_EDGE = 16;
/** Telefonda kart üst sekme çubuğunu (ray) örtmez: kartın üst sınırı rayın alt kenarı (fix round 3 M1). */
const railBottom = () => Math.max(0, document.querySelector('nav.rail')?.getBoundingClientRect().bottom ?? 0);

export interface OrgChartHandle {
  /** Anlamsal "ekrana sığdır". */
  fit: () => void;
  /** Ekran ortasına göre yakınlaştır/uzaklaştır. */
  zoomBy: (factor: number) => void;
  /** Kişiyi göster: ata dallarını açar, kişi düzeyine geçer, ortalar, seçer ve bilgi kartını açar. */
  goTo: (personId: Id) => void;
  /**
   * Herhangi bir düğümü göster (değişiklik listesi): kişi ise goTo gibi; birim/departmanda kart açılmaz. `card: false`
   * (yeni eklenen düğüme gidiş, Task 17 fix round 1 R1): odak ve seçim gelir, bilgi kartı açılmaz.
   */
  showNode: (nodeId: string, opts?: { card?: boolean }) => void;
}

export interface OrgChartProps {
  state: OrgState;
  /** Bordro parametresi yoksa null: tutarlar "—". */
  costs: CostMap | null;
  summary: Summary | null;
  /** Arama ve filtre: eşleşmeyen dallar soluklaşır. */
  match?: (p: Person) => boolean;
  /**
   * Filtre odağı (Task 12): değişince kamera `match` eşleşmelerine gider (gereken dallar açılır, ayrıntı düzeyi
   * seçilir); boşalınca filtreden önceki görünüme (kamera, düzey, daraltmalar) döner. Verilmezse kamera kıpırdamaz.
   */
  focusKey?: string;
  showMinimap: boolean;
  /** Tablet ve telefonda tuvaldeki düğme grubundan mini haritayı aç/kapat (antette yer yok). */
  onToggleMinimap?: () => void;
  handleRef?: Ref<OrgChartHandle>;
  selectedId?: string | null;
  onSelectedChange?: (id: string | null) => void;
  /** Ayrıntı düzeyi değişince (ekranın göstergesi için). */
  onDetailChange?: (detail: Detail) => void;
  /** Senaryo farkı: düğüm kimliği → durum (eklendi / taşındı / kaldırıldı / eski yer hayaleti). */
  diff?: ReadonlyMap<string, DiffMark> | null;
  /**
   * Senaryo düzenleme (yönetici, taslak senaryo): kartlar sürüklenir. `view` kuralların uygulandığı gerçek senaryo
   * durumu (çizilen durum hayaletleri de içerir), `onDrop` işlemi iyimser ekler.
   */
  edit?: { view: OrgState; onDrop: (body: OpBody) => void } | null;
  /**
   * Canlı düzeltme (Task 15b; yönetici, senaryo kapalı): düğümün kart eylemleri ("Düzenle", "Kişi ekle"). Kartta düğme
   * olarak çizilir; klavyede E tuşu odaktaki düğümün ilk eylemini çalıştırır (yardım metninde duyurulur).
   */
  nodeActions?: ((node: { id: string; kind: ChartNodeKind; refId: Id | null }) => CardAction[] | null) | null;
}

/** Ayrıntı geçişi ya da daraltma sonrası bekleyen kamera/düğüm taşıma işi (yerleşim işlenince uygulanır). */
interface Pending {
  /** Geçişten hemen önceki (ya da tekerlekle istenen) kamera. */
  from: View;
  /** Yeni ayrıntı düzeyinde eşdeğer kamera ölçeği. */
  s: number;
  anchor: { point: Point } | { id: string };
  /** Hareketsiz uygula (ilk sığdırma, yeniden boyutlanma). */
  instant?: boolean;
  after?: (ctx: { view: View; layout: ChartLayout }) => void;
}

interface Vis { nodes: Set<string>; edges: Set<string> }

const CULL_MARGIN = 240;
const SETTLE_MS = 400;
const EPS = 0.01;

/** Ekran (pencere) kırılımları, CSS ile aynı: telefon ≤720, tablet ≤1024 (tuval düğme grubu; antette yer yok). */
const PHONE_MQ = '(max-width: 720px)';
const TABLET_MQ = '(max-width: 1024px)';
/** Dokunmatik birincil işaretçi: bilgi kartında fare/klavye ipucu yerine "Dalı aç / kapat" düğmesi. */
const COARSE_MQ = '(pointer: coarse)';
/** Telefonda departman genel bakışı: kart ölçeği en az 1 (tam boy), tek sütun, dikey kaydırma. */
const PHONE_DEPT_FLOOR = 1;
const CONTROLS_H = 44;

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query);
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
const MINIMAP_CHROME = 10;

/** Düğüm ve görünen tüm torunlarının dünya dikdörtgeni (açılan dalı görünür kılmak için). */
function subtreeRect(L: ChartLayout, id: string): Rect | null {
  const root = L.nodes.find((n) => n.id === id);
  if (!root) return null;
  const inside = new Set([id]);
  let x0 = root.x; let y0 = root.y; let x1 = root.x + root.w; let y1 = root.y + root.h;
  for (const n of L.nodes) {
    // yerleşim ön sıralı: ebeveyn her zaman çocuğundan önce gelir
    if (n.parentId && inside.has(n.parentId)) {
      inside.add(n.id);
      x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x + n.w); y1 = Math.max(y1, n.y + n.h);
    }
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

export function OrgChart({ state, costs, summary, match, focusKey, showMinimap, onToggleMinimap, handleRef, selectedId: selectedProp, onSelectedChange, onDetailChange, diff, edit, nodeActions }: OrgChartProps) {
  const reduce = useReducedMotion() ?? false;
  const helpId = useId();
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const [detail, setDetail] = useState<Detail>('people');
  const [locked, setLocked] = useState(true);
  const [ready, setReady] = useState(false);
  const [selectedInner, setSelectedInner] = useState<string | null>(null);
  const selectedId = selectedProp !== undefined ? selectedProp : selectedInner;
  const [focusId, setFocusId] = useState<string>(nodeIds.root);
  const [card, setCard] = useState<{ id: string; open: boolean } | null>(null);
  const [vis, setVis] = useState<Vis>(() => ({ nodes: new Set(), edges: new Set() }));
  const [ghostTick, setGhostTick] = useState(0);
  /** Fare altındaki düğüm (kesikli yönetici bağı yalnız etkin düğümde çizilir). */
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [treeFocused, setTreeFocused] = useState(false);
  /** "Tüm bağları göster": açıkken görünümdeki tüm kesikli (matris) bağlar çizilir. Yalnız bellekte. */
  const [allLinks, setAllLinks] = useState(false);
  /** Şemanın tamamı tuvalde görünüyor (mini harita gereksiz). */
  const [fitsView, setFitsView] = useState(true);

  const detailRef = useRef(detail);
  detailRef.current = detail;
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const pending = useRef<Pending | null>(null);
  const mvs = useRef(new Map<string, NodeMV>());
  const ends = useRef(new Map<string, EdgeEnd>());
  const els = useRef(new Map<string, HTMLElement>());
  const ghosts = useRef(new Map<string, LaidOutNode>());
  const prevLayout = useRef<ChartLayout | null>(null);
  const hoverTimer = useRef<number | undefined>(undefined);
  const lastPointer = useRef<string>('mouse');
  const focusRequest = useRef<string | null>(null);
  const focusIdRef = useRef(focusId);
  focusIdRef.current = focusId;
  /** Klavye odağı şema içinde (düğüm kaldırılınca blur olayı gelmeyebilir). */
  const hasFocus = useRef(false);
  /** Bu düğüm odak alınca kamera kıpırdamaz (kamerayı goTo zaten götürüyor). */
  const skipFollow = useRef<string | null>(null);
  const settleTimer = useRef<number | undefined>(undefined);
  const transition: Transition = reduce ? reducedTransition : springs.gentle;
  const transitionRef = useRef(transition);
  transitionRef.current = transition;

  // ---- Veri ----
  const structure = useMemo(() => buildStructure(state), [state]);
  const tones = useMemo(() => departmentTones(state.departments), [state.departments]);
  const deptOfMap = useMemo(() => {
    const m = new Map<string, Id>();
    for (const d of state.departments) m.set(nodeIds.department(d.id), d.id);
    for (const u of state.units) m.set(nodeIds.unit(u.id), u.departmentId);
    for (const p of state.people) m.set(nodeIds.person(p.id), p.departmentId);
    return m;
  }, [state]);
  const deptOf = useCallback((id: string) => deptOfMap.get(id) ?? null, [deptOfMap]);
  const toneOf = useCallback((id: string): DeptTone | null => {
    const d = deptOfMap.get(id);
    return d ? tones.get(d) ?? null : null;
  }, [deptOfMap, tones]);

  // Kart verisi ve ekran okuyucu metni: durum/maliyet değişene kadar düğüm başına bir kez
  const cardCache = useMemo(() => new Map<string, { card: CardData | null; sr: string }>(), [state, summary, costs, tones]);
  const cardOf = useCallback((n: { id: string; kind: LaidOutNode['kind']; refId: Id | null }) => {
    let c = cardCache.get(n.id);
    if (!c) {
      const data = nodeCardData(n, state, summary, costs, tones);
      c = { card: data, sr: nodeSrLabel(data) };
      cardCache.set(n.id, c);
    }
    return c;
  }, [cardCache, state, summary, costs, tones]);

  useEffect(() => { onDetailChange?.(detail); }, [detail, onDetailChange]);

  // ---- Kamera ----
  const select = useCallback((id: string | null) => {
    setSelectedInner(id);
    onSelectedChange?.(id);
  }, [onSelectedChange]);
  const closeCard = useCallback(() => {
    window.clearTimeout(hoverTimer.current);
    setCard((c) => (c && c.open ? { ...c, open: false } : c));
  }, []);

  const sizeRef = useRef<Size>({ w: 0, h: 0 });
  /** Mini harita için ayrılacak yükseklik (gösterilecekse): ayrıntı düzeylerinin en yükseği; render'da güncellenir. */
  const minimapReserve = useRef(0);
  const isPhone = useMedia(PHONE_MQ);
  const showControls = useMedia(TABLET_MQ);
  const coarse = useMedia(COARSE_MQ);
  const overlayRef = useRef({ isPhone, showControls });
  overlayRef.current = { isPhone, showControls };
  /**
   * Kenar payı. `forFit`: sığdırmada mini harita payı ayrılmaz (sığdırılan şema görünüme sığar, mini harita o zaman
   * gizlenir); odak, gösterme ve kart açılışında mini harita görünüyorsa onun alanı ayrılır.
   */
  const legendRef = useRef<HTMLDivElement>(null);
  const padFor = useCallback((size: Size, forFit = false): Pad => chartPad(size, {
    minimapH: overlayRef.current.isPhone || forFit ? 0 : minimapReserve.current,
    controlsH: overlayRef.current.showControls ? CONTROLS_H : 0,
    // odak, gösterme, bırakma sonrası: göstergenin gerçek yüksekliği (telefonda sarar); sığdırma eskisi gibi
    legendH: forFit ? undefined : legendRef.current?.offsetHeight,
  }), []);
  const fitOpts = useCallback(() => (overlayRef.current.isPhone ? { departmentsFloor: PHONE_DEPT_FLOOR } : {}), []);
  const editRef = useRef(edit);
  editRef.current = edit;
  const vp = useViewport({
    pad: padFor(sizeRef.current),
    // düzenlemede fare/kalem sürüklenebilir kartta kaydırmaz (kartı sürükler); dokunmada kaydırma, uzun basış sürükler
    canPan: (e) => !(editRef.current && e.pointerType !== 'touch' && (e.target as Element | null)?.closest?.('[data-draggable="true"]')),
    limits: () => {
      if (!lockedRef.current) return { min: 0.06, max: MAX_SCALE };
      const f = fitScale(boundsRefs.current.people, sizeRef.current, padFor(sizeRef.current, true), 1);
      return { min: Math.min(0.4, f * 0.6), max: MAX_SCALE };
    },
    onGestureStart: closeCard,
    onZoom: (next, point, animated, origin) => {
      const cur = detailRef.current;
      // Yönlü: uzaklaşma düzeyi inceltmez, yakınlaşma kabalaştırmaz (histerezisli); ölçek değişmediyse düzey kalır
      const dir = next.s > origin.s ? 'in' : next.s < origin.s ? 'out' : null;
      const r = lockedRef.current || !dir ? { detail: cur, scale: next.s } : resolveDetail(cur, next.s, false, dir);
      if (r.detail === cur) {
        if (animated) void vp.animateTo(next);
        else vp.set(next);
        return;
      }
      if (animated) {
        const from = vp.get();
        const factor = next.s / from.s;
        pending.current = {
          from,
          s: (from.s * DETAIL_K[cur]) / DETAIL_K[r.detail],
          anchor: { point },
          after: ({ view }) => { void vp.animateTo(zoomAt(view, factor, point, { min: 0.01, max: MAX_SCALE })); },
        };
      } else {
        pending.current = { from: next, s: r.scale, anchor: { point } };
      }
      flushSync(() => setDetail(r.detail));
    },
  });
  sizeRef.current = vp.size;

  // Departman görünümünde dar ekranda departmanlar ızgaraya dizilir (genel bakış okunur kalsın); telefonda tek sütun
  // (kartlar tam boyda, dikey kaydırma)
  const deptCols = useMemo(() => {
    if (!vp.size.w) return 0;
    if (isPhone) return 1;
    const p = padFor(vp.size, true);
    return departmentColumnsFor(state, { w: vp.size.w - p.left - p.right, h: vp.size.h - p.top - p.bottom });
  }, [state, vp.size, isPhone, padFor]);
  // Kişi düzeyi dizilişi (peopleArrangementFor): küçük ekip tek satırda tam boya sığıyorsa yapraklar yan yana; dar ve
  // uzun alanda daha büyük sığıyorsa departmanların içi dikey liste. Büyük örgütte mevcut ağaç.
  const { leafRows, stackDepartments } = useMemo(() => {
    if (!vp.size.w) return { leafRows: false, stackDepartments: false };
    const p = padFor(vp.size, true);
    return peopleArrangementFor(state, { w: vp.size.w - p.left - p.right, h: vp.size.h - p.top - p.bottom });
  }, [state, vp.size, padFor]);
  const layout = useMemo(
    () => layoutChart(state, { collapsed, detail, match, departmentColumns: deptCols, leafRows, stackDepartments }),
    [state, collapsed, detail, match, deptCols, leafRows, stackDepartments],
  );
  const layoutRef = useRef(layout);
  const byId = useMemo(() => new Map(layout.nodes.map((n) => [n.id, n])), [layout]);
  const info = useMemo(() => treeInfo(layout.nodes), [layout]);
  const boundsByDetail = useMemo(() => ({
    departments: detail === 'departments' ? layout.bounds : layoutChart(state, { collapsed, detail: 'departments', departmentColumns: deptCols }).bounds,
    units: layoutChart(state, { collapsed, detail: 'units' }).bounds,
    people: detail === 'people' ? layout.bounds : layoutChart(state, { collapsed, detail: 'people', leafRows, stackDepartments }).bounds,
  }), [state, collapsed, detail, layout, deptCols, leafRows, stackDepartments]);
  const fullPeopleBounds = useMemo(
    () => layoutChart(state, { collapsed: new Set(), detail: 'people', leafRows, stackDepartments }).bounds,
    [state, leafRows, stackDepartments],
  );

  const boundsRefs = useRef(boundsByDetail);
  boundsRefs.current = boundsByDetail;
  // Mini harita yalnız şemanın görünmeyen bir yeri varken (sığdırılmış şemayı tekrarlamaz); payı o anki kutunun boyu
  const minimapVisible = showMinimap && !isPhone && ready && !fitsView;
  minimapReserve.current = minimapVisible ? minimapBox(layout.bounds).h + MINIMAP_CHROME : 0;

  const fit = useCallback((instant = false) => {
    const size = sizeRef.current;
    if (!size.w || !size.h) return;
    const c = chooseFit(boundsRefs.current, size, padFor(size, true), fullPeopleBoundsRef.current, fitOpts());
    lockedRef.current = c.locked;
    setLocked(c.locked);
    vp.markFitted();
    closeCard();
    const cur = detailRef.current;
    if (c.detail === cur) {
      void vp.animateTo(c.view, instant);
      vp.markFitted();
      return;
    }
    const v = vp.get();
    pending.current = {
      from: v,
      s: (v.s * DETAIL_K[cur]) / DETAIL_K[c.detail],
      anchor: { id: nodeIds.root },
      instant,
      after: () => { void vp.animateTo(c.view, instant); vp.markFitted(); },
    };
    setDetail(c.detail);
  }, [vp, closeCard, padFor, fitOpts]);
  const fullPeopleBoundsRef = useRef(fullPeopleBounds);
  fullPeopleBoundsRef.current = fullPeopleBounds;

  // İlk sığdırma: boyut belli olunca ayrıntı düzeyi ve kamera seçilir, sonra çizilir
  useLayoutEffect(() => {
    if (ready || !vp.size.w || !vp.size.h) return;
    const c = chooseFit(boundsByDetail, vp.size, padFor(vp.size, true), fullPeopleBounds, fitOpts());
    lockedRef.current = c.locked;
    setLocked(c.locked);
    setDetail(c.detail);
    pending.current = { from: vp.get(), s: c.view.s, anchor: { id: nodeIds.root }, instant: true, after: () => vp.set(c.view) };
    vp.markFitted();
    setReady(true);
  }, [ready, vp, boundsByDetail, fullPeopleBounds]);

  // Yeniden boyutlanınca: kamera filtre odağındaysa (kullanıcı dokunmadıysa) odak yeni boyda yeniden hesaplanır;
  // değilse kullanıcı kamerayı oynatmadıysa yeniden sığdırılır
  const lastSize = useRef(vp.size);
  const filterFocused = useRef<string | null>(null);
  const refocusRef = useRef<() => void>(() => {});
  useEffect(() => {
    const prev = lastSize.current;
    lastSize.current = vp.size;
    if (!ready || (prev.w === vp.size.w && prev.h === vp.size.h)) return;
    if (filterFocused.current) refocusRef.current();
    else if (!vp.userMoved()) fit(true);
  }, [vp.size, ready, fit, vp]);

  // ---- Motion değerleri ----
  const ensureMV = useCallback((n: LaidOutNode): NodeMV => {
    let m = mvs.current.get(n.id);
    if (m) return m;
    const k = DETAIL_K[detailRef.current];
    // yeni düğüm: en yakın mevcut atanın yerinden, görünmez başlar (hareketsiz geçişte doğrudan hedefte)
    let start: { x: number; y: number; k: number; o: number } = { x: n.x, y: n.y, k, o: 1 };
    if (n.id.endsWith(GHOST_SUFFIX) && prevLayout.current) {
      // eski yer hayaleti yerinde belirir (kart oradan yeni yerine akarken)
      start = { x: n.x, y: n.y, k, o: 0 };
    } else if (!pending.current?.instant && prevLayout.current) {
      let a = structure.parentOf.get(n.id) ?? n.parentId;
      while (a) {
        const am = mvs.current.get(a);
        if (am) {
          start = { x: am.x.get(), y: am.y.get(), k: am.k.get(), o: 0 };
          break;
        }
        a = structure.parentOf.get(a) ?? null;
      }
    }
    m = { x: motionValue(start.x), y: motionValue(start.y), k: motionValue(start.k), o: motionValue(start.o) };
    mvs.current.set(n.id, m);
    return m;
  }, [structure]);

  const endOf = useCallback((id: string): EdgeEnd | undefined => {
    let e = ends.current.get(id);
    if (e) return e;
    const m = mvs.current.get(id);
    const n = byId.get(id);
    if (!m || !n) return undefined;
    e = { mv: m, kind: n.kind };
    ends.current.set(id, e);
    return e;
  }, [byId]);

  if (ready) for (const n of layout.nodes) ensureMV(n);

  const dropMV = (id: string) => {
    mvs.current.delete(id);
    ends.current.delete(id);
  };

  // ---- Ayıklama (görünür düğüm/çizgi kümesi) ----
  const computeVisible = useCallback(() => {
    const size = sizeRef.current;
    const L = layoutRef.current;
    if (!size.w) return;
    const w = visibleWorld(vp.get(), size, CULL_MARGIN);
    const nodes = new Set<string>();
    let moving = false;
    for (const n of L.nodes) {
      if (intersects(n, w)) { nodes.add(n.id); continue; }
      const m = mvs.current.get(n.id);
      if (m) {
        // canlanan düğüm sökülmez: Motion öğesi kaldırılınca değerin animasyonu yarıda durur
        if (m.x.isAnimating() || m.y.isAnimating() || m.k.isAnimating() || m.o.isAnimating()) {
          nodes.add(n.id);
          moving = true;
          continue;
        }
        const k = m.k.get();
        if (intersects({ x: m.x.get(), y: m.y.get(), w: BASE[n.kind].w * k, h: BASE[n.kind].h * k }, w)) nodes.add(n.id);
      }
    }
    const pos = new Map(L.nodes.map((n) => [n.id, n]));
    const edges = new Set<string>();
    for (const e of L.edges) {
      if (nodes.has(e.from) || nodes.has(e.to)) { edges.add(e.id); continue; }
      const a = pos.get(e.from);
      const b = pos.get(e.to);
      if (!a || !b) continue;
      const x0 = Math.min(a.x, b.x);
      const y0 = Math.min(a.y, b.y);
      const r = { x: x0, y: y0, w: Math.max(a.x + a.w, b.x + b.w) - x0, h: Math.max(a.y + a.h, b.y + b.h) - y0 };
      if (intersects(r, w)) edges.add(e.id);
    }
    setVis((v) => (sameSet(v.nodes, nodes) && sameSet(v.edges, edges) ? v : { nodes, edges }));
    setFitsView(contentFits(vp.get(), L.bounds, size));
    window.clearTimeout(settleTimer.current);
    if (moving) settleTimer.current = window.setTimeout(() => computeRef.current(), SETTLE_MS);
  }, [vp]);
  const computeRef = useRef(computeVisible);
  computeRef.current = computeVisible;

  useEffect(() => {
    let raf = 0;
    const schedule = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = 0; computeVisible(); });
    };
    const offs = [vp.x.on('change', schedule), vp.y.on('change', schedule), vp.scale.on('change', schedule)];
    return () => {
      offs.forEach((off) => off());
      cancelAnimationFrame(raf);
    };
  }, [vp, computeVisible]);
  useEffect(() => { computeVisible(); }, [vp.size, computeVisible]);

  // ---- Yerleşim değişince: taşıma (gerekirse), sonra hedeflere yay ----
  useLayoutEffect(() => {
    if (!ready) return;
    const prev = prevLayout.current;
    const prevById = new Map(prev?.nodes.map((n) => [n.id, n]) ?? []);
    const nextById = byId;
    const pend = pending.current;
    pending.current = null;
    layoutRef.current = layout;
    const k = DETAIL_K[detail];
    const instant = pend?.instant ?? false;

    // 1. Ayrıntı/daraltma geçişi: çapa ekranda yerinde kalacak şekilde kamera ve tüm değerler yeni birime taşınır
    let view = vp.get();
    if (pend) {
      let anchorId: string | null = null;
      if ('id' in pend.anchor) {
        anchorId = prevById.has(pend.anchor.id) && nextById.has(pend.anchor.id)
          ? pend.anchor.id
          : visibleFallback(pend.anchor.id, new Set([...nextById.keys()].filter((id) => prevById.has(id))), structure.parentOf);
      } else {
        const p = pend.anchor.point;
        let best = Infinity;
        for (const [id, n] of prevById) {
          if (!nextById.has(id)) continue;
          const cx = pend.from.x + pend.from.s * (n.x + n.w / 2);
          const cy = pend.from.y + pend.from.s * (n.y + n.h / 2);
          const d = (cx - p.x) ** 2 + (cy - p.y) ** 2;
          if (d < best) { best = d; anchorId = id; }
        }
      }
      const a0 = anchorId ? prevById.get(anchorId) : undefined;
      const a1 = anchorId ? nextById.get(anchorId) : undefined;
      view = a0 && a1 ? rebaseView(pend.from, a0, a1, pend.s) : { ...pend.from, s: pend.s };
      const ratio = pend.from.s / view.s;
      for (const m of mvs.current.values()) {
        const q = rebasePoint({ x: m.x.get(), y: m.y.get() }, pend.from, view);
        m.x.jump(q.x);
        m.y.jump(q.y);
        m.k.jump(m.k.get() * ratio);
      }
      vp.set(view);
    }

    // 2. Hedefler. Ekran dışında başlayıp ekran dışında biten düğüm yay yerine atlar.
    const size = sizeRef.current;
    const w = visibleWorld(view, size, CULL_MARGIN);
    const tr = transitionRef.current;
    const go = (m: NodeMV, to: { x: number; y: number; k: number; o: number }, onScreen: boolean) => {
      const still = Math.abs(m.x.get() - to.x) < EPS && Math.abs(m.y.get() - to.y) < EPS
        && Math.abs(m.k.get() - to.k) < 1e-4 && Math.abs(m.o.get() - to.o) < 1e-3;
      if (still && !m.x.isAnimating() && !m.o.isAnimating()) return null;
      // Azaltılmış harekette düğüm zaten yaydaysa (ör. bırakma sonrası iyimser + sunucu düzeni art arda) ikinci yay
      // başlatılmaz: hedefe atlanır, toplam hareket ≤ 120 ms kalır (F-B2).
      const busy = m.x.isAnimating() || m.y.isAnimating() || m.k.isAnimating() || m.o.isAnimating();
      if (instant || !onScreen || (reduce && busy)) {
        m.x.jump(to.x); m.y.jump(to.y); m.k.jump(to.k); m.o.jump(to.o);
        return null;
      }
      animate(m.x, to.x, tr);
      animate(m.y, to.y, tr);
      animate(m.k, to.k, tr);
      return animate(m.o, to.o, reduce ? reducedTransition : { duration: 0.24, ease: 'easeOut' });
    };
    const curRect = (m: NodeMV, kind: LaidOutNode['kind']) => ({ x: m.x.get(), y: m.y.get(), w: BASE[kind].w * m.k.get(), h: BASE[kind].h * m.k.get() });

    for (const n of layout.nodes) {
      const m = mvs.current.get(n.id);
      if (!m) continue;
      ghosts.current.delete(n.id);
      go(m, { x: n.x, y: n.y, k, o: 1 }, intersects(n, w) || intersects(curRect(m, n.kind), w));
    }

    // 3. Çıkan düğümler: en yakın kalan atasına doğru küçülüp solar (ekrandaysa), sonra kaldırılır
    const leaving = new Map<string, LaidOutNode>(ghosts.current);
    if (prev) for (const n of prev.nodes) if (!nextById.has(n.id)) leaving.set(n.id, n);
    for (const [id, n] of leaving) {
      const m = mvs.current.get(id);
      if (!m) { ghosts.current.delete(id); continue; }
      if (id.endsWith(GHOST_SUFFIX) && !instant && intersects(curRect(m, n.kind), w)) {
        // eski yer hayaleti (geri alınınca) yerinde söner
        ghosts.current.set(id, n);
        const c = go(m, { x: m.x.get(), y: m.y.get(), k: m.k.get(), o: 0 }, true);
        const done = () => {
          if (ghosts.current.get(id) === n && !layoutRef.current.nodes.some((x) => x.id === id)) {
            ghosts.current.delete(id);
            dropMV(id);
            setGhostTick((x) => x + 1);
          }
        };
        if (c) void c.finished.then(done, () => {});
        else done();
        continue;
      }
      let a: string | null = structure.parentOf.get(id) ?? n.parentId;
      while (a && !nextById.has(a)) a = structure.parentOf.get(a) ?? prevById.get(a)?.parentId ?? null;
      const target = a ? nextById.get(a) : undefined;
      if (instant || !target || !intersects(curRect(m, n.kind), w)) {
        ghosts.current.delete(id);
        dropMV(id);
        continue;
      }
      ghosts.current.set(id, n);
      const c = go(m, { x: target.x, y: target.y, k, o: 0 }, true);
      const done = () => {
        if (ghosts.current.get(id) === n && !layoutRef.current.nodes.some((x) => x.id === id)) {
          ghosts.current.delete(id);
          dropMV(id);
          setGhostTick((x) => x + 1);
        }
      };
      if (c) void c.finished.then(done, () => {});
      else done();
    }
    // odak artık çizilmeyen (çıkan ya da kaldırılan) bir düğümdeyse en yakın görünür ataya geçer
    const fid = focusIdRef.current;
    if (hasFocus.current && !nextById.has(fid)) {
      quietFocus().quiet(); // koddan odak: kart açılmaz
      focusRequest.current = visibleFallback(fid, new Set(nextById.keys()), structure.parentOf);
      setFocusId(focusRequest.current);
    }

    // bırakınca oturma: taşınan düğüm yeni yerine atlar (gizli), kopya kart oraya yaylanır
    dragRef.current.afterLayout(layout, nextById);

    prevLayout.current = layout;
    setGhostTick((x) => x + 1);
    pend?.after?.({ view, layout });
    computeVisible();
    window.clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(computeVisible, SETTLE_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, ready]);

  useEffect(() => () => window.clearTimeout(settleTimer.current), []);

  // ---- Odak ----
  const effectiveFocus = byId.has(focusId) ? focusId : visibleFallback(focusId, new Set(byId.keys()), structure.parentOf);
  useLayoutEffect(() => {
    const id = focusRequest.current;
    if (!id) return;
    const el = els.current.get(id);
    if (el) {
      focusRequest.current = null;
      el.focus({ preventScroll: true });
    }
  });

  const rectOf = useCallback((id: string) => {
    const n = layoutRef.current.nodes.find((x) => x.id === id);
    return n ? { x: n.x, y: n.y, w: n.w, h: n.h } : null;
  }, []);

  /**
   * Bilgi kartını aç. Telefonda (fix round 2 N1) kart düğümün altına ya da üstüne açılır ve sayfa alanını kullanır (tuval
   * telefonda kısa): düğüm önce tuvalde görünür olur (en az kaydırma). Altında da üstünde de PHONE_CARD_MIN yoksa düğüm
   * tuvalin üst payına kaydırılır (üst kart yakınsa onunla birlikte), sonra kart açılır. Kart düğümü örtmez.
   */
  const openCard = useCallback((id: string) => {
    let p: Promise<void> = Promise.resolve();
    const r = rectOf(id);
    if (overlayRef.current.isPhone && r) {
      p = vp.focus(r).then(() => {
        const b = els.current.get(id)?.getBoundingClientRect();
        if (!b || phoneCardPlan({ above: b.top - railBottom() - CARD_EDGE, below: window.innerHeight - b.bottom - CARD_EDGE }) === 'open') return;
        const v = vp.get();
        const n = layoutRef.current.nodes.find((x) => x.id === id);
        const parent = n?.parentId ? rectOf(n.parentId) : null;
        const stub = GAP_LEVEL * DETAIL_K[detailRef.current] * v.s;
        const to = cardFocusView(v, r, parent, sizeRef.current, padFor(sizeRef.current), stub);
        if (Math.abs(to.y - v.y) > 8 || Math.abs(to.x - v.x) > 8) return vp.animateTo(to);
      });
    }
    void p.then(() => setCard({ id, open: true }));
  }, [rectOf, vp, padFor]);

  const openCardWhenSettled = useCallback((id: string, p: Promise<void>) => {
    void p.then(() => {
      const el = els.current.get(id);
      if (el && document.activeElement === el) openCard(id);
    });
  }, [openCard]);

  // ---- Daraltma / açma / ayrıntıya inme ----
  /** Açılan dal (ya da inilen ayrıntı) görünür alana gelsin: ölçek gerekirse band başına, sonra en az kaydırma. */
  const revealAfter = useCallback((id: string, zoomTo: number | null) => ({ view, layout: L }: { view: View; layout: ChartLayout }) => {
    const m = L.nodes.find((x) => x.id === id);
    const sub = subtreeRect(L, id);
    if (!m || !sub) return;
    let v = view;
    if (zoomTo !== null && !lockedRef.current && view.s < zoomTo) {
      v = zoomAt(view, zoomTo / view.s, { x: view.x + view.s * (m.x + m.w / 2), y: view.y + view.s * (m.y + m.h / 2) }, { min: 0.01, max: MAX_SCALE });
    }
    const size = sizeRef.current;
    const parent = m.parentId ? L.nodes.find((x) => x.id === m.parentId) ?? null : null;
    v = revealView(v, m, sub, size, padFor(size), parent);
    if (v !== view) void vp.animateTo(v);
  }, [vp, padFor]);

  const act = useCallback((id: string, action: NodeAction | null) => {
    const n = layoutRef.current.nodes.find((x) => x.id === id);
    if (!n || !action) return;
    closeCard();
    const v = vp.get();
    if (action === 'expand' || action === 'collapse') {
      pending.current = { from: v, s: v.s, anchor: { id }, after: action === 'expand' ? revealAfter(id, null) : undefined };
      setCollapsed((c) => {
        const next = new Set(c);
        if (action === 'expand') next.delete(id);
        else next.add(id);
        return next;
      });
      return;
    }
    const d = detailRef.current;
    const nd = nextDetail(d);
    if (!nd) return;
    // ayrıntıya in: bir sonraki düzeye geç, düğüm yerinde kalır; ölçek yeni bandın altındaysa band başına yakınlaş,
    // sonra açılan dal görünür alana alınır
    const lower = nd === 'people' ? DETAIL_THRESHOLDS.people : DETAIL_THRESHOLDS.units;
    pending.current = { from: v, s: (v.s * DETAIL_K[d]) / DETAIL_K[nd], anchor: { id }, after: revealAfter(id, lower * 1.08) };
    setDetail(nd);
  }, [vp, closeCard, revealAfter]);

  /** Çift tık, Enter, boşluk: aç / kapat / alt düzeye in. */
  const toggle = useCallback((id: string) => {
    const n = layoutRef.current.nodes.find((x) => x.id === id);
    if (n) act(id, toggleAction(n, info.get(id)?.expanded, detailRef.current));
  }, [act, info]);
  /** "+N" rozeti: yalnız gösterir (açar ya da alt düzeye iner), daraltmaz. */
  const reveal = useCallback((id: string) => {
    const n = layoutRef.current.nodes.find((x) => x.id === id);
    if (n) act(id, badgeAction(n, detailRef.current));
  }, [act]);

  // Arama yazılınca açık bilgi kartı kapanır (sonuç listesini ve soluklaşmayı örtmesin)
  const firstMatch = useRef(true);
  useEffect(() => {
    if (firstMatch.current) { firstMatch.current = false; return; }
    closeCard();
  }, [match, closeCard]);

  const showNode = useCallback((target: string, opts?: { card?: boolean }) => {
    if (!structure.byId.has(target)) return;
    closeCard();
    const ancestors: string[] = [];
    let a = structure.parentOf.get(target) ?? null;
    while (a) { ancestors.push(a); a = structure.parentOf.get(a) ?? null; }
    const needsExpand = ancestors.some((x) => collapsed.has(x));
    const d = detailRef.current;
    const finish = (L: ChartLayout, view: View) => {
      const n = L.nodes.find((x) => x.id === target);
      if (!n) return;
      const s = Math.min(MAX_SCALE, Math.max(view.s, 1));
      select(target);
      setFocusId(target);
      // koddan odak: odak halkası gelir, kart yalnız istenirse (arama, değişiklik listesindeki "Göster") açılır
      quietFocus().quiet();
      focusRequest.current = target;
      skipFollow.current = target;
      const p = vp.center({ x: n.x, y: n.y, w: n.w, h: n.h }, s);
      if (target.startsWith('per:') && opts?.card !== false) void p.then(() => openCard(target));
    };
    if (d === 'people' && !needsExpand) {
      finish(layoutRef.current, vp.get());
      return;
    }
    const v = vp.get();
    const visibleAnc = visibleFallback(target, new Set(layoutRef.current.nodes.map((n) => n.id)), structure.parentOf);
    pending.current = {
      from: v,
      s: (v.s * DETAIL_K[d]) / DETAIL_K.people,
      anchor: { id: visibleAnc },
      after: ({ view, layout: L }) => finish(L, view),
    };
    if (needsExpand) setCollapsed((c) => new Set([...c].filter((x) => !ancestors.includes(x))));
    if (d !== 'people') setDetail('people');
  }, [structure, collapsed, closeCard, select, vp, openCard]);
  const goTo = useCallback((personId: Id) => showNode(nodeIds.person(personId)), [showNode]);

  // ---- Filtre odağı: eşleşenlere git; filtre kalkınca önceki görünüme dön ----
  const beforeFilter = useRef<{ view: View; detail: Detail; collapsed: ReadonlySet<string>; fitted: boolean } | null>(null);
  /** Ayrıntı/daraltma değişecekse yeni yerleşim işlenince, değişmeyecekse hemen kameraya gider; bitince `done`. */
  const moveTo = useCallback((to: { detail: Detail; collapsed: ReadonlySet<string>; view: View }, done?: () => void) => {
    closeCard();
    const cur = detailRef.current;
    const changeCollapsed = !sameSet(to.collapsed, collapsed);
    if (to.detail === cur && !changeCollapsed) {
      void vp.animateTo(to.view).then(done);
      return;
    }
    const v = vp.get();
    pending.current = { from: v, s: (v.s * DETAIL_K[cur]) / DETAIL_K[to.detail], anchor: { id: nodeIds.root }, after: () => { void vp.animateTo(to.view).then(done); } };
    if (changeCollapsed) setCollapsed(to.collapsed);
    if (to.detail !== cur) setDetail(to.detail);
  }, [closeCard, collapsed, vp]);
  /** Kullanıcı kamerayı kendisi oynatınca (sürükleme, tekerlek, tuş, denetim) filtre odağı bırakılır. */
  const releaseFilterFocus = useCallback(() => { filterFocused.current = null; }, []);
  const focusMatches = () => {
    if (!focusKey || !match) return;
    const hits = state.people.filter((p) => p.active && match(p));
    if (hits.length === 0) { filterFocused.current = null; return; } // hepsi soluk; kamera yerinde (ekran "eşleşen yok" der)
    const people = new Set(hits.map((p) => nodeIds.person(p.id)));
    const units = new Set(hits.map((p) => (p.unitId ? nodeIds.unit(p.unitId) : nodeIds.department(p.departmentId))));
    const deps = new Set(hits.map((p) => nodeIds.department(p.departmentId)));
    // eşleşenlerin ataları açılır (kullanıcının daralttığı dal eşleşme içeriyorsa)
    const open = new Set<string>();
    for (const id of people) for (let a = structure.parentOf.get(id) ?? null; a; a = structure.parentOf.get(a) ?? null) open.add(a);
    const nextCollapsed = [...collapsed].some((id) => open.has(id)) ? new Set([...collapsed].filter((id) => !open.has(id))) : collapsed;
    const layouts: Partial<Record<Detail, ReturnType<typeof layoutChart>>> = {};
    const layoutAt = (d: Detail) => (layouts[d] ??= layoutChart(state, { collapsed: nextCollapsed, detail: d, match, departmentColumns: deptCols, leafRows, stackDepartments }));
    const rectOf = (d: Detail, ids: Set<string>): Rect | null => {
      const L = layoutAt(d);
      let r: Rect | null = null;
      for (const n of L.nodes) {
        if (!ids.has(n.id)) continue;
        r = r ? { x: Math.min(r.x, n.x), y: Math.min(r.y, n.y), w: Math.max(r.x + r.w, n.x + n.w) - Math.min(r.x, n.x), h: Math.max(r.y + r.h, n.y + n.h) - Math.min(r.y, n.y) } : { x: n.x, y: n.y, w: n.w, h: n.h };
      }
      return r;
    };
    // ilk eşleşme: kişi düzeyinde en üstteki, aynı satırda en soldaki kart (küçük kümede kamera ona bakar)
    const firstOf = (): Rect | null => {
      const L = layoutAt('people');
      let f: Rect | null = null;
      for (const n of L.nodes) {
        if (!people.has(n.id)) continue;
        if (!f || n.y < f.y - 1 || (Math.abs(n.y - f.y) <= 1 && n.x < f.x)) f = { x: n.x, y: n.y, w: n.w, h: n.h };
      }
      return f;
    };
    const size = sizeRef.current;
    // Görünür tuval: sayfa kayıyorsa (kısa telefonda senaryo başlığı) tuvalin ekranın altında kalan kısmı alt pay
    // sayılır; ilk ekran bir eşleşme gösterir
    const box = chartEl.current?.getBoundingClientRect();
    const hidden = box ? Math.max(0, Math.round(box.bottom - window.innerHeight)) : 0;
    // Alt bant odaktan SONRAKİ hâline göre: yakınlaşınca şema sığmaz, mini harita (açıksa) hedef düzeyin kutusuyla görünür
    const padAt = (d: Detail): Pad => {
      const p = chartPad(size, {
        minimapH: overlayRef.current.isPhone || !showMinimap ? 0 : minimapBox(layoutAt(d).bounds).h + MINIMAP_CHROME,
        controlsH: overlayRef.current.showControls ? CONTROLS_H : 0,
        legendH: legendRef.current?.offsetHeight,
      });
      if (hidden > 0) p.bottom = Math.max(p.bottom, hidden + OVERLAY.edge);
      return p;
    };
    // kişi düzeyinin kutusu: eşleşen kişiler + üst birim (ya da departman) kartları; üst kart da ekranda kalır
    const rects = { people: rectOf('people', new Set([...people, ...units])), units: rectOf('units', units), departments: rectOf('departments', deps), first: firstOf() };
    const compact = window.matchMedia(TABLET_MQ).matches;
    const first = chooseFocus(rects, size, padAt('people'), lockedRef.current, { compact });
    if (!first) return;
    const again = first.detail === 'people' ? first : chooseFocus(rects, size, padAt(first.detail), lockedRef.current, { compact });
    const c = again && again.detail === first.detail ? again : first;
    if (!beforeFilter.current) beforeFilter.current = { view: vp.get(), detail: detailRef.current, collapsed, fitted: !vp.userMoved() };
    filterFocused.current = focusKey;
    moveTo({ detail: c.detail, collapsed: nextCollapsed, view: c.view });
  };
  refocusRef.current = focusMatches;
  useEffect(() => {
    if (!ready || focusKey === undefined) return;
    if (!focusKey || !match) {
      filterFocused.current = null;
      const saved = beforeFilter.current;
      beforeFilter.current = null;
      if (saved) moveTo(saved, () => { if (saved.fitted && !filterFocused.current) vp.markFitted(); });
      return;
    }
    focusMatches();
    // yalnız odak anahtarı değişince (filtre); arama yazmak ya da senaryo düzenlemesi kamerayı oynatmaz
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, focusKey]);

  useImperativeHandle(handleRef, () => ({
    fit: () => { releaseFilterFocus(); fit(false); },
    zoomBy: (f) => { releaseFilterFocus(); closeCard(); vp.zoomBy(f); },
    goTo,
    showNode,
  }), [fit, vp, goTo, showNode, closeCard, releaseFilterFocus]);

  // ---- Sürükle-bırak (senaryo düzenleme) ----
  const chartEl = useRef<HTMLDivElement | null>(null);
  const liveRef = useRef<HTMLParagraphElement>(null);
  /** aria-live duyurusu: aynı metin art arda da okunsun diye önce boşaltılır. */
  const announce = useCallback((msg: string) => {
    const el = liveRef.current;
    if (!el) return;
    el.textContent = '';
    requestAnimationFrame(() => { el.textContent = msg; });
  }, []);
  const nameOf = useCallback((id: string) => {
    const n = structure.byId.get(id);
    return (n ? cardOf({ id, kind: n.kind, refId: n.refId }).card?.name : null) ?? '';
  }, [structure, cardOf]);
  const describe = useCallback((body: OpBody) => {
    const e = editRef.current;
    return e ? describeOps(e.view, [{ id: 'drop', createdAt: '', createdBy: '', body }])[0]!.text : '';
  }, []);
  const expand = useCallback((id: string) => setCollapsed((c) => {
    if (!c.has(id)) return c;
    const next = new Set(c);
    next.delete(id);
    return next;
  }), []);
  const onDragBegin = useCallback(() => { closeCard(); setHoverId(null); }, [closeCard]);
  const detailK = useCallback(() => DETAIL_K[detailRef.current], []);
  const drag = useChartDrag({
    enabled: Boolean(edit),
    view: edit?.view ?? null,
    onDrop: edit?.onDrop ?? null,
    layoutRef, mvs, els, chartEl, vp, structure, reduce, detailK, nameOf, describe, onStart: onDragBegin, expand, announce,
  });
  const dragRef = useRef(drag);
  dragRef.current = drag;

  // Dokunmada uzun basış: basılı tutulan kart hafifçe kalkar (sürükleme 350 ms'de başlar); hareket ya da bırakma iptal.
  // Ortak işleyici (dragShared.ts); şemada seçeneksiz: kart içindeki düğmeler de ipucu verir, bağlam menüsü engellenmez.
  const pressCue = (e: ReactPointerEvent) => {
    if (!editRef.current) return;
    sharedPressCue(e);
  };

  // ---- Olaylar (temsilci) ----
  const nodeIdOf = (target: EventTarget | null): string | null => {
    const el = (target as HTMLElement | null)?.closest?.('[data-node-id]');
    return el ? el.getAttribute('data-node-id') : null;
  };

  const registerEl = useCallback((id: string, el: HTMLElement | null) => {
    if (el) els.current.set(id, el);
    else if (els.current.get(id)?.isConnected === false) els.current.delete(id);
  }, []);

  const onPointerOver = (e: ReactPointerEvent) => {
    if (e.pointerType === 'touch' || drag.isDragging()) return;
    const id = nodeIdOf(e.target);
    setHoverId(id);
    window.clearTimeout(hoverTimer.current);
    if (!id) return;
    if (card?.open && card.id === id) return;
    const host = e.currentTarget as HTMLElement;
    hoverTimer.current = window.setTimeout(() => {
      if (host.closest('[data-moving]') || host.dataset.panning) return;
      setCard({ id, open: true });
    }, OPEN_DELAY_MS);
  };
  const onPointerLeave = () => {
    window.clearTimeout(hoverTimer.current);
    setHoverId(null);
  };

  const onClick = (e: ReactMouseEvent) => {
    const id = nodeIdOf(e.target);
    const action = (e.target as HTMLElement).closest?.('[data-action="expand"]');
    if (!id) {
      select(null);
      closeCard();
      return;
    }
    setFocusId(id);
    if (action) {
      reveal(id);
      return;
    }
    select(id);
    if (lastPointer.current === 'touch') openCard(id);
  };
  const onDoubleClick = (e: ReactMouseEvent) => {
    const id = nodeIdOf(e.target);
    if (!id || (e.target as HTMLElement).closest?.('[data-action="expand"]')) return;
    e.preventDefault();
    toggle(id);
  };
  const onBlur = (e: ReactFocusEvent) => {
    if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) {
      hasFocus.current = false;
      setTreeFocused(false);
    }
  };
  const onFocus = (e: ReactFocusEvent) => {
    hasFocus.current = true;
    setTreeFocused(true);
    const id = nodeIdOf(e.target);
    if (!id || (e.target as HTMLElement).dataset.nodeId !== id) return;
    setFocusId(id);
    if (skipFollow.current === id) {
      skipFollow.current = null;
      return;
    }
    const el = e.target as HTMLElement;
    // yalnız kullanıcının klavye odağı kartı açar; koddan taşınan odak sessiz (quietFocus.ts)
    if (!quietFocus().opensCard(el)) return;
    const r = rectOf(id);
    openCardWhenSettled(id, r ? vp.focus(r) : Promise.resolve());
  };
  const onKeyDown = (e: ReactKeyboardEvent) => {
    const id = nodeIdOf(e.target);
    // sürüklemenin klavye algılayıcısı tuşu işlediyse (bırak / iptal) ağaç gezinmesi yapılmaz
    if (!id || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || drag.isDragging()) return;
    if (NAV_KEYS.includes(e.key)) {
      e.preventDefault();
      const to = navTarget(layoutRef.current.nodes, id, e.key);
      if (to) {
        closeCard();
        setFocusId(to);
        focusRequest.current = to;
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggle(id);
    } else if ((e.key === 'e' || e.key === 'E') && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && nodeActions) {
      // E: ilk eylem (Düzenle). Ctrl/Cmd/Alt+E tarayıcıya kalır (yukarıdaki erken dönüş; burada da açık).
      const n = byId.get(id);
      const first = n ? nodeActions({ id, kind: n.kind, refId: n.refId })?.[0] : undefined;
      if (first) {
        e.preventDefault();
        closeCard();
        first.onActivate();
      }
    }
  };

  // ---- Çizim listesi ----
  const rendered = useMemo(() => {
    if (!ready) return [] as { node: LaidOutNode; exiting: boolean }[];
    const keep = new Set(vis.nodes);
    keep.add(effectiveFocus);
    if (drag.session) keep.add(drag.session.srcId);
    if (selectedId) keep.add(selectedId);
    if (card) keep.add(card.id);
    const out: { node: LaidOutNode; exiting: boolean }[] = [];
    for (const n of layout.nodes) if (keep.has(n.id)) out.push({ node: n, exiting: false });
    for (const g of ghosts.current.values()) if (!byId.has(g.id) && mvs.current.has(g.id)) out.push({ node: g, exiting: true });
    return out;
    // ghostTick: hayalet listesi ref'te
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, layout, byId, vis, effectiveFocus, selectedId, card, ghostTick, drag.session]);
  const renderedIds = useMemo(() => new Set(rendered.map((r) => r.node.id)), [rendered]);
  // Kesikli (kap dışı yönetici) bağı yalnız etkin düğümde: üzerine gelinen, odaktaki, seçili, kartı açık
  const activeIds = useMemo(() => {
    const a = new Set<string>();
    if (hoverId) a.add(hoverId);
    if (treeFocused) a.add(effectiveFocus);
    if (selectedId) a.add(selectedId);
    if (card?.open) a.add(card.id);
    return a;
  }, [hoverId, treeFocused, effectiveFocus, selectedId, card]);
  const edges = useMemo(
    () => (ready ? shownEdges(layout.edges, activeIds, allLinks).filter((e) => vis.edges.has(e.id) || renderedIds.has(e.from) || renderedIds.has(e.to)) : []),
    [ready, layout, vis, renderedIds, activeIds, allLinks],
  );
  const dimmedEdge = useCallback((e: { from: string; to: string }) => Boolean(byId.get(e.to)?.dimmed || byId.get(e.from)?.dimmed), [byId]);

  const cardData = card ? cardOf(byId.get(card.id) ?? { id: card.id, kind: 'root', refId: null }).card : null;
  const anchor = useMemo<RefObject<HTMLElement | null>>(() => {
    const id = card?.id;
    return { get current() { return id ? els.current.get(id) ?? null : null; }, set current(_v) { /* salt okunur */ } };
  }, [card?.id]);
  const vpBind = vp.bind; // useState ayarlayıcısı: kararlı
  const bindChart = useCallback((el: HTMLDivElement | null) => { chartEl.current = el; vpBind(el); }, [vpBind]);
  // dokunmatikte bilgi kartında "Dalı aç / kapat" düğmesi (çift tık ve Enter aynen çalışır)
  const branch = useMemo(() => {
    if (!coarse || !card) return null;
    const n = byId.get(card.id);
    const label = n ? branchButtonLabel(toggleAction(n, info.get(n.id)?.expanded, detail)) : null;
    const id = card.id;
    return label ? { label, onActivate: () => toggle(id) } : null;
  }, [coarse, card, byId, info, detail, toggle]);
  const onCardOpenChange = useCallback((open: boolean) => { if (!open) closeCard(); }, [closeCard]);
  // kart eylemi kartı kapatır (açılan iletişim kutusu kartın altında kalmasın)
  const cardActions = useMemo(() => {
    if (!nodeActions || !card) return null;
    const n = byId.get(card.id);
    const list = n ? nodeActions({ id: n.id, kind: n.kind, refId: n.refId }) : null;
    return list ? list.map((a) => ({ ...a, onActivate: () => { closeCard(); a.onActivate(); } })) : null;
  }, [nodeActions, card, byId, closeCard]);

  // gösterge kesikli çizgiyi yalnız ekranda kesikli bir bağ varken açıklar (seçili/üzerine gelinen kişide)
  const hasDashed = edges.some((e) => e.style === 'dashed');
  // anahtar yalnız bu görünümde kesikli (kap dışı yönetici) bağ varken: kişi düzeyi
  const anyDashed = useMemo(() => layout.edges.some((e) => e.style === 'dashed'), [layout]);

  return (
    <DragDropProvider sensors={DRAG_SENSORS} plugins={DRAG_PLUGINS} {...drag.handlers}>
    <div
      className="chart"
      ref={bindChart}
      data-detail={detail}
      data-edit={edit ? 'true' : undefined}
      onPointerDownCapture={releaseFilterFocus}
      onWheelCapture={releaseFilterFocus}
      onKeyDownCapture={releaseFilterFocus}
    >
      <div
        className="chart__tree"
        role="tree"
        aria-label={t('chart.treeLabel', { root: state.rootName })}
        aria-describedby={helpId}
        onPointerDown={(e) => { lastPointer.current = e.pointerType; pressCue(e); }}
        onPointerOver={onPointerOver}
        onPointerLeave={onPointerLeave}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
        onFocus={onFocus}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
      >
        <motion.div className="chart__layer" style={{ x: vp.x, y: vp.y, scale: vp.scale, originX: 0, originY: 0 }}>
          <Edges edges={edges} ends={endOf} dimmed={dimmedEdge} scale={vp.scale} />
          {rendered.map(({ node, exiting }) => {
            const m = mvs.current.get(node.id)!;
            const c = cardOf(node);
            const mark = diff?.get(node.id);
            const canDrag = Boolean(edit) && !exiting && sourceOfNode(node.id) !== null && mark !== 'removed' && mark !== 'ghost';
            const dragRole = drag.session?.srcId === node.id ? drag.session.role : null;
            return (
              <ChartNode
                key={node.id}
                node={node}
                mv={m}
                info={exiting ? undefined : info.get(node.id)}
                card={c.card}
                srLabel={c.sr}
                tone={toneOf(node.id)}
                focusable={!exiting && node.id === effectiveFocus}
                selected={!exiting && node.id === selectedId}
                exiting={exiting}
                registerEl={registerEl}
                draggable={canDrag}
                dropState={drag.session?.validity.get(node.id) ?? null}
                dragRole={dragRole}
                diff={mark}
              />
            );
          })}
          {drag.overlay && <DragCard overlay={drag.overlay} mv={drag.mv} cardRef={drag.cardRef} />}
        </motion.div>
      </div>
      <p id={helpId} className="sr-only">{t('chart.keyboardHelp')}{edit ? ` ${t('dnd.keyboardHelp')}` : ''}{nodeActions ? ` ${t('live.keyHelp')}` : ''}</p>
      <p className="sr-only" aria-live="polite" aria-atomic="true" ref={liveRef} />

      <div className="chart__legend" ref={legendRef}>
        <span className="chart__detail" role="status">
          <span className="chart__detail-label">{t('chart.detailLabel')}</span>
          <span className="sr-only">{t('chart.detailAnnounce', { level: t(`chart.detail.${detail}`) })}</span>
          <span aria-hidden="true">{t(`chart.detail.${detail}`)}</span>
        </span>
        {hasDashed && (
          <span className="chart__legend-item">
            <svg width="28" height="8" aria-hidden="true" focusable="false"><path d="M1 4H27" className="edge edge--dashed" /></svg>
            {t('chart.legendDashed')}
          </span>
        )}
        {anyDashed && (
          <button
            type="button"
            role="switch"
            aria-checked={allLinks}
            className="chart__switch"
            onClick={() => setAllLinks((v) => !v)}
          >
            <span className="chart__switch-track" aria-hidden="true"><span className="chart__switch-thumb" /></span>
            {t('chart.showAllLinks')}
          </button>
        )}
      </div>

      {showControls && (
        <div className="chart__controls" role="group" aria-label={t('chart.controls')}>
          <button type="button" className="icon-button" aria-label={t('chart.zoomOut')} title={`${t('chart.zoomOut')} (−)`} onClick={() => { closeCard(); vp.zoomBy(0.8); }}>
            <Icon name="minus" size={18} />
          </button>
          <button type="button" className="icon-button" aria-label={t('chart.zoomIn')} title={`${t('chart.zoomIn')} (+)`} onClick={() => { closeCard(); vp.zoomBy(1.25); }}>
            <Icon name="plus" size={18} />
          </button>
          <button type="button" className="icon-button" aria-label={t('chart.fit')} title={t('chart.fitTitle')} onClick={() => fit(false)}>
            <Icon name="fit" size={18} />
          </button>
          {!isPhone && onToggleMinimap && (
            <button
              type="button"
              className="icon-button"
              aria-label={showMinimap ? t('chart.minimapHide') : t('chart.minimapShow')}
              title={showMinimap ? t('chart.minimapHide') : t('chart.minimapShow')}
              onClick={onToggleMinimap}
            >
              <Icon name="minimap" size={18} />
            </button>
          )}
        </div>
      )}

      {minimapVisible && (
        <Minimap
          layout={layout}
          x={vp.x}
          y={vp.y}
          scale={vp.scale}
          size={vp.size}
          tones={tones}
          deptOf={deptOf}
          onCenter={(p) => {
            closeCard();
            const v = vp.get();
            vp.set({ s: v.s, x: vp.size.w / 2 - v.s * p.x, y: vp.size.h / 2 - v.s * p.y });
          }}
        />
      )}

      {card && cardData && (
        <HoverCard
          key={card.id}
          anchor={anchor}
          open={card.open}
          onOpenChange={onCardOpenChange}
          placement={isPhone ? 'bottom' : 'right'}
          className="hovercard--node"
          boundary={isPhone ? undefined : chartEl}
          minSpace={isPhone ? PHONE_CARD_MIN : undefined}
          topInset={isPhone ? railBottom : undefined}
          dismissOnTap
        >
          <NodeCard data={cardData} toggleHint={(byId.get(card.id)?.hiddenChildCount ?? 0) > 0 || info.get(card.id)?.expanded === true} branch={branch} actions={cardActions} />
        </HoverCard>
      )}
    </div>
    </DragDropProvider>
  );
}
