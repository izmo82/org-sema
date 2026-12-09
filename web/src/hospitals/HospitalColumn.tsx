// Hastane sütunu: başlık (ad, dağıtıcı rozeti, kişi sayısı, iki yıllık tutar) ve kayan gövde (departman → birim grupları).
// Başlık hep görünür (gövde kendi içinde kayar); sürüklemede kopya ve iniş etiketi başlığın altında kalır. Bırakma hedefi
// sütunun tamamıdır; üzerinde durulan sütun [data-drop-over] ile işaretlenir (useHospitalDrag DOM'a yazar).
// ARGE oranı girilmiş kuruluşta üçüncü satır "ARGE payı" (efora göre bölünmüş ARGE maliyeti).
// Başlıklar panoda aynı yükseklikte (pano ızgarası, alt ızgara: gövdeler aynı çizgiden başlar); dar sütunda iki tutar
// birlikte alt alta dizilir (kapsayıcı sorgusu, hospitals.css). Yöneticide başlığın sağında hastane işlemleri menüsü
// (dağıtıcı işareti; onaylı akış allocation/DistributorToggle). Kullanıcı yalnız rozeti görür.
import type { Hospital, Id } from '@os/domain';
import { motion } from 'motion/react';
import { memo, useEffect, useRef } from 'react';
import { Tag } from '../components/Data.tsx';
import { CountUp } from '../components/CountUp.tsx';
import { MenuButton } from '../components/Menu.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import type { BoardColumn, BoardDepartment } from './board.ts';
import { ENTER_FROM, ENTER_TO, useEntry } from './entry.ts';
import { RosterGroup, type RosterCtx } from './RosterGroup.tsx';

const money = (n: number) => fmt.money(n);

export const HospitalColumn = memo(function HospitalColumn({ column, isOpen, onToggle, ctx, dragKey, current, onDistributor, distributorPending = false, onEdit }: {
  column: BoardColumn;
  isOpen: (hospitalId: Id, groupKey: string) => boolean;
  onToggle: (hospitalId: Id, groupKey: string) => void;
  ctx: RosterCtx;
  dragKey: string | null;
  /** Telefonda gösterilen sütun (diğerleri ekran okuyucudan gizlenmez; yalnız kaydırma konumu). */
  current: boolean;
  /** Yöneticide: dağıtıcı işaretini değiştirme isteği (onay kutusunu açar). Yoksa menü çizilmez. */
  onDistributor?: (h: Hospital) => void;
  /** Bu hastanenin işareti kaydediliyor (menü öğesi kapalı). */
  distributorPending?: boolean;
  /** Yöneticide: hastaneyi düzelt (ad, kısa ad; Task 15b). Menüde dağıtıcı öğesinin önünde. */
  onEdit?: (h: Hospital) => void;
}) {
  const h = column.hospital;
  const headId = `hosp-${h.id}`;
  const toggle = (key: string) => onToggle(h.id, key);
  return (
    <section className="hosp-col" data-column-id={h.id} data-current={current ? 'true' : undefined} aria-labelledby={headId}>
      <header className="hosp-col__head">
        <div className="hosp-col__title">
          <span className="hosp-col__name-cell">
            <h2 id={headId} className="hosp-col__name">{h.name}</h2>
            {h.isDistributor && (
              <span className="hosp-col__dist" title={t('hospitals.distributorHint')}>
                <Tag>{t('hospitals.distributor')}</Tag>
                <span className="sr-only">{t('hospitals.distributorHint')}</span>
              </span>
            )}
          </span>
          <span className="hosp-col__count num">{t('hospitals.people', { n: fmt.count(column.headcount) })}</span>
          {(onDistributor || onEdit) && (
            <MenuButton
              className="hosp-col__menu"
              variant="icon"
              float
              icon="more"
              label={t('distributor.columnActions', { name: h.name })}
              items={[
                ...(onEdit ? [{ key: 'edit', icon: 'edit' as const, label: t('entity.editHospital'), onSelect: () => onEdit(h) }] : []),
                ...(onDistributor ? [{
                  key: 'distributor',
                  icon: 'distribute' as const,
                  label: t(h.isDistributor ? 'distributor.unmark' : 'distributor.mark'),
                  disabled: distributorPending,
                  onSelect: () => { if (!distributorPending) onDistributor(h); },
                }] : []),
              ]}
            />
          )}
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
          {/* ARGE payı: kuruluşta ARGE oranı girilmişse; efor ve iki tutar değişmez */}
          {column.rdShown && (
            <div className="hosp-fig" title={t('rd.hospitalColHint')}>
              <dt>{t('rd.hospitalCol')}</dt>
              <dd className="num">{column.effortRdAnnual === null ? t('fmt.empty') : <CountUp value={column.effortRdAnnual} format={money} />}</dd>
            </div>
          )}
        </dl>
      </header>
      <motion.div layoutScroll className="hosp-col__body">
        {column.departments.length === 0 ? (
          <div className="hosp-col__empty">
            <p>{t('hospitals.emptyColumn')}</p>
            {ctx.canEdit && <p className="field-hint">{t('hospitals.emptyColumnEdit')}</p>}
          </div>
        ) : column.departments.map((d) => (
          <HospDept key={d.departmentId} dept={d} enter={ctx.entering()} hospitalId={h.id} isOpen={isOpen} onToggle={toggle} ctx={ctx} dragKey={dragKey} />
        ))}
      </motion.div>
    </section>
  );
});

/** Departman bölümü: etiket + sayı, altında birim grupları. Pano çizildikten sonra doğarsa açılarak girer. */
function HospDept({ dept: d, enter, hospitalId, isOpen, onToggle, ctx, dragKey }: {
  dept: BoardDepartment;
  enter: boolean;
  hospitalId: Id;
  isOpen: (hospitalId: Id, groupKey: string) => boolean;
  onToggle: (key: string) => void;
  ctx: RosterCtx;
  dragKey: string | null;
}) {
  const e = useEntry(enter);
  // Bölümle birlikte doğan gruplar ayrıca girmez (bölüm bütün açılır)
  const born = useRef(true);
  useEffect(() => { born.current = false; }, []);
  return (
    <motion.div
      layout="position"
      transition={{ layout: ctx.layoutTransition, height: ctx.enterTransition, opacity: ctx.enterTransition }}
      initial={e.entering ? ENTER_FROM : false}
      animate={e.entering ? ENTER_TO : undefined}
      onAnimationComplete={e.done}
      data-entering={e.entering ? 'true' : undefined}
      className="hosp-dept"
    >
      <h3 className="hosp-dept__head">
        <Tag tone={ctx.tones.get(d.departmentId)}>{d.name}</Tag>
        <span className="hosp-dept__count num">{t('hospitals.deptCount', { n: fmt.count(d.count) })}</span>
      </h3>
      {d.groups.map((g) => (
        <RosterGroup key={g.key} group={g} open={isOpen(hospitalId, g.key)} onToggle={onToggle} ctx={ctx} dragKey={dragKey} enter={!born.current && ctx.entering()} />
      ))}
    </motion.div>
  );
}
