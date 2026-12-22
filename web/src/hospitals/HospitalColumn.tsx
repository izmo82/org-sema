// Hastane sütunu: başlık (ad, dağıtıcı rozeti, kişi sayısı, iki yıllık tutar) ve kayan gövde (departman → birim grupları).
// Başlık hep görünür (gövde kendi içinde kayar); sürüklemede kopya ve iniş etiketi başlığın altında kalır. Bırakma hedefi
// sütunun tamamıdır; üzerinde durulan sütun [data-drop-over] ile işaretlenir (useHospitalDrag DOM'a yazar).
// Dağıtıcı hastanede "Fatura edilebilir tutar", kendisi dışında dağıtıcı varsa "Gelecek fatura tutarı" (2026-12-14;
// board.ts invoiceTotals): senaryodaki her değişiklikle anında yeniden hesaplanır.
// Efor payı maliyeti satırı yok (kullanıcı 2026-12-14: kafa karıştırıyor). Senaryoda maliyeti sıfırlanan kişi varsa
// (2026-12-14) kadro maliyeti üç satır: önceki "Kadro maliyeti", kırmızı eksi "Sıfırlanan maliyet" (bu hastanenin kadrosundaki
// çıkışların tamamı) ve "Kalan kadro maliyeti"; fatura tutarları zaten net (ayrı eksi satır yok, kullanıcı).
// ARGE oranı girilmiş kuruluşta "ARGE payı" satırı: ARGE hastanesi işaretliyse kişilerin ARGE maliyetinin tamamı
// o hastanede (başlıkta "ARGE" rozeti), diğerlerinde 0; işaret yoksa efora göre bölünmüş ARGE maliyeti.
// Başlıklar panoda aynı yükseklikte (pano ızgarası, alt ızgara: gövdeler aynı çizgiden başlar); dar sütunda iki tutar
// birlikte alt alta dizilir (kapsayıcı sorgusu, hospitals.css). Yöneticide başlığın sağında hastane işlemleri menüsü
// (düzelt, "Sola taşı" / "Sağa taşı", dağıtıcı işareti; onaylı akış allocation/DistributorToggle) ve solunda sütun
// tutamacı (≥40 px; yalnız o sütunu sürükler, kişi sürüklemesine karışmaz; sol/sağ ok da taşır). Telefonda tek sütun
// ekranda: tutamaç gizli, menü girişleri kalır. Kullanıcı yalnız rozetleri görür.
import type { Hospital, Id } from '@os/domain';
import { motion } from 'motion/react';
import { memo, useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { Tag } from '../components/Data.tsx';
import { CountUp } from '../components/CountUp.tsx';
import { Icon } from '../components/Icon.tsx';
import { MenuButton, type MenuItem } from '../components/Menu.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import type { BoardColumn, BoardDepartment } from './board.ts';
import { ENTER_FROM, ENTER_TO, useEntry } from './entry.ts';
import { RosterGroup, type RosterCtx } from './RosterGroup.tsx';

const money = (n: number) => fmt.money(n);

export const HospitalColumn = memo(function HospitalColumn({
  column, isOpen, onToggle, ctx, dragKey, current, onDistributor, distributorPending = false, onEdit, onMoveColumn, canLeft = false, canRight = false,
  onGripDown, gripHelpId, rdHospitalName = null,
}: {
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
  /** Yöneticide: sütunu bir adım sola (-1) / sağa (+1) taşı (sıra herkes için kaydedilir). Yoksa giriş ve tutamaç yok. */
  onMoveColumn?: (h: Hospital, dir: -1 | 1) => void;
  canLeft?: boolean;
  canRight?: boolean;
  /** Tutamaçta basış: sütun sürüklemesini başlatır (useColumnDrag). */
  onGripDown?: (e: ReactPointerEvent<HTMLButtonElement>, h: Hospital) => void;
  /** Tutamacın yardım metni (sayfada bir kez). */
  gripHelpId?: string;
  /** ARGE hastanesinin adı (işaretli değilse null): ARGE payı ipucu buna göre. */
  rdHospitalName?: string | null;
}) {
  const h = column.hospital;
  const headId = `hosp-${h.id}`;
  const toggle = (key: string) => onToggle(h.id, key);
  const items: MenuItem[] = [
    ...(onEdit ? [{ key: 'edit', icon: 'edit' as const, label: t('entity.editHospital'), onSelect: () => onEdit(h) }] : []),
    ...(onMoveColumn ? [
      { key: 'left', icon: 'arrowLeft' as const, label: t('hospitals.colLeft'), disabled: !canLeft || undefined, note: canLeft ? undefined : t('hospitals.colAtStart'), onSelect: () => { if (canLeft) onMoveColumn(h, -1); } },
      { key: 'right', icon: 'arrowRight' as const, label: t('hospitals.colRight'), disabled: !canRight || undefined, note: canRight ? undefined : t('hospitals.colAtEnd'), onSelect: () => { if (canRight) onMoveColumn(h, 1); } },
    ] : []),
    ...(onDistributor ? [{
      key: 'distributor',
      icon: 'distribute' as const,
      label: t(h.isDistributor ? 'distributor.unmark' : 'distributor.mark'),
      disabled: distributorPending,
      onSelect: () => { if (!distributorPending) onDistributor(h); },
    }] : []),
  ];
  const rdHint = h.isRd ? t('rd.hospitalColHintRd') : rdHospitalName ? t('rd.hospitalColHintOther', { name: rdHospitalName }) : t('rd.hospitalColHint');
  return (
    <section className="hosp-col" data-column-id={h.id} data-current={current ? 'true' : undefined} aria-labelledby={headId}>
      <header className="hosp-col__head">
        <div className="hosp-col__title">
          {onMoveColumn && onGripDown && (
            <button
              type="button"
              className="hosp-col__grip"
              aria-label={t('hospitals.colDrag', { name: h.name })}
              aria-describedby={gripHelpId}
              onPointerDown={(e) => onGripDown(e, h)}
              onKeyDown={(e) => {
                const dir = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
                if (!dir) return;
                e.preventDefault();
                if (dir < 0 ? canLeft : canRight) onMoveColumn(h, dir);
              }}
            >
              <Icon name="grip" size={16} />
            </button>
          )}
          <span className="hosp-col__name-cell">
            <h2 id={headId} className="hosp-col__name">{h.name}</h2>
            {h.isDistributor && (
              <span className="hosp-col__dist" title={t('hospitals.distributorHint')}>
                <Tag>{t('hospitals.distributor')}</Tag>
                <span className="sr-only">{t('hospitals.distributorHint')}</span>
              </span>
            )}
            {h.isRd && (
              <span className="hosp-col__rd" title={t('hospitals.rdHint')}>
                <Tag>{t('hospitals.rd')}</Tag>
                <span className="sr-only">{t('hospitals.rdHint')}</span>
              </span>
            )}
          </span>
          <span className="hosp-col__count num">{t('hospitals.people', { n: fmt.count(column.headcount) })}</span>
          {items.length > 0 && (
            <MenuButton
              className="hosp-col__menu"
              variant="icon"
              float
              icon="more"
              label={t('distributor.columnActions', { name: h.name })}
              items={items}
            />
          )}
        </div>
        <dl className="hosp-col__figures">
          {column.zeroedAnnual === null ? (
            <div className="hosp-fig" title={t('hospitals.payrollCostHint')}>
              <dt>{t('hospitals.payrollCost')}</dt>
              <dd className="num">{column.payrollAnnual === null ? t('fmt.empty') : <CountUp value={column.payrollAnnual} format={money} />}</dd>
            </div>
          ) : (
            <>
              {/* Senaryoda çıkış (2026-12-14): önceki kadro maliyeti − sıfırlanan (eksi, kırmızı) = kalan kadro maliyeti */}
              <div className="hosp-fig" title={t('hospitals.payrollBeforeHint')}>
                <dt>{t('hospitals.payrollCost')}</dt>
                <dd className="num">{column.payrollBeforeAnnual === null ? t('fmt.empty') : <CountUp value={column.payrollBeforeAnnual} format={money} />}</dd>
              </div>
              <div className="hosp-fig hosp-fig--zeroed" title={t('hospitals.zeroedHint')}>
                <dt>{t('costZero.row')}</dt>
                <dd className="num">{column.zeroedAnnual === 0 ? t('fmt.empty') : fmt.money(-column.zeroedAnnual)}</dd>
              </div>
              <div className="hosp-fig hosp-fig--net" title={t('hospitals.payrollNetHint')}>
                <dt>{t('hospitals.payrollNet')}</dt>
                <dd className="num">{column.payrollAnnual === null ? t('fmt.empty') : <CountUp value={column.payrollAnnual} format={money} />}</dd>
              </div>
            </>
          )}
          {/* ARGE payı: kuruluşta ARGE oranı girilmişse */}
          {column.rdShown && (
            <div className="hosp-fig" title={rdHint}>
              <dt>{t('rd.hospitalCol')}</dt>
              <dd className="num">{column.effortRdAnnual === null ? t('fmt.empty') : <CountUp value={column.effortRdAnnual} format={money} />}</dd>
            </div>
          )}
          {/* Fatura tutarları (2026-12-14): dağıtıcıda kesilecek, diğer dağıtıcılar varsa gelecek fatura; değişiklikle anında */}
          {column.billableAnnual !== null && (
            <div className="hosp-fig hosp-fig--invoice" title={t(h.isDistributor && (h.manualSplit?.length ?? 0) > 0 ? 'hospitals.billableHintManual' : 'hospitals.billableHint')}>
              <dt>{t('hospitals.billable')}</dt>
              <dd className="num"><CountUp value={column.billableAnnual} format={money} /></dd>
            </div>
          )}
          {column.incomingAnnual !== null && (
            <div className="hosp-fig hosp-fig--invoice" title={t('hospitals.incomingHint')}>
              <dt>{t('hospitals.incoming')}</dt>
              <dd className="num">{column.incomingAnnual === 0 ? t('fmt.empty') : <CountUp value={column.incomingAnnual} format={money} />}</dd>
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
