// Fark şeridi: canlı → senaryo (ya da artışlı görünüm) yıllık maliyet (12 ay) ve kişi sayısı; fark CountUp ile sayarak
// değişir. Artış bordo, azalış yeşil; yön her zaman ok simgesi ve metinle de söylenir (yalnız renge dayanmaz).
// Açılınca departman ve kadro hastanesi kırılımı (yalnız değişen satırlar) şeridin altında katman olarak açılır: şemayı
// itmez (tuval boyutu değişip kamera yeniden sığdırılmasın); Esc ya da dışarı tıklama kapatır, odak düğmeye döner.
import type { Delta, OrgState, SummaryDiff } from '@os/domain';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { CountUp } from '../components/CountUp.tsx';
import { Icon } from '../components/Icon.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';

const MINUS = '−';
type Dir = 'up' | 'down' | 'same';
const dirOf = (n: number): Dir => (n > 0 ? 'up' : n < 0 ? 'down' : 'same');

/** İşaretli kısa tutar: +1,2 Mn ₺ / −350 B ₺ / 0 ₺ */
export function signedCompact(n: number): string {
  if (n === 0) return fmt.moneyCompact(0);
  return `${n > 0 ? '+' : MINUS}${fmt.moneyCompact(Math.abs(n))}`;
}
export function signedMoney(n: number): string {
  if (n === 0) return fmt.money(0);
  return `${n > 0 ? '+' : MINUS}${fmt.money(Math.abs(n))}`;
}
/** İşaretli tam lira (tablolar): +₺1.234 / −₺350 / ₺0 */
export function signedWhole(n: number): string {
  if (n === 0) return fmt.moneyWhole(0);
  return `${n > 0 ? '+' : MINUS}${fmt.moneyWhole(Math.abs(n))}`;
}
export function signedCount(n: number): string {
  return n === 0 ? '0' : `${n > 0 ? '+' : MINUS}${Math.abs(n)}`;
}

export function DirIcon({ dir, size = 14 }: { dir: Dir; size?: number }) {
  if (dir === 'same') return null;
  return <Icon name={dir === 'up' ? 'arrowUp' : 'arrowDown'} size={size} className="dir-icon" />;
}

/**
 * Fark değeri: yön oku + işaretli metin + ekran okuyucuya yön sözcüğü (renk tek başına anlam taşımaz).
 * whole: tablolarda tam lira; kuruşlu tam tutar title'da kalır.
 */
export function DeltaValue({ value, money = true, whole = false }: { value: number; money?: boolean; whole?: boolean }) {
  const dir = dirOf(value);
  return (
    <span className={`delta delta--${dir}`} title={money && whole ? signedMoney(value) : undefined}>
      <DirIcon dir={dir} />
      {money ? (whole ? signedWhole(value) : signedMoney(value)) : signedCount(value)}
      <span className="sr-only">{t(`diff.dir.${dir}`)}</span>
    </span>
  );
}

function Change({ delta, money }: { delta: Delta; money: boolean }) {
  const dir = dirOf(delta.diff);
  const format = useCallback((n: number) => (money ? signedCompact(n) : t('diff.peopleDelta', { sign: n > 0 ? '+' : n < 0 ? MINUS : '', n: Math.abs(n) })), [money]);
  return (
    <span className={`delta delta--${dir}`} title={money ? signedMoney(delta.diff) : undefined}>
      <DirIcon dir={dir} />
      <CountUp value={delta.diff} format={format} className="num" />
      <span className="sr-only">{t(`diff.dir.${dir}`)}</span>
    </span>
  );
}

