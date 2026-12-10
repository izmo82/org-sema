// Hastane sütununda bir birim grubu: başlık (aç/kapa, kişi sayısı, grup maliyeti, işlemler) ve kişi satırları.
// Senaryo + yönetici (canEdit) iken satır ve birim başlığı sürüklenebilir (dnd-kit; DragBind şemayla ortak), odaklanır
// (Boşluk kaldırır) ve "Başka hastaneye taşı…" / "Efor ve ARGE…" işlemleri olan küçük menü taşır (Task 2b: eski
// "Eforu düzenle…" ve "ARGE süresi…" tek birleşik düzenleyicide). Canlı yapıda yöneticinin kişi satırında yalnız
// "Efor ve ARGE…" olan menü vardır (hemen yazılır; `liveEffort`); tutamak ve odak durağı yoktur. Kullanıcı rolünde (ve kapalı senaryoda) tutamak, odak durağı ve menü yoktur.
// Maliyeti sıfırla (senaryoda çıkış): bayraklı kişide "Çıkış (senaryo)" rozeti ve özgün tutar notu (maliyet 0); yönetici + açık
// senaryoda (canEdit) satırda onay kutusu. Kullanıcı rolü rozeti görür, kutu yok.
// Satırlar Motion `layout="position"`: taşıma sonrası sütundaki kardeşler yeni yerlerine yayla kayar.
// Pano çizildikten sonra doğan içerik (açılan grubun listesi, taşınıp gelen satır ya da grup) yüksekliği 0'dan açılarak
// ve solukluktan belirerek girer (entry.ts): kardeşler onunla birlikte itilir, hiçbir an yazı yazının üstüne binmez.
import type { CostMap, Hospital, Id, Person } from '@os/domain';
import { motion, type Transition } from 'motion/react';
import { memo, useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Avatar, type DeptTone } from '../components/Avatar.tsx';
import { Icon } from '../components/Icon.tsx';
import { MenuButton, type MenuItem } from '../components/Menu.tsx';
import { DragBind } from '../chart/ChartNode.tsx';
import { fmt } from '../format.ts';
import { afterDragGuard } from '../scenario/costZero.ts';
import { CostZeroBadge, CostZeroBox, CostZeroWas } from '../scenario/CostZero.tsx';
import { t } from '../i18n/tr.ts';
import type { ListGroup, ListRow } from '../listModel.ts';
import { customEffort } from './board.ts';
import { dragId, type HospitalDrag } from './hospitalDnd.ts';
import { justDragged } from './dragDom.ts';
import { ENTER_FROM, ENTER_TO, ROW_ENTER_FROM, ROW_ENTER_TO, useEntry } from './entry.ts';

export interface RosterCtx {
  hospitalId: Id;
  canEdit: boolean;
  /** Başka hastane var mı (tek hastanede taşıma yok: tutamak yok, menü öğesi kapalı ve nedeni yazılı). */
  canMove: boolean;
  tones: ReadonlyMap<Id, DeptTone>;
  hospitals: ReadonlyMap<Id, Hospital>;
  /** Senaryoda kişinin canlıdaki kadro hastanesi ("Taşındı" rozeti); canlıda null. */
  livePayroll: ReadonlyMap<Id, Id> | null;
  /** "Efor korundu" rozeti alacak kişiler. */
  kept: ReadonlySet<Id>;
  /** Klavye yardım metninin kimliği (sürüklenebilir öğelere aria-describedby). */
  helpId: string;
  layoutTransition: Transition;
  /** Doğan içeriğin açılma geçişi (azaltılmış harekette anlık). */
  enterTransition: Transition;
  /** Pano ilk kez çizildi mi: ondan sonra doğan içerik açılarak girer (ilk yüklemede girmez). */
  entering: () => boolean;
  onMove: (src: HospitalDrag) => void;
  /** "Efor ve ARGE…": birleşik düzenleyiciyi açar (senaryoda setEffort, canlıda PATCH). */
  onEffort: (personId: Id) => void;
  /** Canlıda yönetici: satır menüsünde yalnız "Efor ve ARGE…" çizilir (canEdit iken anlamsız). */
  liveEffort?: boolean;
  /** Bayraklı kişilerin özgün maliyeti ("sıfırlandı" notu); canlıda ve parametre yokken null. */
  zeroed: CostMap | null;
  /** "Maliyeti sıfırla" kutusu; yalnız canEdit iken verilir. */
  onCostZero?: (person: Person, on: boolean) => void;
  /** Sunucuya gitmekte işlemi olan kişiler: kutu kilitli. */
  costZeroPending?: ReadonlySet<Id>;
}

