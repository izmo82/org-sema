// Üst rakamlar: kaynak toplam, dağıtılan, kaynakta kalan (antet dilinde hücreler) ve ayrı, açıklamalı "Dağıtılamayan":
// tek satır neden (kişi sayısı + kısa neden), altında soluk ikinci satır nasıl dağıtılır. Her rakamın yanında akış çubuğundaki dilimiyle aynı işaret (renk tek başına anlam taşımaz; ad
// her zaman yazılı). "Dağıt"ta 0'dan sayarak açılır (CountUp), sonra değişen değerden yeni değere sayar.
import { useId } from 'react';
import { CountUp } from '../components/CountUp.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import type { AllocationView } from './model.ts';

const money = (n: number) => fmt.money(n);

export function AllocationFigures({ view, reveal }: { view: AllocationView; reveal: boolean }) {
  const undistId = useId();
  const from = reveal ? 0 : undefined;
  return (
    <section className="alloc-figures" aria-label={t('allocation.figures')}>
      <dl className="alloc-figures__main">
        <div className="alloc-fig alloc-fig--total">
          <dt><span className="alloc-swatch alloc-swatch--total" aria-hidden="true" />{t('allocation.total')}</dt>
          <dd className="num"><CountUp value={view.total} format={money} from={from} /></dd>
          <dd className="alloc-fig__hint">{t('allocation.totalHint')}</dd>
        </div>
        <div className="alloc-fig">
          <dt><span className="alloc-swatch alloc-swatch--target" aria-hidden="true" />{t('allocation.distributed')}</dt>
          <dd className="num"><CountUp value={view.distributed} format={money} from={from} /></dd>
          <dd className="alloc-fig__hint">{t('allocation.distributedHint', { n: fmt.count(view.flows.length), pct: fmt.pct(view.shares.distributed) })}</dd>
        </div>
        <div className="alloc-fig">
          <dt><span className="alloc-swatch alloc-swatch--retained" aria-hidden="true" />{t('allocation.retained')}</dt>
          <dd className="num"><CountUp value={view.retained} format={money} from={from} /></dd>
          <dd className="alloc-fig__hint">{t('allocation.retainedHint')}</dd>
        </div>
      </dl>
      <dl className="alloc-figures__undist">
        <div className="alloc-fig alloc-fig--undist">
          <dt><span className="alloc-swatch alloc-swatch--undistributable" aria-hidden="true" />{t('allocation.undistributable')}</dt>
          <dd className="num" aria-describedby={undistId}><CountUp value={view.undistributable} format={money} from={from} /></dd>
          <dd id={undistId} className="alloc-fig__hint">{t('allocation.undistributableHint', { n: fmt.count(view.people.undistributable) })}</dd>
          <dd className="alloc-fig__how">{t('allocation.undistributableHow')}</dd>
        </div>
      </dl>
    </section>
  );
}