function BreakdownTable({ title, col, rows }: { title: string; col: string; rows: { id: string; name: string; d: Delta }[] }) {
  return (
    <section className="diff-strip__group">
      <h3 className="diff-strip__group-title">{title}</h3>
      {rows.length === 0 ? (
        <p className="diff-strip__none">{t('diff.noRows')}</p>
      ) : (
        <table className="table density-compact">
          <thead>
            <tr>
              <th scope="col">{col}</th>
              <th scope="col" className="num">{t('diff.live')}</th>
              <th scope="col" className="num">{t('diff.scenario')}</th>
              <th scope="col" className="num">{t('diff.change')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <th scope="row">{r.name}</th>
                <td className="num" title={fmt.money(r.d.before)}>{fmt.moneyWhole(r.d.before)}</td>
                <td className="num" title={fmt.money(r.d.after)}>{fmt.moneyWhole(r.d.after)}</td>
                <td className="num"><DeltaValue value={r.d.diff} whole /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function DiffStrip({ diff, live, view, raisePct, label, extra }: {
  diff: SummaryDiff;
  live: OrgState;
  view: OrgState;
  raisePct: number;
  /** Sağ tarafın adı ("Senaryo" ya da "Artışlı"). */
  label: string;
  /** Not ile "Ayrıntı" düğmesi arasındaki ek hücreler (ör. elle dağıtım hücresi). */
  extra?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const rootRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  // dışarı basınca kapanır (şemaya dokunmak, başka düğme); odak taşınmaz
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (!rootRef.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, [open]);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !open || e.defaultPrevented) return;
    e.preventDefault();
    setOpen(false);
    toggleRef.current?.focus();
  };
  const deptName = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of [...live.departments, ...view.departments]) m.set(d.id, d.name);
    return m;
  }, [live, view]);
  const hospName = useMemo(() => new Map([...live.hospitals, ...view.hospitals].map((h) => [h.id, h.name])), [live, view]);
  const deptRows = useMemo(() => [...diff.byDepartment].filter(([, d]) => d.diff !== 0)
    .map(([id, d]) => ({ id, name: deptName.get(id) ?? '', d })), [diff, deptName]);
  const hospRows = useMemo(() => [...diff.byPayrollHospital].filter(([, d]) => d.diff !== 0)
    .map(([id, d]) => ({ id, name: hospName.get(id) ?? '', d })), [diff, hospName]);
  const totalFmt = useCallback((n: number) => fmt.moneyCompact(n), []);

  return (
    <section ref={rootRef} className={open ? 'diff-strip is-open' : 'diff-strip'} aria-label={t('diff.label')} onKeyDown={onKeyDown}>
      <div className="diff-strip__row">
        <div className="diff-strip__cell">
          <span className="diff-strip__label">{t('fmt.annualCost')}</span>
          <span className="diff-strip__values">
            <span className="num" title={fmt.money(diff.total.before)}>{fmt.moneyCompact(diff.total.before)}</span>
            <Icon name="arrowRight" size={14} className="diff-strip__arrow" />
            <span className="sr-only">{label}</span>
            <CountUp value={diff.total.after} format={totalFmt} className="num diff-strip__after" />
            <Change delta={diff.total} money />
          </span>
        </div>
        <div className="diff-strip__cell">
          <span className="diff-strip__label">{t('diff.headcount')}</span>
          <span className="diff-strip__values">
            <span className="num">{diff.headcount.before}</span>
            <Icon name="arrowRight" size={14} className="diff-strip__arrow" />
            <span className="sr-only">{label}</span>
            <CountUp value={diff.headcount.after} format={String} className="num diff-strip__after" />
            <Change delta={diff.headcount} money={false} />
          </span>
        </div>
        {raisePct !== 0 && <span className="diff-strip__note">{t('diff.raiseNote', { pct: String(raisePct).replace('.', ',') })}</span>}
        {extra}
        <button
          ref={toggleRef}
          type="button"
          className="button button--ghost button--sm diff-strip__toggle"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((v) => !v)}
        >
          {t('diff.details')}
          <Icon name="chevronDown" size={16} className={open ? 'chevron is-open' : 'chevron'} />
        </button>
      </div>
      <div id={panelId} className="diff-strip__panel" hidden={!open}>
        {open && (
          <>
            <BreakdownTable title={t('diff.byDepartment')} col={t('diff.col.department')} rows={deptRows} />
            <BreakdownTable title={t('diff.byHospital')} col={t('diff.col.hospital')} rows={hospRows} />
          </>
        )}
      </div>
    </section>
  );
}
