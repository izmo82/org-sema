// Firma yönetimi (yalnız yönetici): seçilen firma adlarını tek adda birleştirir ya da yeniden adlandırır
// (PUT /api/budget/:yıl/vendors/alias). Eşanlam kaynağa yazılmaz, okumada uygulanır: yıldaki bütün kalemlere (OPEX ve
// CAPEX) uygulanır, yeniden yüklemede de korunur. Elle firma atanmış kalem (override) eşanlamdan etkilenmez.
import { useId, useMemo, useState } from 'react';
import { foldTr } from '../chart/search.ts';
import { Checkbox } from '../components/Data.tsx';
import { Dialog } from '../components/Dialog.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { useBudgetWrites } from './useBudgetWrites.ts';

/** Sunucu tek istekte en çok bu kadar kaynak ad kabul eder. */
export const ALIAS_LIMIT = 50;

export function VendorDialog({ open, onClose, year, vendors }: {
  open: boolean;
  onClose: () => void;
  year: number;
  vendors: readonly { value: string; n: number }[];
}) {
  const uid = useId();
  const w = useBudgetWrites(year);
  const [picked, setPicked] = useState<string[]>([]);
  const [target, setTarget] = useState('');
  const [q, setQ] = useState('');
  const shown = useMemo(() => {
    const f = foldTr(q);
    return f === '' ? vendors : vendors.filter((v) => foldTr(v.value).includes(f));
  }, [vendors, q]);
  const toggle = (v: string) => {
    const on = picked.includes(v);
    setPicked(on ? picked.filter((x) => x !== v) : [...picked, v]);
    // hedef boşken ilk seçilen ad önerilir (düzenlenebilir)
    if (!on && target.trim() === '') setTarget(v);
  };
  const close = () => { w.clearError(); onClose(); };
  const to = target.trim();
  const tooMany = picked.length > ALIAS_LIMIT;
  const submit = async () => {
    if (picked.length === 0 || to === '' || tooMany) return;
    if (await w.alias(picked, to)) { setPicked([]); setTarget(''); setQ(''); onClose(); }
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title={t('budget.vendor.title')}
      size="md"
      actions={(
        <>
          <button type="button" className="button button--ghost" onClick={close}>{t('action.cancel')}</button>
          <button type="button" className="button button--primary" disabled={w.busy || picked.length === 0 || to === '' || tooMany} onClick={() => { void submit(); }}>
            {t('budget.vendor.apply')}
          </button>
        </>
      )}
    >
      <p className="field-hint">{t('budget.vendor.help')}</p>
      <div className="field">
        <label htmlFor={`${uid}-q`}>{t('budget.vendor.search')}</label>
        <input id={`${uid}-q`} type="search" className="input" value={q} autoComplete="off" onChange={(e) => setQ(e.target.value)} />
      </div>
      <ul className="filter-options budget-vendor-list" aria-label={t('budget.vendor.list')}>
        {shown.map((v) => (
          <li key={v.value}>
            <Checkbox
              checked={picked.includes(v.value)}
              onChange={() => toggle(v.value)}
              label={<span className="filter-options__label"><span>{v.value}</span><span className="filter-options__n">{fmt.count(v.n)}</span></span>}
            />
          </li>
        ))}
        {shown.length === 0 && <li className="filter-options__none">{t('budget.vendor.none')}</li>}
      </ul>
      <p className="field-hint" role="status">{t('budget.vendor.picked', { n: fmt.count(picked.length) })}</p>
      <div className="field">
        <label htmlFor={`${uid}-to`}>{t('budget.vendor.target')}</label>
        <input id={`${uid}-to`} className="input" value={target} maxLength={200} autoComplete="off" onChange={(e) => setTarget(e.target.value)} />
      </div>
      {tooMany && <p className="field-error" role="alert">{t('budget.vendor.tooMany', { max: fmt.count(ALIAS_LIMIT) })}</p>}
      {w.error && <p className="field-error" role="alert">{w.error}</p>}
    </Dialog>
  );
}
