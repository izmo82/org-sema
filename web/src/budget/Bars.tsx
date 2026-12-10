// Pano çubukları (kütüphanesiz HTML/CSS). Her çubuk bir <button>; erişilebilir ad "<ad>: <tam tutar>" (görünen değer
// kısaltılmış olabilir). Renk tek başına anlam taşımaz: ad ve değer yazılı, dağıtımdan gelen pay taralı ve adında geçer.
import { fmt } from '../format.ts';
import { t, type TrKey } from '../i18n/tr.ts';

export type BarColor = 'opex' | 'capex' | 'personnel';

export interface BarSegment {
  color: BarColor;
  value: number;
  /** Dağıtımdan gelen pay: desenle (tarama) ayrılır, yalnız renkle değil. */
  hatched?: boolean;
  /** Parçalı çubuk: parça kendi düğmesidir (adı "<ad> · <tür>: <tam tutar>"), kendi listesine gider. */
  name?: string;
  onActivate?: () => void;
}

export interface BarRowData {
  key: string;
  label: string;
  /** Etiketin altında küçük not (ör. "Firması belirsiz tutar"). */
  note?: string;
  segments: BarSegment[];
  total: number;
  /** Erişilebilir ad: "<ad>: <tam tutar>" (+ ayrıntı). Parçalı çubukta yalnız etiket. */
  name: string;
  /** Hover ipucu: tam tutar. */
  title?: string;
  /** Yoksa çubuk parçalıdır: her parçanın kendi düğmesi vardır. */
  onActivate?: () => void;
}

/** Yatay çubuk listesi; genişlik, listedeki en büyük toplama göre. */
export function BarRows({ rows, label }: { rows: readonly BarRowData[]; label: string }) {
  const max = rows.reduce((m, r) => Math.max(m, r.total), 0);
  return (
    <ul className="pano-bars" aria-label={label}>
      {rows.map((r) => {
        const segs = r.segments.filter((s) => s.value > 0);
        const track = (
          <span className="pano-bar__track" aria-hidden={r.onActivate ? true : undefined}>
            {segs.map((s, i) => {
              const cls = `pano-seg pano-seg--${s.color}${s.hatched ? ' pano-seg--hatched' : ''}`;
              const style = { width: `${max > 0 ? Math.max(0, (s.value / max) * 100) : 0}%` };
              return s.onActivate
                ? <button key={i} type="button" className={`${cls} pano-seg--button`} style={style} aria-label={s.name} title={s.name} onClick={s.onActivate} />
                : <span key={i} className={cls} style={style} />;
            })}
          </span>
        );
        const labelEl = (
          <span className="pano-bar__label" aria-hidden={r.onActivate ? true : undefined}>
            {r.label}
            {r.note && <span className="pano-bar__note">{r.note}</span>}
          </span>
        );
        const value = <span className="pano-bar__value" aria-hidden={r.onActivate ? true : undefined}>{fmt.moneyCompact(r.total)}</span>;
        return (
          <li key={r.key}>
            {r.onActivate ? (
              <button type="button" className="pano-bar" aria-label={r.name} title={r.title ?? fmt.money(r.total)} onClick={r.onActivate}>
                {labelEl}{track}{value}
              </button>
            ) : (
              <div className="pano-bar pano-bar--split" role="group" aria-label={r.name} title={r.title ?? fmt.money(r.total)}>
                {labelEl}{track}{value}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Gösterge: tür renkleri (adı yazılı) ve isteğe bağlı taralı pay. */
export function Legend({ colors, hatched }: { colors: readonly BarColor[]; hatched?: boolean }) {
  return (
    <ul className="pano-legend" aria-label={t('budget.pano.legend')}>
      {colors.map((c) => (
        <li key={c}><span className={`pano-seg pano-seg--${c} pano-legend__swatch`} aria-hidden="true" />{t(KIND_LABEL[c])}</li>
      ))}
      {hatched && <li><span className="pano-seg pano-seg--personnel pano-seg--hatched pano-legend__swatch" aria-hidden="true" />{t('budget.pano.legendIncoming')}</li>}
    </ul>
  );
}

const KIND_LABEL: Record<BarColor, TrKey> = {
  opex: 'budget.tab.opex',
  capex: 'budget.tab.capex',
  personnel: 'budget.personnel',
};

const MONTH_KEYS: readonly TrKey[] = [
  'budget.month.1', 'budget.month.2', 'budget.month.3', 'budget.month.4', 'budget.month.5', 'budget.month.6',
  'budget.month.7', 'budget.month.8', 'budget.month.9', 'budget.month.10', 'budget.month.11', 'budget.month.12',
];

/** 12 aylık küçük yığılmış sütunlar (nakit akışı); sütun adı ay + OPEX/CAPEX tam tutarları. */
export function MonthlyColumns({ opex, capex }: { opex: readonly number[]; capex: readonly number[] }) {
  const max = Math.max(1, ...opex.map((v, i) => v + (capex[i] ?? 0)));
  return (
    <ul className="pano-months" aria-label={t('budget.pano.monthly')}>
      {opex.map((o, i) => {
        const c = capex[i] ?? 0;
        const month = t(MONTH_KEYS[i]!);
        return (
          <li
            key={i}
            className="pano-month"
            role="img"
            aria-label={t('budget.pano.monthBar', { month, opex: fmt.money(o), capex: fmt.money(c) })}
            title={`${fmt.money(o + c)}`}
          >
            <span className="pano-month__stack" aria-hidden="true">
              <span className="pano-seg pano-seg--capex" style={{ height: `${(c / max) * 100}%` }} />
              <span className="pano-seg pano-seg--opex" style={{ height: `${(o / max) * 100}%` }} />
            </span>
            <span className="pano-month__label" aria-hidden="true">{month}</span>
          </li>
        );
      })}
    </ul>
  );
}
