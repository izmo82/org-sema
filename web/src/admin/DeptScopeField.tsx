// Departman yetkisi seçimi: "Tüm departmanlar" ya da "Seçili departmanlar" (tek ya da birden çok, onay kutuları).
// Departman yokken yalnız "Tüm departmanlar" seçilebilir (yönetici ilk departmanı ekledikten sonra sınırlayabilir).
import { Checkbox } from '../components/Data.tsx';
import { t } from '../i18n/tr.ts';
import { sortedOptions, type DeptOption } from './deptScopeModel.ts';

export function DeptScopeField({ id, mode, selected, options, onMode, onSelected, error }: {
  id: string;
  mode: 'all' | 'some';
  selected: readonly string[];
  options: readonly DeptOption[];
  onMode: (m: 'all' | 'some') => void;
  onSelected: (ids: string[]) => void;
  error: string | null;
}) {
  const none = options.length === 0;
  const hint = none ? t('users.deps.noDepartments') : mode === 'all' ? t('users.deps.allHint') : t('users.deps.someHint');
  const toggle = (dep: string, on: boolean) => onSelected(on ? [...selected, dep] : selected.filter((x) => x !== dep));
  return (
    <fieldset className="form__group dept-scope" aria-describedby={`${id}-hint${error ? ` ${id}-err` : ''}`}>
      <legend className="field__label">{t('users.deps.legend')}</legend>
      <div className="segmented" role="radiogroup" aria-label={t('users.deps.legend')}>
        {(['all', 'some'] as const).map((m) => (
          <label key={m} className={`segmented__item${mode === m ? ' is-on' : ''}${m === 'some' && none ? ' is-disabled' : ''}`}>
            <input type="radio" name={`${id}-mode`} value={m} checked={mode === m} disabled={m === 'some' && none} onChange={() => onMode(m)} />
            <span>{t(m === 'all' ? 'users.deps.modeAll' : 'users.deps.modeSome')}</span>
          </label>
        ))}
      </div>
      <p id={`${id}-hint`} className="field-hint">{hint}</p>
      {mode === 'some' && !none && (
        <div className="dept-scope__list" role="group" aria-label={t('users.deps.listLabel')}>
          {sortedOptions(options).map((o) => (
            <Checkbox key={o.id} label={o.name} checked={selected.includes(o.id)} onChange={(e) => toggle(o.id, e.target.checked)} />
          ))}
          <p className="field-hint" aria-live="polite">{t('users.deps.selectedCount', { n: selected.length })}</p>
        </div>
      )}
      {error && <p id={`${id}-err`} className="field-error" role="alert">{error}</p>}
    </fieldset>
  );
}