const money = (v: number | null) => (v === null ? t('fmt.empty') : fmt.money(v));

/** "Başka hastaneye taşı…"; tek hastanede kapalı (seçilince ekran nedeni bildirir). */
const moveItem = (ctx: RosterCtx, src: HospitalDrag): MenuItem => ({
  key: 'move',
  label: t('hospitals.moveAction'),
  icon: 'moveTo',
  disabled: !ctx.canMove || undefined,
  note: ctx.canMove ? undefined : t('hospitals.moveNone'),
  onSelect: () => ctx.onMove(src),
});

export const RosterGroup = memo(function RosterGroup({ group, open, onToggle, ctx, dragKey, enter }: {
  group: ListGroup;
  open: boolean;
  onToggle: (key: string) => void;
  ctx: RosterCtx;
  /** Sürüklenen öğenin anahtarı (kaynak soluk çizilir). */
  dragKey: string | null;
  /** Grup pano çizildikten sonra doğdu (ör. taşınıp geldi): açılarak girer. Yalnız ilk çizimde okunur. */
  enter: boolean;
}) {
  const listId = useId();
  const section = useEntry(enter);
  // Liste bu çizimde mi doğuyor (grup yeni açıldı ya da grup yeni doğdu): satırları ayrıca girmez, liste bütün açılır
  const wasOpen = useRef<boolean | null>(null);
  const listBorn = open && wasOpen.current !== true;
  const listEnter = open && wasOpen.current === false && ctx.entering();
  useEffect(() => { wasOpen.current = open; });
  const head = useRef<HTMLDivElement>(null);
  const isUnit = group.unitId !== null;
  const name = group.unitName ?? t('list.noUnit');
  const n = group.rows.length;
  const src: HospitalDrag | null = group.unitId ? { kind: 'unitInHospital', unitId: group.unitId, hospitalId: ctx.hospitalId } : null;
  const key = src ? dragId(src) : null;
  const draggable = ctx.canEdit && ctx.canMove && src !== null;
  // Düzenlemede "Doğrudan departmana bağlı" başlığında da tutamak ve menü yuvası (boş): aç/kapa okları aynı hizada
  const slots = ctx.canEdit && ctx.canMove && src === null;
  const toggle = () => onToggle(group.key);
  const onHeadClick = (e: MouseEvent) => {
    if (justDragged() || (e.target as HTMLElement).closest('button, [role="menu"]')) return;
    toggle();
  };
  const items: MenuItem[] = src ? [moveItem(ctx, src)] : [];
  const cls = ['roster-group', open ? 'is-open' : 'is-collapsed', key && dragKey === key ? 'is-drag-source' : ''].filter(Boolean).join(' ');

  return (
    <motion.section
      layout="position"
      transition={{ layout: ctx.layoutTransition, height: ctx.enterTransition, opacity: ctx.enterTransition }}
      initial={section.entering ? ENTER_FROM : false}
      animate={section.entering ? ENTER_TO : undefined}
      onAnimationComplete={section.done}
      data-entering={section.entering ? 'true' : undefined}
      className={cls}
      aria-label={t('hospitals.groupLabel', { unit: name, n: fmt.count(n) })}
    >
      <div
        ref={head}
        className="roster-group__head"
        data-drag-id={key ?? undefined}
        data-draggable={draggable ? 'true' : undefined}
        tabIndex={draggable ? 0 : undefined}
        role={draggable ? 'group' : undefined}
        aria-label={draggable ? `${t('hospitals.groupLabel', { unit: name, n: fmt.count(n) })}. ${t('hospitals.rowDrag')}` : undefined}
        aria-describedby={draggable ? ctx.helpId : undefined}
        onClick={onHeadClick}
        onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) { e.preventDefault(); toggle(); } }}
      >
        {draggable && <DragBind id={key!} element={head} />}
        {draggable && <Icon name="grip" size={16} className="roster-group__grip" />}
        {slots && <span className="roster-group__grip roster-group__slot" aria-hidden="true" />}
        <button
          type="button"
          className="icon-button icon-button--sm roster-group__toggle"
          aria-expanded={open}
          aria-controls={listId}
          aria-label={name}
          onClick={toggle}
        >
          <Icon name="chevronDown" size={16} className={open ? 'chevron' : 'chevron is-collapsed'} />
        </button>
        <span className="roster-group__label">
          <span className={isUnit ? 'roster-group__name' : 'roster-group__name roster-group__name--direct'}>{name}</span>
          <span className="roster-group__sub num">
            <span>{t('list.groupCount', { n: fmt.count(n) })}</span>
            <span className="roster-group__cost" title={t('fmt.annualCost')}>{money(group.annual)}</span>
          </span>
        </span>
        {draggable && (
          <MenuButton variant="icon" float align="end" label={t('hospitals.groupActions', { unit: name })} items={items} className="roster-group__menu" />
        )}
      </div>
      {open ? (
        <RosterList id={listId} enter={listEnter} ctx={ctx}>
          {group.rows.map((r) => (
            <RosterRow
              key={r.person.id}
              row={r}
              ctx={ctx}
              enter={!listBorn && ctx.entering()}
              dragging={dragKey === dragId({ kind: 'person', id: r.person.id })}
            />
          ))}
        </RosterList>
      ) : <ul id={listId} className="roster-list" hidden />}
    </motion.section>
  );
});

