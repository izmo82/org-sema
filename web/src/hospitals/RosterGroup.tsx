// Hastane sütununda bir birim grubu: başlık (aç/kapa, kişi sayısı, grup maliyeti, işlemler) ve kişi satırları.
// Senaryo + yönetici (canEdit) iken satır ve birim başlığı sürüklenebilir (dnd-kit; DragBind şemayla ortak), odaklanır
// (Boşluk kaldırır) ve "Başka hastaneye taşı…" / "Eforu düzenle…" işlemleri olan küçük menü taşır. Salt okunur
// görünümde (canlı yapı ya da kullanıcı rolü) tutamak, odak durağı ve menü yoktur.
// Satırlar Motion `layout="position"`: taşıma sonrası sütundaki kardeşler yeni yerlerine yayla kayar.
import type { Hospital, Id } from '@os/domain';
import { motion } from 'motion/react';
import { memo, useId, useRef, useState, type MouseEvent } from 'react';
import { Avatar, type DeptTone } from '../components/Avatar.tsx';
import { Icon } from '../components/Icon.tsx';
import { MenuButton, type MenuItem } from '../components/Menu.tsx';
import { DragBind } from '../chart/ChartNode.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import type { ListGroup, ListRow } from '../listModel.ts';
import { customEffort } from './board.ts';
import { dragId, type HospitalDrag } from './hospitalDnd.ts';
import { justDragged } from './dragDom.ts';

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
  layoutTransition: object;
  onMove: (src: HospitalDrag) => void;
  onEffort: (personId: Id) => void;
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

export const RosterGroup = memo(function RosterGroup({ group, open, onToggle, ctx, dragKey }: {
  group: ListGroup;
  open: boolean;
  onToggle: (key: string) => void;
  ctx: RosterCtx;
  /** Sürüklenen öğenin anahtarı (kaynak soluk çizilir). */
  dragKey: string | null;
}) {
  const listId = useId();
  const head = useRef<HTMLDivElement>(null);
  const isUnit = group.unitId !== null;
  const name = group.unitName ?? t('list.noUnit');
  const n = group.rows.length;
  const src: HospitalDrag | null = group.unitId ? { kind: 'unitInHospital', unitId: group.unitId, hospitalId: ctx.hospitalId } : null;
  const key = src ? dragId(src) : null;
  const draggable = ctx.canEdit && ctx.canMove && src !== null;
  const toggle = () => onToggle(group.key);
  const onHeadClick = (e: MouseEvent) => {
    if (justDragged() || (e.target as HTMLElement).closest('button, [role="menu"]')) return;
    toggle();
  };
  const items: MenuItem[] = src ? [moveItem(ctx, src)] : [];
  const cls = ['roster-group', open ? 'is-open' : 'is-collapsed', key && dragKey === key ? 'is-drag-source' : ''].filter(Boolean).join(' ');

  return (
    <motion.section layout="position" transition={ctx.layoutTransition} className={cls} aria-label={t('hospitals.groupLabel', { unit: name, n: fmt.count(n) })}>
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
      <ul id={listId} className="roster-list" hidden={!open}>
        {open && group.rows.map((r) => (
          <RosterRow key={r.person.id} row={r} ctx={ctx} dragging={dragKey === dragId({ kind: 'person', id: r.person.id })} />
        ))}
      </ul>
    </motion.section>
  );
});

const RosterRow = memo(function RosterRow({ row, ctx, dragging }: { row: ListRow; ctx: RosterCtx; dragging: boolean }) {
  const el = useRef<HTMLLIElement>(null);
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
  const shares = row.served.map((s) => `${s.name} ${fmt.pct(s.bp)}`).join(', ');
  const items: MenuItem[] = [
    moveItem(ctx, { kind: 'person', id: p.id }),
    { key: 'effort', label: t('hospitals.effortAction'), icon: 'sliders', onSelect: () => ctx.onEffort(p.id) },
  ];
  const label = [t('hospitals.rowLabel', { name: full, title: p.title }), custom ? t('hospitals.effortShares', { list: shares }) : '', moved ? t('diff.tag.moved') : '', kept ? t('hospitals.effortKept') : '']
    .filter(Boolean).join('. ');

  return (
    <motion.li
      ref={el}
      layout="position"
      transition={ctx.layoutTransition}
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
        {(custom || moved || kept) && (
          <span className="roster-row__meta">
            {custom && (
              <span className="roster-row__effort" title={t('hospitals.effortShares', { list: shares })}>
                {row.served.map((s) => (
                  <span key={s.hospitalId} className="roster-share">
                    <span className="roster-share__code">{s.code}</span>
                    <span className="roster-share__pct num">{fmt.pct(s.bp)}</span>
                  </span>
                ))}
              </span>
            )}
            {moved && <span className="roster-badge roster-badge--moved">{t('diff.tag.moved')}</span>}
            {kept && (
              <button
                type="button"
                className="roster-badge roster-badge--warning"
                aria-expanded={explain}
                aria-controls={explainId}
                title={t('opWarn.effortKept')}
                onClick={() => setExplain((v) => !v)}
              >
                <Icon name="alert" size={12} />
                {t('hospitals.effortKept')}
              </button>
            )}
          </span>
        )}
        {kept && <p id={explainId} className="roster-row__explain" hidden={!explain}>{t('opWarn.effortKept')}</p>}
      </div>
      {ctx.canEdit && (
        <MenuButton variant="icon" float align="end" label={t('hospitals.rowActions', { name: full })} items={items} className="roster-row__menu" />
      )}
    </motion.li>
  );
});
