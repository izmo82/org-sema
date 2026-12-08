// Dağıtım girdileri: kaynak hastane (dağıtıcılar önce, rozetli; en çok 6 hastanede kart radyoları, fazlasında
// gruplu seçim kutusu), kapsam (departman, birim; birim seçilince departmanı da gelir) ve tek "Dağıt" düğmesi.
// Yöneticide seçili kaynağın dağıtıcı anahtarı (canlı ana veri; onaylanınca kaydedilir — DistributorToggle).
// Kullanıcı rozetleri görür, anahtarı görmez.
import type { Hospital, Id, OrgState } from '@os/domain';
import { useId } from 'react';
import { Select, Switch, Tag } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { sourceOptions, unitOptions, type AllocationScope } from './model.ts';

/** Bu sayıya kadar hastane kart olarak gösterilir. */
const CARD_LIMIT = 6;

export function AllocationSetup({ state, sourceId, scope, onSource, onScope, onRun, runDisabled, runNote, distributor }: {
  state: OrgState;
  sourceId: Id;
  scope: AllocationScope;
  onSource: (id: Id) => void;
  onScope: (s: AllocationScope) => void;
  onRun: () => void;
  /** Dağıt yapılamıyorsa nedeni (düğme aria-disabled, neden görünür). */
  runDisabled: boolean;
  runNote: string | null;
  /** Yöneticide: seçili kaynağın dağıtıcı anahtarı. */
  distributor: { request: (h: Hospital) => void; pending: boolean } | null;
}) {
  const id = useId();
  const options = sourceOptions(state);
  const source = state.hospitals.find((h) => h.id === sourceId);
  const units = unitOptions(state, scope.departmentId);
  const deptName = new Map(state.departments.map((d) => [d.id, d.name]));
  const distributors = options.filter((o) => o.hospital.isDistributor);
  const others = options.filter((o) => !o.hospital.isDistributor);
  const option = (o: (typeof options)[number]) => (
    <option key={o.hospital.id} value={o.hospital.id}>{t('allocation.sourceOption', { name: o.hospital.name, n: fmt.count(o.headcount) })}</option>
  );

  return (
    <section className="alloc-setup" aria-label={t('allocation.source')}>
      <fieldset className="alloc-source">
        <legend className="alloc-setup__label">{t('allocation.source')}</legend>
        {options.length <= CARD_LIMIT ? (
          <div className="alloc-source__cards">
            {options.map((o) => {
              const on = o.hospital.id === sourceId;
              return (
                <label key={o.hospital.id} className={on ? 'alloc-card is-on' : 'alloc-card'}>
                  <input type="radio" name={`${id}-src`} checked={on} onChange={() => onSource(o.hospital.id)} />
                  <span className="alloc-card__name">{o.hospital.name}</span>
                  {o.hospital.isDistributor && <Tag>{t('hospitals.distributor')}</Tag>}
                  <span className="alloc-card__meta num">{t('allocation.sourcePeople', { n: fmt.count(o.headcount) })}</span>
                </label>
              );
            })}
          </div>
        ) : (
          <Select aria-label={t('allocation.source')} value={sourceId} onChange={(e) => onSource(e.target.value)}>
            {distributors.length > 0 && <optgroup label={t('allocation.groupDistributors')}>{distributors.map(option)}</optgroup>}
            <optgroup label={t('allocation.groupOthers')}>{others.map(option)}</optgroup>
          </Select>
        )}
        <p className="alloc-setup__hint">{t('allocation.sourceHint')}</p>
        {distributor && source && (
          <div className="alloc-dist">
            <Switch
              label={t('allocation.distributorSwitch', { name: source.name })}
              checked={source.isDistributor}
              disabled={distributor.pending}
              aria-describedby={`${id}-dist`}
              onChange={() => distributor.request(source)}
            />
            <p id={`${id}-dist`} className="alloc-setup__hint">{t('allocation.distributorSwitchHint')}</p>
          </div>
        )}
      </fieldset>

      <div className="alloc-scope">
        <fieldset className="alloc-scope__fields">
          <legend className="alloc-setup__label">{t('allocation.scope')}</legend>
          <span className="alloc-field">
            <label htmlFor={`${id}-dep`} className="alloc-field__label">{t('allocation.department')}</label>
            <Select
              id={`${id}-dep`}
              value={scope.departmentId ?? ''}
              onChange={(e) => {
                const departmentId = e.target.value || null;
                const keep = scope.unitId !== null && departmentId !== null && state.units.some((u) => u.id === scope.unitId && u.departmentId === departmentId);
                onScope({ departmentId, unitId: keep ? scope.unitId : null });
              }}
            >
              <option value="">{t('allocation.all')}</option>
              {state.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </span>
          <span className="alloc-field">
            <label htmlFor={`${id}-unit`} className="alloc-field__label">{t('allocation.unit')}</label>
            <Select
              id={`${id}-unit`}
              value={scope.unitId ?? ''}
              onChange={(e) => {
                const unitId = e.target.value || null;
                const u = unitId ? state.units.find((x) => x.id === unitId) : null;
                onScope({ departmentId: u ? u.departmentId : scope.departmentId, unitId });
              }}
            >
              <option value="">{t('allocation.allUnits')}</option>
              {scope.departmentId !== null
                ? units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)
                : state.departments.map((d) => {
                  const list = units.filter((u) => u.departmentId === d.id);
                  return list.length === 0 ? null : (
                    <optgroup key={d.id} label={deptName.get(d.id) ?? ''}>
                      {list.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </optgroup>
                  );
                })}
            </Select>
          </span>
        </fieldset>
        <div className="alloc-run">
          <button
            type="button"
            className="button button--primary alloc-run__button"
            aria-disabled={runDisabled || undefined}
            aria-describedby={`${id}-run`}
            onClick={() => { if (!runDisabled) onRun(); }}
          >
            <Icon name="distribute" size={18} />
            {t('allocation.run')}
          </button>
          <p id={`${id}-run`} className="alloc-setup__hint alloc-run__hint">{runNote ?? t('allocation.runHint')}</p>
        </div>
      </div>
    </section>
  );
}