/** Açık grubun listesi: grup açılınca yüksekliği 0'dan açılır (altındaki gruplar onunla birlikte itilir). */
function RosterList({ id, enter, ctx, children }: { id: string; enter: boolean; ctx: RosterCtx; children: ReactNode }) {
  const e = useEntry(enter);
  return (
    <motion.ul
      id={id}
      className="roster-list"
      transition={{ height: ctx.enterTransition, opacity: ctx.enterTransition }}
      initial={e.entering ? ENTER_FROM : false}
      animate={e.entering ? ENTER_TO : undefined}
      onAnimationComplete={e.done}
      data-entering={e.entering ? 'true' : undefined}
    >
      {children}
    </motion.ul>
  );
}

const RosterRow = memo(function RosterRow({ row, ctx, dragging, enter }: { row: ListRow; ctx: RosterCtx; dragging: boolean; enter: boolean }) {
  const el = useRef<HTMLLIElement>(null);
  const entry = useEntry(enter);
  const [explain, setExplain] = useState(false);
  const explainId = useId();
  const p = row.person;
  const full = `${p.firstName} ${p.lastName}`.trim();
  const key = dragId({ kind: 'person', id: p.id });
  const drag = ctx.canEdit && ctx.canMove;
  const custom = customEffort(p);
  const livePay = ctx.livePayroll?.get(p.id);
  const moved = livePay !== undefined && livePay !== p.payrollHospitalId;
  const kept = ctx.kept.has(p.id);
  const zeroedAnnual = p.costZeroed ? ctx.zeroed?.get(p.id)?.annual : undefined;
  // Efor rozeti ARGE payını da yazar (hastaneler + ARGE = %100; son inceleme M1)
  const shares = [...row.served.map((s) => `${s.name} ${fmt.pct(s.bp)}`), ...(p.rdBp > 0 ? [t('rd.chip', { pct: fmt.pct(p.rdBp) })] : [])].join(', ');
  const effortItem: MenuItem = { key: 'effort', label: t('hospitals.effortAction'), icon: 'sliders', onSelect: () => ctx.onEffort(p.id) };
  const items: MenuItem[] = ctx.canEdit ? [moveItem(ctx, { kind: 'person', id: p.id }), effortItem] : ctx.liveEffort ? [effortItem] : [];
  const label = [t('hospitals.rowLabel', { name: full, title: p.title }), money(row.annual), custom ? t('hospitals.effortShares', { list: shares }) : '', moved ? t('diff.tag.moved') : '', kept ? t('hospitals.effortKept') : '', p.costZeroed ? t('costZero.badge') : '']
    .filter(Boolean).join('. ');

  return (
    <motion.li
      ref={el}
      layout="position"
      transition={{ layout: ctx.layoutTransition, height: ctx.enterTransition, opacity: ctx.enterTransition, paddingTop: ctx.enterTransition, paddingBottom: ctx.enterTransition }}
      initial={entry.entering ? ROW_ENTER_FROM : false}
      animate={entry.entering ? ROW_ENTER_TO : undefined}
      onAnimationComplete={entry.done}
      data-entering={entry.entering ? 'true' : undefined}
      className={dragging ? 'roster-row is-drag-source' : 'roster-row'}
      data-drag-id={key}
      data-draggable={drag ? 'true' : undefined}
      tabIndex={ctx.canEdit ? 0 : undefined}
      aria-label={ctx.canEdit ? (drag ? `${label}. ${t('hospitals.rowDrag')}` : label) : undefined}
      aria-describedby={drag ? ctx.helpId : undefined}
    >
      {drag && <DragBind id={key} element={el} />}
      <Avatar person={p} size="sm" tone={ctx.tones.get(p.departmentId)} />
      <div className="roster-row__main">
        <span className="roster-row__line">
          <span className="roster-row__name">{full}</span>
          <span className="roster-row__cost num" title={t('fmt.annualCost')}>{money(row.annual)}</span>
        </span>
        <span className="roster-row__sub">{p.title}</span>
        {(custom || moved || kept || p.costZeroed) && (
          <span className="roster-row__meta">
            {custom && (
              <span className="roster-row__effort" title={t('hospitals.effortShares', { list: shares })}>
                {row.served.map((s) => (
                  <span key={s.hospitalId} className="roster-share">
                    <span className="roster-share__code">{s.code}</span>
                    <span className="roster-share__pct num">{fmt.pct(s.bp)}</span>
                  </span>
                ))}
                {p.rdBp > 0 && (
                  <span className="roster-share roster-share--rd">
                    <span className="roster-share__code">{t('rd.short')}</span>
                    <span className="roster-share__pct num">{fmt.pct(p.rdBp)}</span>
                  </span>
                )}
              </span>
            )}
            {p.costZeroed && <CostZeroBadge />}
            {zeroedAnnual !== undefined && <CostZeroWas annual={zeroedAnnual} />}
            {moved && <span className="roster-badge roster-badge--moved">{t('diff.tag.moved')}</span>}
            {kept && (
              <button
                type="button"
                className="roster-badge roster-badge--warning"
                aria-expanded={explain}
                aria-controls={explainId}
                aria-label={t('hospitals.effortKeptToggle')}
                title={t('opWarn.effortKept')}
                onClick={() => setExplain((v) => !v)}
              >
                <Icon name="alert" size={12} />
                {t('hospitals.effortKept')}
              </button>
            )}
          </span>
        )}
        {ctx.canEdit && ctx.onCostZero && <CostZeroBox name={full} checked={Boolean(p.costZeroed)} disabled={ctx.costZeroPending?.has(p.id)} onChange={afterDragGuard((on: boolean) => ctx.onCostZero!(p, on))} />}
        {kept && <p id={explainId} className="roster-row__explain" hidden={!explain}>{t('opWarn.effortKept')}</p>}
      </div>
      {items.length > 0 && (
        <MenuButton variant="icon" float align="end" label={t('hospitals.rowActions', { name: full })} items={items} className="roster-row__menu" />
      )}
    </motion.li>
  );
});
