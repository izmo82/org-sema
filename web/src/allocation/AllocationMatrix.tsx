// Dağıtım matrisi: satırlar departman (ara toplam) → birim (birimsizler "Doğrudan departmana bağlı"), sütunlar hedef
// hastaneler (kaynak dışındakilerin hepsi, hastane sırasıyla; Excel dosyasının sütunlarıyla aynı), son sütun toplam,
// altta toplamlar satırı (= Dağıtılan). Hedeflere dağıtımı olmayan gruplar gösterilmez; kaç tane olduğu tablonun
// altında yazılır. Ortak TableWrap: ≤1024 yatay kayar, ilk sütun yapışık. Tutarlar fmt.money (kuruş tamsayı).
// "Dağıt"ın açılışında her departman grubu görünür alana girer girmez (bir piksel yeter: yatay kayan geniş tabloda ya
// da ekrandan uzun grupta oran eşiği hiç dolmayabilir) satırlarını sırayla gösterir; açılış bitince yeniden oynamaz
// (yeni satır anında gelir). Güvenlik ağı: panel görünür alana girdikten SETTLE_MS sonra bütün satırlar görünür hale
// geçer (gözlemci hiç tetiklenmese de satır opaklık 0'da kalmaz; daha aşağıdaki gruplar o zaman hareketsiz gelir).
// Azaltılmış harekette anlık.
import { motion, type Variants } from 'motion/react';
import { useEffect, useId, useState } from 'react';
import { TableWrap, Tag } from '../components/Data.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import type { AllocationView } from './model.ts';

/** Sıfır hücre: soluk tire (ekran okuyucuya tutar). */
function Money({ v }: { v: number }) {
  if (v !== 0) return <>{fmt.money(v)}</>;
  return (
    <>
      <span className="alloc-matrix__zero" aria-hidden="true">{t('fmt.empty')}</span>
      <span className="sr-only">{fmt.money(0)}</span>
    </>
  );
}

/** Satır girişi: grubun ilk 14 satırı sırayla, sonrası birlikte (uzun grupta bekletmez). custom = grup içi sıra. */
const rowVariants: Variants = {
  hidden: { opacity: 0, y: 6 },
  shown: (i: number) => ({ opacity: 1, y: 0, transition: { duration: 0.24, ease: [0.16, 1, 0.3, 1], delay: 0.08 + Math.min(i, 14) * 0.025 } }),
};
const groupReveal = { initial: 'hidden', whileInView: 'shown', viewport: { once: true, amount: 'some' } } as const;
/** Panel görünür alana girdikten sonra satırların en geç görünür olacağı süre (en uzun giriş ~0,7 s). */
export const SETTLE_MS = 1500;
const rowSettled = { initial: false as const, animate: { opacity: 1, y: 0 } };

export function AllocationMatrix({ view, reveal, tones }: {
  view: AllocationView;
  /** "Dağıt"ın açılışı sürüyor (azaltılmış harekette false). */
  reveal: boolean;
  tones: ReadonlyMap<string, number>;
}) {
  const titleId = useId();
  const [entered, setEntered] = useState(false);
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!reveal || !entered) return undefined;
    const id = window.setTimeout(() => setSettled(true), SETTLE_MS);
    return () => window.clearTimeout(id);
  }, [reveal, entered]);
  const playing = reveal && !settled;
  const row = (i: number) => (playing ? { variants: rowVariants, custom: i } : rowSettled);
  return (
    <motion.section
      className="alloc-panel alloc-matrix-panel"
      aria-labelledby={titleId}
      {...(reveal ? { viewport: { once: true, amount: 'some' as const }, onViewportEnter: () => setEntered(true) } : {})}
    >
      <header className="alloc-panel__head">
        <h2 id={titleId} className="alloc-panel__title">{t('allocation.matrixTitle')}</h2>
        <p className="alloc-panel__caption">{t('fmt.annualCost')}</p>
      </header>
      {view.departments.length === 0 ? (
        <p className="alloc-matrix__empty">{view.people.inScope === 0 ? t('allocation.noPeople') : t('allocation.matrixEmpty')}</p>
      ) : (
        <TableWrap label={t('allocation.matrixLabel')}>
          <table className="table alloc-matrix" aria-label={t('allocation.matrixLabel')}>
            <thead>
              <tr>
                <th scope="col">{t('allocation.matrixRows')}</th>
                {view.targets.map((h) => (
                  <th key={h.id} scope="col" className="num alloc-matrix__hosp">{h.name}</th>
                ))}
                <th scope="col" className="num alloc-matrix__sum">{t('allocation.matrixTotal')}</th>
              </tr>
            </thead>
            {view.departments.map((d) => (
              <motion.tbody key={d.departmentId} className="alloc-matrix__group" {...(playing ? groupReveal : {})}>
                <motion.tr className="alloc-matrix__dept" {...row(0)}>
                  <th scope="row">
                    <span aria-hidden="true"><Tag tone={tones.get(d.departmentId)}>{d.name}</Tag></span>
                    <span className="sr-only">{t('allocation.matrixDept', { name: d.name })}</span>
                  </th>
                  {d.byTarget.map((v, i) => <td key={view.targets[i]!.id} className="num"><Money v={v} /></td>)}
                  <td className="num alloc-matrix__sum">{fmt.money(d.total)}</td>
                </motion.tr>
                {d.lines.map((l, i) => (
                  <motion.tr key={l.key} className="alloc-matrix__line" {...row(i + 1)}>
                    <th scope="row" className={l.unitId === null ? 'alloc-matrix__unit is-direct' : 'alloc-matrix__unit'}>{l.name ?? t('list.noUnit')}</th>
                    {l.byTarget.map((v, i) => <td key={view.targets[i]!.id} className="num"><Money v={v} /></td>)}
                    <td className="num alloc-matrix__sum">{fmt.money(l.total)}</td>
                  </motion.tr>
                ))}
              </motion.tbody>
            ))}
            <tfoot>
              <tr className="alloc-matrix__total">
                <th scope="row">{t('allocation.matrixTotals')}</th>
                {view.columnTotals.map((v, i) => <td key={view.targets[i]!.id} className="num"><Money v={v} /></td>)}
                <td className="num alloc-matrix__sum">{fmt.money(view.distributed)}</td>
              </tr>
            </tfoot>
          </table>
        </TableWrap>
      )}
      {view.hiddenGroups > 0 && <p className="alloc-matrix__note">{t('allocation.matrixHidden', { n: fmt.count(view.hiddenGroups) })}</p>}
    </motion.section>
  );
}
