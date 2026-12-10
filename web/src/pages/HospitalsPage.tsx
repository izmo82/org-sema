// /hastaneler: hastane kadroları. Hastane başına bir sütun (kadro hastanesine göre etkin kişiler; departman → birim
// grupları), başlıkta kişi sayısı, "Kadro maliyeti (12 ay)" ve "Efor payı maliyeti (12 ay)". Canlı yapı ya da açık senaryo
// (`?senaryo=<id>`). Yazma yalnız senaryo taslağında ve yöneticide (canEdit): kişi satırı ya da birim başlığı başka
// sütuna sürüklenir (setPayrollHospital), "Başka hastaneye taşı…" seçicisi aynı işi sürüklemesiz yapar, "Eforu düzenle…"
// tek setEffort işlemi gönderir, "ARGE süresi…" setRd işlemi ekler. Canlıda iki rol de tam kadroyu görür (kısa ipucu +
// senaryo seçici); yöneticinin canlı satır menüsünde yalnız "ARGE süresi…" vardır (PATCH /api/people/:id { rdBp }, hemen).
// Hastane sırası (yönetici, canlıda da senaryoda da: hastane ana verisi): başlıktaki tutamaçtan sürükle-bırak
// (useColumnDrag; kişi sürüklemesinden ayrı) ya da sütun menüsünde "Sola taşı" / "Sağa taşı"; iyimser sıra + PUT
// /api/hospitals/order (useColumnOrder), hata olursa geri döner. Kullanıcı rolünde tutamaç, taşıma ve satır menüsü yok.
// Yerleşim: ≥1025 sütunlar yan yana; 721–1024 yatay kayar (yakın tutunma); ≤720 tek sütun + hastane seçici.
// Tutarlar kuruş tamsayıdan fmt ile; hiçbir tutar URL'ye, depoya ya da günlüğe yazılmaz.
import { DragDropProvider } from '@dnd-kit/react';
import { applyOps, type EffortShare, type Hospital, type Id, type OpBody, type Person, type ScenarioOp } from '@os/domain';
import { useQueryClient } from '@tanstack/react-query';
import { LayoutGroup, motion, useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { api, describeError } from '../api.ts';
import { Empty, Select, Skeleton } from '../components/Data.tsx';
import { CHANGES_ICON, Icon } from '../components/Icon.tsx';
import { ParamsBand } from '../components/ParamsBand.tsx';
import { MenuButton, type MenuItem } from '../components/Menu.tsx';
import { BarActions, BarScope, ScenarioMode } from '../components/Shell.tsx';
import { carriedSearch } from '../components/shellModel.ts';
import { useToast } from '../components/Toast.tsx';
import { DragCard } from '../chart/DragCard.tsx';
import { pressCue } from '../chart/dragShared.ts';
import { useMedia } from '../chart/OrgChart.tsx';
import { pickPayrollParams } from '../chart/payrollYear.ts';
import { departmentTones } from '../chart/tones.ts';
import { DRAG_PLUGINS, DRAG_SENSORS } from '../chart/useChartDrag.ts';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { reducedTransition, springs } from '../motion.ts';
import { useSession } from '../session.tsx';
import { ChangeList } from '../scenario/ChangeList.tsx';
import { useCostZeroToggle } from '../scenario/CostZero.tsx';
import { costZeroPending } from '../scenario/costZero.ts';
import { keys, paramsForYear } from '../scenario/data.ts';
import { DiffStrip } from '../scenario/DiffStrip.tsx';
import { describeOps } from '../scenario/model.ts';
import { ScenarioSwitcher, useScenarioPhoneCommands } from '../scenario/ScenarioBar.tsx';
import { ScenarioProvider, useScenario } from '../scenario/ScenarioContext.tsx';
import { ApproveDialog, ArchiveDialog } from '../scenario/ScenarioDialogs.tsx';
import { buildBoard, type BoardColumn, effortKeptPeople, groupsOpenByDefault, hospitalBarCommands, hospitalsEmptyState } from '../hospitals/board.ts';
import { EffortEditor } from '../hospitals/EffortEditor.tsx';
import { HospitalColumn } from '../hospitals/HospitalColumn.tsx';
import { moveHospital, sortByOrder } from '../hospitals/hospitalOrder.ts';
import { dragPersonIds, type HospitalDrag } from '../hospitals/hospitalDnd.ts';
import { MoveDialog } from '../hospitals/MoveDialog.tsx';
import { RdDialog } from '../hospitals/RdDialog.tsx';
import type { RosterCtx } from '../hospitals/RosterGroup.tsx';
import { esc } from '../hospitals/dragDom.ts';
import { enterTransition } from '../hospitals/entry.ts';
import { useColumnDrag } from '../hospitals/useColumnDrag.ts';
import { useColumnOrder } from '../hospitals/useColumnOrder.ts';
import { useHospitalDrag } from '../hospitals/useHospitalDrag.ts';
import { useDistributorToggle } from '../allocation/DistributorToggle.tsx';
import { closedNotice } from '../scenario/closedNotice.ts';
import { useLiveEdits } from './admin/useLiveEdits.tsx';

/** Sayfa antetin altından ekranın sonuna kadar: üst kenar ölçülür (antet telefonda iki satıra sarar). */
function useFillHeight() {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => el.style.setProperty('--hosp-top', `${Math.max(0, Math.round(el.getBoundingClientRect().top + window.scrollY))}px`);
    measure();
    const ro = new ResizeObserver(measure);
    const bar = document.querySelector('.title-block');
    if (bar) ro.observe(bar);
    window.addEventListener('resize', measure);
    return () => { ro.disconnect(); window.removeEventListener('resize', measure); };
  }, []);
  return ref;
}

