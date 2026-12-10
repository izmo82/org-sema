// Toplu işlem çubuğu (yalnız yönetici; seçim varken görünür): seçili kalemlere firma ata, tip ata (Tip 1/Tip 2), tasarruf
// hedefi koy. Tek istek (POST /api/budget/items/bulk) atomiktir: bir kalem uymazsa hiçbiri değişmez ve neden gösterilir
// (savingTooLarge, itemExcluded, budgetItemsInvalid). Seçim yalnız görünen satırlardandır; başarıda seçim temizlenir.
import type { Id } from '@os/domain';
import { useId, useState } from 'react';
import { Select } from '../components/Data.tsx';
import { fmt } from '../format.ts';
import { t, type TrKey } from '../i18n/tr.ts';
import { parseSavingInput } from './itemModel.ts';
import { useBudgetWrites } from './useBudgetWrites.ts';

/** Sunucu tek istekte en çok bu kadar kalem kabul eder (Zod: max 1000). */
export const BULK_LIMIT = 1000;
type Mode = 'vendor' | 'tip' | 'saving';

export function BulkBar({ ids, year, minAnnual, suggestions, onDone, onClear }: {
  ids: readonly Id[];
  year: number;
  /** Seçili kalemlerin en küçük yıllık tutarı (kuruş): tutar tasarrufu bunu aşarsa istek atılmadan söylenir. */
  minAnnual: number;
  suggestions: { tip1: string[]; tip2: string[]; vendor: string[] };
  /** Başarılı yazmadan sonra (seçimi temizler). */
  onDone: () => void;
  onClear: () => void;
}) {
  const uid = useId();
  const w = useBudgetWrites(year);
  const [mode, setMode] = useState<Mode | null>(null);
  const [vendor, setVendor] = useState('');
  const [tip1, setTip1] = useState('');
  const [tip2, setTip2] = useState('');
  const [sMode, setSMode] = useState<'amount' | 'percent'>('amount');
  const [sText, setSText] = useState('');
  const [error, setError] = useState<TrKey | null>(null);
  const tooMany = ids.length > BULK_LIMIT;

  const finish = (ok: boolean) => {
    if (!ok) return;
    setMode(null); setVendor(''); setTip1(''); setTip2(''); setSText(''); setError(null);
    onDone();
  };
  const choose = (m: Mode) => { setMode(mode === m ? null : m); setError(null); w.clearError(); };
  const applyVendor = async (value: string | null) => finish(await w.bulk(ids, { vendor: value }));
  const applyTip = async (revert: boolean) => {
    const a = tip1.trim();
    const b = tip2.trim();
    if (!revert && a === '' && b === '') { setError('budget.err.empty'); return; }
    setError(null);
    finish(await w.bulk(ids, revert ? { tip1: null, tip2: null } : { ...(a ? { tip1: a } : {}), ...(b ? { tip2: b } : {}) }));
  };
  const applySaving = async () => {
    const p = parseSavingInput(sMode, sText, minAnnual);
    if (!p.ok) { setError(p.error); return; }
    setError(null);
    finish(await w.bulk(ids, { saving: p.value }));
  };

  return (
    <section className="budget-bulk" aria-label={t('budget.bulk.label')}>
      <div className="budget-bulk__bar">
        <p className="budget-bulk__count" role="status">{t('budget.bulk.selected', { n: fmt.count(ids.length) })}</p>
        <div className="budget-bulk__actions">
          <button type="button" className="button button--secondary button--sm" aria-pressed={mode === 'vendor'} disabled={tooMany} onClick={() => choose('vendor')}>{t('budget.bulk.vendor')}</button>
          <button type="button" className="button button--secondary button--sm" aria-pressed={mode === 'tip'} disabled={tooMany} onClick={() => choose('tip')}>{t('budget.bulk.tip')}</button>
          <button type="button" className="button button--secondary button--sm" aria-pressed={mode === 'saving'} disabled={tooMany} onClick={() => choose('saving')}>{t('budget.bulk.saving')}</button>
          <button type="button" className="button button--ghost button--sm" onClick={onClear}>{t('budget.bulk.clear')}</button>
        </div>
      </div>
      {tooMany && <p className="field-error" role="alert">{t('budget.bulk.tooMany', { max: fmt.count(BULK_LIMIT) })}</p>}
      {mode === 'vendor' && (
        <form className="budget-bulk__form" onSubmit={(e) => { e.preventDefault(); if (vendor.trim() !== '') void applyVendor(vendor.trim()); }}>
          <div className="field">
            <label htmlFor={`${uid}-v`}>{t('budget.col.vendor')}</label>
            <input id={`${uid}-v`} className="input" list={`${uid}-vl`} value={vendor} maxLength={200} autoComplete="off" onChange={(e) => setVendor(e.target.value)} />
            <datalist id={`${uid}-vl`}>{suggestions.vendor.map((s) => <option key={s} value={s} />)}</datalist>
          </div>
          <button type="submit" className="button button--primary button--sm" disabled={w.busy || vendor.trim() === ''}>{t('budget.bulk.apply')}</button>
          <button type="button" className="button button--ghost button--sm" disabled={w.busy} onClick={() => { void applyVendor(null); }}>{t('budget.bulk.revert')}</button>
        </form>
      )}
      {mode === 'tip' && (
        <form className="budget-bulk__form" onSubmit={(e) => { e.preventDefault(); void applyTip(false); }}>
          <div className="field">
            <label htmlFor={`${uid}-t1`}>{t('budget.col.tip1')}</label>
            <input id={`${uid}-t1`} className="input" list={`${uid}-t1l`} value={tip1} maxLength={200} autoComplete="off" onChange={(e) => setTip1(e.target.value)} />
            <datalist id={`${uid}-t1l`}>{suggestions.tip1.map((s) => <option key={s} value={s} />)}</datalist>
          </div>
          <div className="field">
            <label htmlFor={`${uid}-t2`}>{t('budget.col.tip2')}</label>
            <input id={`${uid}-t2`} className="input" list={`${uid}-t2l`} value={tip2} maxLength={200} autoComplete="off" onChange={(e) => setTip2(e.target.value)} />
            <datalist id={`${uid}-t2l`}>{suggestions.tip2.map((s) => <option key={s} value={s} />)}</datalist>
          </div>
          <button type="submit" className="button button--primary button--sm" disabled={w.busy}>{t('budget.bulk.apply')}</button>
          <button type="button" className="button button--ghost button--sm" disabled={w.busy} onClick={() => { void applyTip(true); }}>{t('budget.bulk.revert')}</button>
        </form>
      )}
      {mode === 'saving' && (
        <form className="budget-bulk__form" onSubmit={(e) => { e.preventDefault(); void applySaving(); }}>
          <div className="field">
            <label htmlFor={`${uid}-sm`}>{t('budget.panel.savingMode')}</label>
            <Select id={`${uid}-sm`} value={sMode} onChange={(e) => { setSMode(e.target.value as 'amount' | 'percent'); setError(null); }}>
              <option value="amount">{t('budget.panel.savingAmount')}</option>
              <option value="percent">{t('budget.panel.savingPercent')}</option>
            </Select>
          </div>
          <div className="field">
            <label htmlFor={`${uid}-sv`}>{t('budget.panel.savingValue')}</label>
            <input id={`${uid}-sv`} className="input" inputMode="decimal" value={sText} autoComplete="off" onChange={(e) => setSText(e.target.value)} aria-invalid={error !== null || undefined} />
          </div>
          <button type="submit" className="button button--primary button--sm" disabled={w.busy || sText.trim() === ''}>{t('budget.bulk.apply')}</button>
        </form>
      )}
      {error && <p className="field-error" role="alert">{t(error)}</p>}
      {w.error && <p className="field-error" role="alert">{w.error}</p>}
    </section>
  );
}
