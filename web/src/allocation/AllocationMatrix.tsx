// Dağıtım matrisi: satırlar departman (ara toplam) → birim (birimsizler "Doğrudan departmana bağlı"), sütunlar hedef
// hastaneler (kaynak dışındakilerin hepsi, hastane sırasıyla; Excel dosyasının sütunlarıyla aynı), son sütun toplam,
// altta toplamlar satırı (= Dağıtılan). Hedeflere dağıtımı olmayan gruplar gösterilmez; kaç tane olduğu tablonun
// altında yazılır. Ortak TableWrap: ≤1024 yatay kayar, ilk sütun yapışık. Tutarlar fmt.money (kuruş tamsayı).
// "Dağıt"ta satırlar sırayla belirir; sonradan değişince yeniden oynamaz (yeni satır anında gelir).
import { motion } from 'motion/react';
import { useId } from 'react';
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

/** Satır girişinin gecikmesi: ilk 14 satır sırayla, sonrası birlikte (uzun tabloda bekletmez). */
const delayOf = (i: number) => 0.24 + Math.min(i, 14) * 0.025;

export function AllocationMatrix({ view, reveal, tones }: {
  view: AllocationView;
  reveal: boolean;
  tones: ReadonlyMap<string, number>;
}) {
  const titleId = useId();
  let row = 0;
  const enter = () => {
    const i = row++;
    return reveal
      ? { initial: { opacity: 0, y: 6 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.24, ease: [0.16, 1, 0.3, 1] as const, delay: delayOf(i) } }
      : { initial: false as const };
  };
  return (
    <section className="alloc-panel alloc-matrix-panel" aria-labelledby={titleId}>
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
              <tbody key={d.departmentId} className="alloc-matrix__group">
                <motion.tr className="alloc-matrix__dept" {...enter()}>
                  <th scope="row">
                    <Tag tone={tones.get(d.departmentId)}>{d.name}</Tag>
                    <span className="sr-only">{t('allocation.matrixDept', { name: d.name })}</span>
                  </th>
                  {d.byTarget.map((v, i) => <td key={view.targets[i]!.id} className="num"><Money v={v} /></td>)}
                  <td className="num alloc-matrix__sum">{fmt.money(d.total)}</td>
                </motion.tr>
                {d.lines.map((l) => (
                  <motion.tr key={l.key} className="alloc-matrix__line" {...enter()}>
                    <th scope="row" className={l.unitId === null ? 'alloc-matrix__unit is-direct' : 'alloc-matrix__unit'}>{l.name ?? t('list.noUnit')}</th>
                    {l.byTarget.map((v, i) => <td key={view.targets[i]!.id} className="num"><Money v={v} /></td>)}
                    <td className="num alloc-matrix__sum">{fmt.money(l.total)}</td>
                  </motion.tr>
                ))}
              </tbody>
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
    </section>
  );
}
