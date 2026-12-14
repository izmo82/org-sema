// Dağıtım girdileri (2026-12-14): kaynak hastaneler (birden çok seçilir; dağıtıcılar önce, rozetli) ve kapsam
// (departman, birim; birim seçilince departmanı da gelir). "Dağıt" düğmesi yok: seçim ya da kapsam değişince sonuç
// kendiliğinden güncellenir. Her hastane bir kart: onay kutusu kartın seçim alanını kaplar (görünmez, odaklanır);
// yöneticide kartın altında o hastanenin dağıtıcı anahtarı (tek dokunuş + onay; DistributorToggle akışı). Kullanıcı
// rozeti görür, anahtarı görmez. Hastane sayısı arttıkça kartlar satır satır dizilir (seçim kutusuna düşülmez).
import type { Hospital, Id, OrgState } from '@os/domain';
import { useId } from 'react';
import { Select, Switch, Tag } from '../components/Data.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { unitOptions, type AllocationScope } from './model.ts';

export interface SourceOption { hospital: Hospital; headcount: number }

interface SetupProps {
  state: OrgState;
  /** Kaynak seçenekleri, gösterim sırasıyla (oturum boyunca sabit; dağıtıcılar önce). */
  options: readonly SourceOption[];
  /** Seçili kaynaklar. */
  selected: ReadonlySet<Id>;
  scope: AllocationScope;
  onToggle: (id: Id) => void;
  onScope: (s: AllocationScope) => void;
  /** Hesap yapılamıyorsa nedeni (ör. bordro parametresi yok); görünür not. */
  note: string | null;
  /** Yöneticide: hastanelerin dağıtıcı işareti. */
  distributor: { request: (h: Hospital) => void; pendingId: Id | null } | null;
}

/** Departman + Birim seçimleri. */
function ScopeFields({ state, scope, onScope, idBase }: Pick<SetupProps, 'state' | 'scope' | 'onScope'> & { idBase: string }) {
  const units = unitOptions(state, scope.departmentId);
  const deptName = new Map(state.departments.map((d) => [d.id, d.name]));
  return (
    <>
      <span className="alloc-field">
        <label htmlFor={`${idBase}-dep`} className="alloc-field__label">{t('allocation.department')}</label>
        <Select
          id={`${idBase}-dep`}
          value={scope.departmentId ?? ''}
          onChange={(e) => {
            const departmentId = e.target.value || null;
            const keep = scope.unitId !== null && departmentId !== null && state.units.some((u) => u.id === scope.unitId && u.departmentId === departmentId);
            onScope({ departmentId, unitId: keep ? scope.unitId : null });
          }}
        >
          <option value="">{t('allocation.allDepartments')}</option>
          {state.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </Select>
      </span>
      <span className="alloc-field">
        <label htmlFor={`${idBase}-unit`} className="alloc-field__label">{t('allocation.unit')}</label>
        <Select
          id={`${idBase}-unit`}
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
    </>
  );
}

export function AllocationSetup({ state, options, selected, scope, onToggle, onScope, note, distributor }: SetupProps) {
  const id = useId();
  return (
    <section className="alloc-setup" aria-label={t('allocation.stripLabel')}>
      <fieldset className="alloc-source">
        <legend className="alloc-setup__label">{t('allocation.sources')}</legend>
        <div className="alloc-source__cards">
          {options.map((o) => {
            const h = o.hospital;
            const on = selected.has(h.id);
            return (
              <div key={h.id} className={on ? 'alloc-card is-on' : 'alloc-card'}>
                <label className="alloc-card__pick">
                  <input type="checkbox" checked={on} onChange={() => onToggle(h.id)} />
                  <span className="alloc-card__check" aria-hidden="true" />
                  <span className="alloc-card__name">{h.name}</span>
                  {h.isDistributor && !distributor && <Tag>{t('hospitals.distributor')}</Tag>}
                  <span className="alloc-card__meta num">{t('allocation.sourcePeople', { n: fmt.count(o.headcount) })}</span>
                </label>
                {distributor && (
                  <span className="alloc-card__dist">
                    <Switch
                      label={t('hospitals.distributor')}
                      aria-label={t('allocation.distributorSwitch', { name: h.name })}
                      aria-describedby={`${id}-dist`}
                      checked={h.isDistributor}
                      disabled={distributor.pendingId === h.id}
                      onChange={() => distributor.request(h)}
                    />
                  </span>
                )}
              </div>
            );
          })}
        </div>
        <p className="alloc-setup__hint">{t('allocation.sourceHint')}</p>
        {distributor && <p id={`${id}-dist`} className="alloc-setup__hint">{t('allocation.distributorSwitchHint')}</p>}
      </fieldset>
      <fieldset className="alloc-scope__fields">
        <legend className="alloc-setup__label">{t('allocation.scope')}</legend>
        <ScopeFields state={state} scope={scope} onScope={onScope} idBase={id} />
      </fieldset>
      {note && <p className="alloc-setup__hint alloc-setup__note" role="status">{note}</p>}
    </section>
  );
}