/** Değişiklik listesi paneli yalnız çok geniş ekranda (≥1600 px) açık başlar: dört sütun panelle birlikte sığsın. */
const wideScreen = () => typeof window !== 'undefined' && window.matchMedia('(min-width: 1600px)').matches;

type DialogName = 'approve' | 'archive' | null;

export function HospitalsPage() {
  return (
    <ScenarioProvider>
      <HospitalsScreen />
    </ScenarioProvider>
  );
}

function HospitalsScreen() {
  const { isAdmin } = useSession();
  const toast = useToast();
  const sc = useScenario();
  const reduce = useReducedMotion() ?? false;
  const phone = useMedia('(max-width: 720px)');
  const fillRef = useFillHeight();
  const boardRef = useRef<HTMLDivElement>(null);
  const liveRef = useRef<HTMLParagraphElement>(null);
  const helpId = useId();
  const [overrides, setOverrides] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const [current, setCurrent] = useState(0);
  const [moving, setMoving] = useState<HospitalDrag | null>(null);
  const [effortOf, setEffortOf] = useState<Id | null>(null);
  const [rdOf, setRdOf] = useState<Id | null>(null);
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<DialogName>(null);
  const [busy, setBusy] = useState(false);
  const [changesOpen, setChangesOpen] = useState(wideScreen);
  const reveal = useRef<{ selector: string; focus: boolean } | null>(null);
  /**
   * Sırası değişen sütun: yeni çizimden sonra görünür alana getirilir. Taşınan sütunun DOM düğümü yeniden yerleştirilince
   * içindeki odak düşer: menüden ya da tutamaçtan (ok tuşu) gelindiyse odak aynı denetime döner (`refocus` seçicisi).
   */
  const revealColumn = useRef<{ id: Id; refocus: string | null } | null>(null);
  // Değişiklik listesinden gidişte yeni bir çizim ister (açılacak grup zaten açıksa da düzen etkisi çalışsın)
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  /** Pano ilk kez çizildi mi: ondan sonra doğan satır/grup/bölüm açılarak girer (entry.ts), ilk yüklemede girmez. */
  const ready = useRef(false);
  const phoneCmds = useScenarioPhoneCommands();
  const { pathname, search } = useLocation();
  const distributor = useDistributorToggle();
  // Hastane düzelt / ekle (yönetici; canlı ana veri, senaryoda da: dağıtıcı işareti gibi)
  const liveEdits = useLiveEdits();
  const editHospital = useCallback((h: Hospital) => liveEdits.open({ kind: 'hospital', id: h.id }), [liveEdits.open]);
  const { live, paramsRows, scenario, shown, view, canEdit, diff } = sc;
  const state = shown?.state ?? live;
  const picked = useMemo(() => (paramsRows ? pickPayrollParams(paramsRows) : null), [paramsRows]);
  const scenarioParams = scenario ? paramsForYear(paramsRows, scenario.paramsYear) : null;
  const built = useMemo(() => (state ? buildBoard(state, shown?.costs ?? null, shown?.summary ?? null) : null), [state, shown]);
  // Sütun sırası kaydı sürerken pano iyimser sırayla çizilir (useColumnOrder)
  const colOrder = useColumnOrder();
  const board = useMemo((): readonly BoardColumn[] | null => (built ? sortByOrder(built, colOrder.pending, (c) => c.hospital.id) : null), [built, colOrder.pending]);
  const order = useMemo(() => board?.map((c) => c.hospital.id) ?? [], [board]);
  const canMove = order.length > 1;
  const headcount = useMemo(() => new Map(board?.map((c) => [c.hospital.id, c.headcount]) ?? []), [board]);
  const tones = useMemo(() => (state ? departmentTones(state.departments) : new Map()), [state]);
  const hospitalsById = useMemo(() => new Map(state?.hospitals.map((h) => [h.id, h]) ?? []), [state]);
  const livePayroll = useMemo(() => (scenario && live ? new Map(live.people.map((p) => [p.id, p.payrollHospitalId])) : null), [scenario, live]);
  const kept = useMemo(() => (scenario && view ? effortKeptPeople(view, sc.ops, sc.results) : new Set<Id>()), [scenario, view, sc.ops, sc.results]);
  const activePeople = useMemo(() => state?.people.filter((p) => p.active).length ?? 0, [state]);
  useEffect(() => { if (board && board.length > 0) ready.current = true; }, [board]);

  const isOpen = useCallback((h: Id, key: string) => overrides.get(`${h}|${key}`) ?? groupsOpenByDefault(headcount.get(h) ?? 0), [overrides, headcount]);
  const onToggle = useCallback((h: Id, key: string) => setOverrides((m) => new Map(m).set(`${h}|${key}`, !(m.get(`${h}|${key}`) ?? groupsOpenByDefault(headcount.get(h) ?? 0)))), [headcount]);
  const allKeys = useMemo(() => board?.flatMap((c) => c.departments.flatMap((d) => d.groups.map((g) => [c.hospital.id, g.key] as const))) ?? [], [board]);
  const anyOpen = allKeys.some(([h, k]) => isOpen(h, k));
  const toggleAll = useCallback(() => setOverrides(new Map(allKeys.map(([h, k]) => [`${h}|${k}`, !anyOpen]))), [allKeys, anyOpen]);
  const openGroup = (h: Id, key: string) => setOverrides((m) => (m.get(`${h}|${key}`) === true ? m : new Map(m).set(`${h}|${key}`, true)));

  const announce = useCallback((msg: string) => {
    const el = liveRef.current;
    if (!el) return;
    el.textContent = '';
    requestAnimationFrame(() => { el.textContent = msg; });
  }, []);

  /** İşlemin insan dilinde anlatımı; efor korunuyorsa uyarıyla. */
  const describe = useCallback((body: OpBody) => {
    if (!view) return '';
    const op: ScenarioOp = { id: 'preview', createdAt: '', createdBy: '', body };
    const text = describeOps(view, [op])[0]?.text ?? '';
    const res = applyOps(view, [op]).results[0];
    return res?.ok && res.warning === 'effortKept' ? t('hospitals.droppedKept', { text, warning: t('opWarn.effortKept') }) : text;
  }, [view]);

  const showColumn = useCallback((id: Id, instant: boolean) => {
    const b = boardRef.current;
    const col = b?.querySelector<HTMLElement>(`[data-column-id="${esc(id)}"]`);
    if (!b || !col) return;
    const br = b.getBoundingClientRect();
    const cr = col.getBoundingClientRect();
    let left = b.scrollLeft;
    if (cr.left < br.left) left += cr.left - br.left;
    else if (cr.right > br.right) left += Math.min(cr.right - br.right, cr.left - br.left);
    if (left !== b.scrollLeft) b.scrollTo({ left, behavior: instant || reduce ? 'instant' : 'smooth' });
  }, [reduce]);

  /** Taşıma: hedefte ilgili grup açılır (iniş görünsün), işlem senaryoya eklenir; yazma sonucu döner. */
  const commit = useCallback((body: OpBody, src: HospitalDrag, target: Id) => {
    if (view && body.kind === 'setPayrollHospital') {
      const people = new Map(view.people.map((p) => [p.id, p]));
      const keys = new Set(dragPersonIds(view, src).map((id) => { const p = people.get(id); return p ? p.unitId ?? `dep:${p.departmentId}` : ''; }));
      if (src.kind === 'person' || isOpen(src.hospitalId, src.unitId)) for (const k of keys) if (k) openGroup(target, k);
    }
    return sc.addOp(body);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, isOpen, sc.addOp]);

  const sourceName = useCallback((src: HospitalDrag) => {
    if (!view) return '';
    if (src.kind === 'person') {
      const p = view.people.find((x) => x.id === src.id);
      return p ? `${p.firstName} ${p.lastName}`.trim() : '';
    }
    const u = view.units.find((x) => x.id === src.unitId);
    return t('hospitals.dragUnit', { unit: u?.name ?? '', n: fmt.count(dragPersonIds(view, src).length) });
  }, [view]);

  const drag = useHospitalDrag({
    enabled: canEdit && canMove,
    view,
    boardRef,
    order,
    reduce,
    hospitalName: (id) => hospitalsById.get(id)?.name ?? '',
    sourceName,
    describe,
    announce,
    commit,
    showColumn,
  });
  const { afterCommit } = drag;
  // Her çizimden sonra: bekleyen iniş (kopya yeni satıra oturur), sırası değişen sütun ve değişiklik listesinden istenen satır
  useLayoutEffect(() => {
    afterCommit();
    const movedCol = revealColumn.current;
    if (movedCol) {
      revealColumn.current = null;
      showColumn(movedCol.id, false);
      const col = boardRef.current?.querySelector<HTMLElement>(`[data-column-id="${esc(movedCol.id)}"]`);
      const ae = document.activeElement;
      if (col && movedCol.refocus && (!ae || ae === document.body || !ae.isConnected)) col.querySelector<HTMLElement>(movedCol.refocus)?.focus({ preventScroll: true });
    }
    const r = reveal.current;
    if (!r) return;
    const els = [...(boardRef.current?.querySelectorAll<HTMLElement>(r.selector) ?? [])];
    const el = els[0];
    if (!el) return;
    reveal.current = null;
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: reduce ? 'instant' : 'smooth' });
    for (const x of els) {
      x.dataset.flash = '1';
      window.setTimeout(() => { delete x.dataset.flash; }, 1600);
    }
    if (r.focus && el.tabIndex >= 0) el.focus({ preventScroll: true });
  });

  const pickMove = useCallback((src: HospitalDrag, target: Id) => {
    setMoving(null);
    // iletişim kutusu kapanıp odak geri döndükten sonra uçuş başlar; bildirim yazma başarılı olunca (saveEffort gibi).
    // Anlatım işlemden önceki görünümle kurulur ("A → B").
    requestAnimationFrame(() => {
      const r = drag.flyMove(src, target);
      if (!r) return;
      const text = describe(r.body);
      void r.done.then((ok) => { if (ok) toast.show(t('dnd.dropped', { text }), 'success'); });
    });
  }, [drag.flyMove, describe, toast]);

  const saveEffort = useCallback((personId: Id, effort: EffortShare[]) => {
    setEffortOf(null);
    const p = view?.people.find((x) => x.id === personId);
    void sc.addOp({ kind: 'setEffort', personId, effort }).then((ok) => {
      if (ok && p) toast.show(t('effort.saved', { name: `${p.firstName} ${p.lastName}`.trim() }), 'success');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, sc.addOp, toast]);

  // ARGE süresi (satır menüsü): senaryo taslağında setRd işlemi, canlıda (yönetici, senaryo kapalı) hemen yazılır
  const rdMode: 'live' | 'scenario' | null = canEdit ? 'scenario' : liveEdits.enabled ? 'live' : null;
  const rdHospitalName = useMemo(() => state?.hospitals.find((h) => h.isRd === true)?.name ?? null, [state]);
  const rdPerson = rdOf && rdMode ? ((rdMode === 'scenario' ? view : live)?.people.find((p) => p.id === rdOf && p.active) ?? null) : null;
  const onRd = useCallback((p: Person) => setRdOf(p.id), []);
  const saveRd = useCallback(async (p: Person, rdBp: number): Promise<string | null> => {
    const name = `${p.firstName} ${p.lastName}`.trim();
    if (rdMode === 'scenario') {
      void sc.addOp({ kind: 'setRd', personId: p.id, rdBp }).then((ok) => { if (ok) toast.show(t('rdDialog.added', { name }), 'success'); });
      return null;
    }
    try {
      await api.send('PATCH', `/api/people/${encodeURIComponent(p.id)}`, { rdBp });
      await qc.invalidateQueries({ queryKey: keys.org });
      toast.show(t('rdDialog.saved', { name }), 'success');
      return null;
    } catch (e) {
      void qc.invalidateQueries({ queryKey: keys.org });
      return describeError(e);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rdMode, sc.addOp, qc, toast]);

  // Hastane sırası (yönetici; canlı ana veri, senaryoda da): menüden bir adım ya da tutamaçtan sürükle-bırak
  const canReorder = liveEdits.hospitals && order.length > 1;
  const applyOrder = useCallback((next: Id[], movedId: Id) => {
    colOrder.save(next);
    const pos = next.indexOf(movedId);
    announce(t('hospitals.colMoved', { name: hospitalsById.get(movedId)?.name ?? '', pos: fmt.count(pos + 1) }));
    if (phone) setCurrent(pos);
    // Odak taşınan sütundaysa (menü öğesi, menü düğmesi ya da tutamaç) yeni çizimden sonra aynı denetime döner
    const ae = document.activeElement as HTMLElement | null;
    const inCol = ae?.closest<HTMLElement>('[data-column-id]')?.dataset.columnId === movedId;
    revealColumn.current = { id: movedId, refocus: !inCol ? null : ae?.closest('.hosp-col__grip') ? '.hosp-col__grip' : '.hosp-col__menu .menu__trigger--icon' };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colOrder.save, announce, hospitalsById, phone]);
  const moveColumn = useCallback((h: Hospital, dir: -1 | 1) => {
    const next = moveHospital(order, h.id, dir);
    if (next.indexOf(h.id) !== order.indexOf(h.id)) applyOrder(next, h.id);
  }, [order, applyOrder]);
  const colDrag = useColumnDrag({ enabled: canReorder, boardRef, order, onDrop: applyOrder });
  const onGripDown = useCallback((e: Parameters<typeof colDrag.onGripDown>[0], h: Hospital) => colDrag.onGripDown(e, h.id), [colDrag.onGripDown]);

  const toggleCostZero = useCostZeroToggle();
  const costZeroBusy = useMemo(() => costZeroPending(sc.ops, sc.pending), [sc.ops, sc.pending]);
  const onCostZero = useCallback((p: Person, on: boolean) => {
    const name = `${p.firstName} ${p.lastName}`.trim();
    void toggleCostZero(p, on).then((ok) => { if (ok) toast.show(t(on ? 'costZero.on' : 'costZero.off', { name }), 'success'); });
  }, [toggleCostZero, toast]);
  const zeroedMap = shown?.zeroed ?? null;

  const layoutTransition = reduce ? reducedTransition : springs.gentle;
  const enter = useMemo(() => enterTransition(reduce), [reduce]);
  const entering = useCallback(() => ready.current, []);
  const onMove = useCallback((src: HospitalDrag) => {
    if (canMove) setMoving(src);
    else toast.show(t('hospitals.moveNone'), 'error');
  }, [canMove, toast]);
  const ctxFor = useMemo(() => (hospitalId: Id): RosterCtx => ({
    hospitalId, canEdit, canMove, tones, hospitals: hospitalsById, livePayroll, kept, helpId, layoutTransition,
    enterTransition: enter, entering, onMove, onEffort: setEffortOf,
    zeroed: zeroedMap, costZeroPending: costZeroBusy, ...(canEdit ? { onCostZero } : {}), ...(rdMode ? { onRd } : {}),
  }), [canEdit, canMove, tones, hospitalsById, livePayroll, kept, helpId, layoutTransition, enter, entering, onMove, zeroedMap, costZeroBusy, onCostZero, rdMode, onRd]);
  const ctxs = useMemo(() => new Map(order.map((id) => [id, ctxFor(id)])), [order, ctxFor]);

  // Telefonda gösterilen sütun: kaydırma konumundan; seçici kaydırır
  const onBoardScroll = () => {
    const b = boardRef.current;
    if (!phone || !b || b.clientWidth === 0) return;
    const cols = [...b.querySelectorAll<HTMLElement>('[data-column-id]')];
    let i = 0;
    cols.forEach((c, k) => { if (Math.abs(c.offsetLeft - b.scrollLeft) < Math.abs(cols[i]!.offsetLeft - b.scrollLeft)) i = k; });
    if (i !== current) setCurrent(i);
  };
  const pickColumn = (i: number) => {
    setCurrent(i);
    const id = order[i];
    if (id) showColumn(id, false);
  };
  useEffect(() => { if (current >= order.length && order.length > 0) setCurrent(0); }, [current, order.length]);

  const onShowChange = useCallback((nodeId: string) => {
    if (!state) return;
    if (nodeId.startsWith('per:')) {
      const p = state.people.find((x) => x.id === nodeId.slice(4));
      if (!p || !p.active) return;
      openGroup(p.payrollHospitalId, p.unitId ?? `dep:${p.departmentId}`);
      reveal.current = { selector: `[data-column-id="${esc(p.payrollHospitalId)}"] [data-drag-id="${esc(nodeId)}"]`, focus: canEdit };
      if (phone) setCurrent(Math.max(0, order.indexOf(p.payrollHospitalId)));
      showColumn(p.payrollHospitalId, false);
    } else if (nodeId.startsWith('unit:')) {
      // birim: üyelerinin bulunduğu hastanelerde grup açılır; ilk hastanenin sütunu gösterilir (telefonda ona geçilir),
      // o hastanedeki bütün üyeler vurgulanır (grup başlığı ve satırlar)
      const unitId = nodeId.slice(5);
      const members = state.people.filter((p) => p.active && p.unitId === unitId);
      const first = members[0]?.payrollHospitalId ?? null;
      for (const h of new Set(members.map((p) => p.payrollHospitalId))) openGroup(h, unitId);
      if (first) {
        const col = `[data-column-id="${esc(first)}"]`;
        const ids = members.filter((p) => p.payrollHospitalId === first).map((p) => `${col} [data-drag-id="per:${esc(p.id)}"]`);
        reveal.current = { selector: [`${col} [data-drag-id^="grp:"][data-drag-id$=":${esc(unitId)}"]`, ...ids].join(', '), focus: false };
        if (phone) setCurrent(Math.max(0, order.indexOf(first)));
        showColumn(first, false);
      }
    }
    redraw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, canEdit, phone, order, showColumn]);

  const [approveStale, setApproveStale] = useState(false);
  const approve = async () => {
    setBusy(true);
    const r = await sc.approve();
    setBusy(false);
    // Senaryo kutu açıkken değişti: kutu yenilenmiş listeyle açık kalır, uyarı gösterir; kullanıcı yeniden onaylar (F-B1).
    if (r === 'stale') { setApproveStale(true); return; }
    setApproveStale(false);
    setDialog(null);
    if (r === 'conflicts') setChangesOpen(true);
  };
  const archive = async () => {
    setBusy(true);
    await sc.archive();
    setBusy(false);
    setDialog(null);
  };

  const loading = sc.loading || (sc.requestedId && !scenario && !sc.notFound);
  const showChanges = Boolean(scenario && changesOpen && live);
  const editPerson = effortOf && view ? view.people.find((p) => p.id === effortOf) ?? null : null;
  const bar = hospitalBarCommands(activePeople, liveEdits.hospitals);
  // hastane yok (fix round 2 N2): yerinde Hastane ekle ve Excel içe aktarma; kullanıcıya salt okunur açıklama
  const hospEmpty = state ? hospitalsEmptyState({ hospitals: state.hospitals.length, isAdmin, canAdd: liveEdits.hospitals }) : null;
  const hospitalsEmpty = hospEmpty && (
    <Empty
      title={t(hospEmpty.title)}
      action={hospEmpty.actions.length > 0 ? (
        <>
          {hospEmpty.actions.includes('addHospital') && (
            <button type="button" className="button button--secondary" onClick={() => liveEdits.open({ kind: 'hospital', id: null })}>
              <Icon name="plus" size={16} />{t('entity.hospitalAdd')}
            </button>
          )}
          {hospEmpty.actions.includes('import') && <Link className="button button--secondary" to="/yonetim/ice-aktar"><Icon name="import" size={16} />{t('chart.emptyAction')}</Link>}
        </>
      ) : undefined}
    >
      <p>{t(hospEmpty.body)}</p>
    </Empty>
  );
  const phoneItems: MenuItem[] = bar.toggle ? [{ key: 'toggle', label: anyOpen ? t('list.collapseAll') : t('list.expandAll'), onSelect: toggleAll }] : [];
  if (bar.addHospital) phoneItems.push({ key: 'addHospital', label: t('entity.hospitalAdd'), icon: 'plus', onSelect: () => liveEdits.open({ kind: 'hospital', id: null }) });
  // Telefonda senaryo yazma komutları şemadaki gibi tek "Düzenle" menüsünde (Yeni senaryo, Ücret artışı, Arşivle)
  const editItems: MenuItem[] = [...phoneCmds.items];
  if (canEdit) editItems.push({ key: 'archive', label: t('scenario.archive'), onSelect: () => setDialog('archive') });

  return (
    <div className={phone ? 'page page--hospitals is-phone' : 'page page--hospitals'} ref={fillRef}>
      <div className="hosp-page__head">
        <ParamsBand />
        <h1 className="hosp-page__title">{t('page.hastaneler')}</h1>
        {live && <ScenarioSwitcher />}
        <Link className="button button--ghost button--sm hosp-page__summary" to={{ pathname: '/hastane-ozeti', search: carriedSearch('/hastane-ozeti', pathname, search) }}>
          <Icon name="matrix" size={16} />{t('hospitals.toSummary')}
        </Link>
        {picked === null && paramsRows !== undefined && (
          <div className="notice notice--warning" role="status"><Icon name="alert" className="notice__icon" /><p>{t('err.noPayrollParams')}</p></div>
        )}
        {scenario && paramsRows !== undefined && scenarioParams === null && (
          <div className="notice notice--warning" role="status"><Icon name="alert" className="notice__icon" /><p>{t('scenario.paramsMissing', { year: scenario.paramsYear })}</p></div>
        )}
        {sc.notFound && (
          <div className="notice notice--warning" role="status"><Icon name="info" className="notice__icon" /><p>{t('scenario.notFound')}</p></div>
        )}
        {scenario && scenario.status !== 'draft' && (
          <div className="notice" role="status"><Icon name="info" className="notice__icon" /><p>{closedNotice(scenario, sc.paramsRows, 'history')}</p></div>
        )}
        {!scenario && live && !loading && (
          <div className="notice notice--neutral hosp-page__hint" role="note"><Icon name="info" className="notice__icon" /><p>{isAdmin ? t('hospitals.liveHintAdmin') : t('hospitals.liveHintUser')}</p></div>
        )}
        {(diff || scenario) && live && (
          <div className="scenario-head">
            {diff && (
              <DiffStrip
                diff={diff}
                live={live}
                view={view ?? shown?.state ?? live}
                raisePct={scenario ? scenario.raisePct : sc.liveRaise.pct}
                label={scenario ? t('diff.scenario') : t('scenario.raiseView')}
              />
            )}
            {scenario && (
              <div className="scenario-cmds" role="group" aria-label={scenario.name}>
                {editItems.length > 0 && <MenuButton className="phone-only" label={t('scenario.editMenu')} items={editItems} align="start" />}
                <button type="button" className="button button--ghost button--sm" aria-expanded={changesOpen} onClick={() => setChangesOpen((v) => !v)}>
                  <Icon name={CHANGES_ICON} size={16} />
                  <span className="scenario-cmds__label">{t('scenario.changesCount', { n: sc.ops.length })}</span>
                </button>
                {canEdit && (
                  <>
                    <button type="button" className="button button--ghost button--sm phone-fold" onClick={() => setDialog('archive')}>{t('scenario.archive')}</button>
                    <button type="button" className="button button--primary button--sm" onClick={() => setDialog('approve')}>
                      <Icon name="check" size={16} />{t('scenario.approve')}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {scenario && <ScenarioMode name={scenario.name} revision={scenario.revision} status={scenario.status} />}
      {state && (
        <>
          <BarScope>{t('scenarioBar.scopeCount', { hospitals: fmt.count(state.hospitals.length), people: fmt.count(activePeople) })}</BarScope>
          {bar.bar && (
            <BarActions>
              <span className="list-actions">
                {bar.toggle && (
                  <button type="button" className="button button--ghost button--sm phone-fold" aria-pressed={!anyOpen} onClick={toggleAll}>
                    {anyOpen ? t('list.collapseAll') : t('list.expandAll')}
                  </button>
                )}
                {bar.addHospital && (
                  <button type="button" className="button button--secondary button--sm phone-fold" onClick={() => liveEdits.open({ kind: 'hospital', id: null })}>
                    <Icon name="plus" size={16} />
                    {t('entity.hospitalAdd')}
                  </button>
                )}
                <MenuButton className="phone-only" align="start" label={t('list.actions')} items={phoneItems} />
              </span>
            </BarActions>
          )}
        </>
      )}

      {sc.error ? (
        <div className="chart-page__state">
          <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{describeError(sc.error)}</p></div>
          <button type="button" className="button button--secondary" onClick={sc.retry}>{t('action.retry')}</button>
        </div>
      ) : loading || !state || !board ? (
        <Skeleton rows={6} />
      ) : board.length === 0 ? (
        // hastane var, kişi yok: önceki kişi-yok durumu korunur
        hospitalsEmpty ?? <Empty title={t('list.noPeopleTitle')}><p>{t('list.noPeopleBody')}</p></Empty>
      ) : (
        <div className={showChanges ? 'hosp-body with-panel' : 'hosp-body'}>
          <div className="hosp-main">
            {phone && board.length > 1 && (
              board.length <= 4 ? (
                <div className="segmented hosp-switch" role="radiogroup" aria-label={t('hospitals.pick')}>
                  {board.map((c, i) => (
                    <label key={c.hospital.id} className={i === current ? 'segmented__item is-on' : 'segmented__item'}>
                      <input type="radio" name={`${helpId}-col`} checked={i === current} onChange={() => pickColumn(i)} />
                      <span>{c.hospital.name}</span>
                    </label>
                  ))}
                </div>
              ) : (
                <Select className="hosp-switch" aria-label={t('hospitals.pick')} value={String(current)} onChange={(e) => pickColumn(Number(e.target.value))}>
                  {board.map((c, i) => <option key={c.hospital.id} value={i}>{c.hospital.name}</option>)}
                </Select>
              )
            )}
            {!phone && board.length > 2 && (
              <p className="hosp-scroll-hint"><Icon name="arrowRight" size={14} />{t('hospitals.scrollHint', { n: board.length })}</p>
            )}
            <DragDropProvider sensors={DRAG_SENSORS} plugins={DRAG_PLUGINS} {...drag.handlers}>
              <LayoutGroup>
                <motion.div
                  layoutScroll
                  ref={boardRef}
                  className="hosp-board"
                  role="region"
                  aria-label={t('hospitals.board')}
                  data-edit={canEdit ? 'true' : undefined}
                  onScroll={onBoardScroll}
                  onPointerDown={canEdit ? (e) => pressCue(e, { skipInteractive: true, blockMenu: true }) : undefined}
                >
                  {board.map((c, i) => (
                    <HospitalColumn
                      key={c.hospital.id}
                      column={c}
                      isOpen={isOpen}
                      onToggle={onToggle}
                      ctx={ctxs.get(c.hospital.id)!}
                      dragKey={drag.session?.key ?? null}
                      current={phone && i === current}
                      onDistributor={isAdmin ? distributor.request : undefined}
                      distributorPending={distributor.pendingId === c.hospital.id}
                      onEdit={liveEdits.hospitals ? editHospital : undefined}
                      onMoveColumn={canReorder ? moveColumn : undefined}
                      canLeft={i > 0}
                      canRight={i < board.length - 1}
                      onGripDown={canReorder ? onGripDown : undefined}
                      gripHelpId={`${helpId}-col`}
                      rdHospitalName={rdHospitalName}
                    />
                  ))}
                </motion.div>
              </LayoutGroup>
            </DragDropProvider>
          </div>
          {showChanges && live && scenario && (
            <ChangeList
              live={live}
              ops={sc.ops}
              results={sc.results}
              conflicts={sc.conflicts}
              pending={sc.pending}
              canEdit={canEdit}
              onUndo={(id) => { void sc.removeOp(id); }}
              onShow={onShowChange}
              onClose={() => setChangesOpen(false)}
            />
          )}
        </div>
      )}

      <p id={helpId} className="sr-only">{t('hospitals.keyboardHelp')}</p>
      {canReorder && <p id={`${helpId}-col`} className="sr-only">{t('hospitals.colDragHint')}</p>}
      <p className="sr-only" aria-live="polite" aria-atomic="true" ref={liveRef} />
      <div className="hosp-drag-layer">{drag.overlay && <DragCard overlay={drag.overlay} mv={drag.mv} cardRef={drag.cardRef} />}</div>

      {canEdit && view && (
        <>
          <MoveDialog src={moving} view={view} headcount={headcount} onClose={() => setMoving(null)} onMove={pickMove} />
          <EffortEditor person={editPerson} hospitals={view.hospitals} onClose={() => setEffortOf(null)} onSave={saveEffort} />
        </>
      )}
      {rdMode && (
        <RdDialog person={rdPerson} mode={rdMode} rdHospitalName={rdHospitalName} onClose={() => setRdOf(null)} onSave={saveRd} />
      )}
      {phoneCmds.dialogs}
      {distributor.dialog}
      {liveEdits.dialogs}
      {canEdit && scenario && (
        <>
          <ApproveDialog
            open={dialog === 'approve'}
            onClose={() => { setApproveStale(false); setDialog(null); }}
            name={scenario.name}
            summary={sc.approveSum}
            stale={approveStale}
            pending={sc.pending.size > 0}
            opCount={sc.ops.length}
            failing={sc.results.filter((r) => !r.ok).length}
            busy={busy}
            onConfirm={() => { void approve(); }}
          />
          <ArchiveDialog open={dialog === 'archive'} onClose={() => setDialog(null)} name={scenario.name} busy={busy} onConfirm={() => { void archive(); }} />
        </>
      )}
    </div>
  );
}
