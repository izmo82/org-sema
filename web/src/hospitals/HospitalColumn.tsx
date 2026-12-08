// Hastane sütunu: başlık (ad, dağıtıcı rozeti, kişi sayısı, iki yıllık tutar) ve kayan gövde (departman → birim grupları).
// Başlık hep görünür (gövde kendi içinde kayar); sürüklemede kopya ve iniş etiketi başlığın altında kalır. Bırakma hedefi
// sütunun tamamıdır; üzerinde durulan sütun [data-drop-over] ile işaretlenir (useHospitalDrag DOM'a yazar).
import type { Id } from '@os/domain';
import { motion } from 'motion/react';
import { memo } from 'react';
import { Tag } from '../components/Data.tsx';
import { CountUp } from '../components/CountUp.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import type { BoardColumn } from './board.ts';
import { RosterGroup, type RosterCtx } from './RosterGroup.tsx';

const money = (n: number) => fmt.money(n);

export const HospitalColumn = memo(function HospitalColumn({ column, isOpen, onToggle, ctx, dragKey, current }: {
  column: BoardColumn;
  isOpen: (hospitalId: Id, groupKey: string) => boolean;
  onToggle: (hospitalId: Id, groupKey: string) => void;
  ctx: RosterCtx;
  dragKey: string | null;
  /** Telefonda gösterilen sütun (diğerleri ekran okuyucudan gizlenmez; yalnız kaydırma konumu). */
  current: boolean;
}) {
  const h = column.hospital;
  const headId = `hosp-${h.id}`;
  const toggle = (key: string) => onToggle(h.id, key);
  return (
    <section className="hosp-col" data-column-id={h.id} data-current={current ? 'true' : undefined} aria-labelledby={headId}>
      <header className="hosp-col__head">
        <div className="hosp-col__title">
          <h2 id={headId} className="hosp-col__name">{h.name}</h2>
          {h.isDistributor && (
            <span title={t('hospitals.distributorHint')}>
              <Tag>{t('hospitals.distributor')}</Tag>
              <span className="sr-only">{t('hospitals.distributorHint')}</span>
            </span>
          )}
          <span className="hosp-col__count num">{t('hospitals.people', { n: fmt.count(column.headcount) })}</span>
        </div>
        <dl className="hosp-col__figures">
          <div className="hosp-fig" title={t('hospitals.payrollCostHint')}>
            <dt>{t('hospitals.payrollCost')}</dt>
            <dd className="num">{column.payrollAnnual === null ? t('fmt.empty') : <CountUp value={column.payrollAnnual} format={money} />}</dd>
          </div>
          <div className="hosp-fig" title={t('hospitals.effortCostHint')}>
            <dt>{t('hospitals.effortCost')}</dt>
            <dd className="num">{column.effortAnnual === null ? t('fmt.empty') : <CountUp value={column.effortAnnual} format={money} />}</dd>
          </div>
        </dl>
      </header>
      <motion.div layoutScroll className="hosp-col__body">
        {column.departments.length === 0 ? (
          <div className="hosp-col__empty">
            <p>{t('hospitals.emptyColumn')}</p>
            {ctx.canEdit && <p className="field-hint">{t('hospitals.emptyColumnEdit')}</p>}
          </div>
        ) : column.departments.map((d) => (
          <motion.div key={d.departmentId} layout="position" transition={ctx.layoutTransition} className="hosp-dept">
            <h3 className="hosp-dept__head">
              <Tag tone={ctx.tones.get(d.departmentId)}>{d.name}</Tag>
              <span className="hosp-dept__count num">{t('hospitals.deptCount', { n: fmt.count(d.count) })}</span>
            </h3>
            {d.groups.map((g) => (
              <RosterGroup key={g.key} group={g} open={isOpen(h.id, g.key)} onToggle={toggle} ctx={ctx} dragKey={dragKey} />
            ))}
          </motion.div>
        ))}
      </motion.div>
    </section>
  );
});
