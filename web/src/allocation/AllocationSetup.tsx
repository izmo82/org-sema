// Dağıtım girdileri: kaynak hastane (dağıtıcılar önce, rozetli; en çok 6 hastanede tek dokunuşla seçilir, fazlasında
// gruplu seçim kutusu), kapsam (departman, birim; birim seçilince departmanı da gelir) ve tek "Dağıt" düğmesi.
// İki biçim: ilk açılışta geniş yüzey (kaynak kartları tek satır, açıklamalar, yöneticide dağıtıcı anahtarı); ilk
// "Dağıt"tan sonra sonuç ekrana sığsın diye aynı denetimler tek satırlık şeritte (`compact`): kaynak bölümlü seçimi
// (yine tek dokunuş), Departman ve Birim seçim kutuları, Dağıt; yöneticide kaynağın yanında tek dokunuşluk dağıtıcı
// düğmesi (aria-pressed; geniş biçimdeki anahtarla aynı onaylı akış DistributorToggle). Kullanıcı rozetleri görür,
// anahtarı/düğmeyi görmez.
import type { Hospital, Id, OrgState } from '@os/domain';
import { useId } from 'react';
import { Select, Switch, Tag } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { unitOptions, type AllocationScope } from './model.ts';

/** Bu sayıya kadar hastane tek dokunuşla seçilir (kart / bölümlü seçim); fazlasında seçim kutusu. */
const CARD_LIMIT = 6;

export interface SourceOption { hospital: Hospital; headcount: number }

interface SetupProps {
  state: OrgState;
  /** Kaynak seçenekleri, gösterim sırasıyla (oturum boyunca sabit; dağıtıcılar önce). */
  options: readonly SourceOption[];
  sourceId: Id;
  scope: AllocationScope;
  onSource: (id: Id) => void;
  onScope: (s: AllocationScope) => void;
  onRun: () => void;
  /** Dağıt yapılamıyorsa nedeni (düğme aria-disabled, neden görünür). */
  runDisabled: boolean;
  runNote: string | null;
  /** Yöneticide: seçili kaynağın dağıtıcı işareti. */
  distributor: { request: (h: Hospital) => void; pending: boolean } | null;
  /** İlk Dağıt'tan sonra: tek satırlık şerit. */
  compact: boolean;
}

export function AllocationSetup(props: SetupProps) {
  return props.compact ? <SetupStrip {...props} /> : <SetupFull {...props} />;
}

/**
 * Departman + Birim seçimleri (iki biçimde aynı davranış). Şeritte etiketler yalnız ekran okuyucuya; değerler kendini
 * anlatır ("Tüm departmanlar", "Tüm birimler" ya da seçilen ad).
 */
function ScopeFields({ state, scope, onScope, idBase, compact = false }: Pick<SetupProps, 'state' | 'scope' | 'onScope'> & { idBase: string; compact?: boolean }) {
  const labelClass = compact ? 'sr-only' : 'alloc-field__label';
  const units = unitOptions(state, scope.departmentId);
  const deptName = new Map(state.departments.map((d) => [d.id, d.name]));
  return (
    <>
      <span className="alloc-field">
        <label htmlFor={`${idBase}-dep`} className={labelClass}>{t('allocation.department')}</label>
        <Select
          id={`${idBase}-dep`}
          value={scope.departmentId ?? ''}
          onChange={(e) => {
            const departmentId = e.target.value || null;
            const keep = scope.unitId !== null && departmentId !== null && state.units.some((u) => u.id === scope.unitId && u.departmentId === departmentId);
            onScope({ departmentId, unitId: keep ? scope.unitId : null });
          }}
        >
          <option value="">{t(compact ? 'allocation.allDepartments' : 'allocation.all')}</option>
          {state.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </Select>
      </span>
      <span className="alloc-field">
        <label htmlFor={`${idBase}-unit`} className={labelClass}>{t('allocation.unit')}</label>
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

/** Kaynak seçim kutusu (CARD_LIMIT'ten çok hastane): dağıtıcılar ve diğerleri ayrı gruplarda. */
function SourceSelect({ options, sourceId, onSource, id }: Pick<SetupProps, 'options' | 'sourceId' | 'onSource'> & { id?: string }) {
  const option = (o: SourceOption) => (
    <option key={o.hospital.id} value={o.hospital.id}>{t('allocation.sourceOption', { name: o.hospital.name, n: fmt.count(o.headcount) })}</option>
  );
  const distributors = options.filter((o) => o.hospital.isDistributor);
  const others = options.filter((o) => !o.hospital.isDistributor);
  return (
    <Select id={id} aria-label={id ? undefined : t('allocation.source')} value={sourceId} onChange={(e) => onSource(e.target.value)}>
      {distributors.length > 0 && <optgroup label={t('allocation.groupDistributors')}>{distributors.map(option)}</optgroup>}
      <optgroup label={t('allocation.groupOthers')}>{others.map(option)}</optgroup>
    </Select>
  );
}

function RunButton({ onRun, runDisabled, describedBy }: Pick<SetupProps, 'onRun' | 'runDisabled'> & { describedBy: string }) {
  return (
    <button
      type="button"
      className="button button--primary alloc-run__button"
      aria-disabled={runDisabled || undefined}
      aria-describedby={describedBy}
      onClick={() => { if (!runDisabled) onRun(); }}
    >
      <Icon name="distribute" size={18} />
      {t('allocation.run')}
    </button>
  );
}

function SetupFull({ state, options, sourceId, scope, onSource, onScope, onRun, runDisabled, runNote, distributor }: SetupProps) {
  const id = useId();
  const source = state.hospitals.find((h) => h.id === sourceId);
  return (
    <div className="alloc-setup">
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
          <SourceSelect options={options} sourceId={sourceId} onSource={onSource} />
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
          <ScopeFields state={state} scope={scope} onScope={onScope} idBase={id} />
        </fieldset>
        <div className="alloc-run">
          <RunButton onRun={onRun} runDisabled={runDisabled} describedBy={`${id}-run`} />
          <p id={`${id}-run`} className="alloc-setup__hint alloc-run__hint">{runNote ?? t('allocation.runHint')}</p>
        </div>
      </div>
    </div>
  );
}

/**
 * Şerit: kaynak (tek dokunuş) · [yöneticide dağıtıcı düğmesi] · Departman · Birim · Dağıt; 1280'de tek satır. Görünür
 * etiket yok (değerler kendini anlatır, şeridin adı "Dağıtım girdileri"); etiketler ekran okuyucuya açık.
 */
function SetupStrip({ state, options, sourceId, scope, onSource, onScope, onRun, runDisabled, runNote, distributor }: SetupProps) {
  const id = useId();
  const source = state.hospitals.find((h) => h.id === sourceId);
  return (
    <section className="alloc-setup alloc-strip" aria-label={t('allocation.stripLabel')}>
      <div className="alloc-strip__source">
        {options.length <= CARD_LIMIT ? (
          <fieldset className="alloc-strip__fieldset">
            <legend className="sr-only">{t('allocation.source')}</legend>
            <span className="segmented alloc-strip__seg">
              {options.map((o) => {
                const on = o.hospital.id === sourceId;
                return (
                  <label key={o.hospital.id} className={on ? 'segmented__item is-on' : 'segmented__item'}>
                    <input type="radio" name={`${id}-src`} checked={on} onChange={() => onSource(o.hospital.id)} />
                    <span className="alloc-strip__name">{o.hospital.name}</span>
                    {o.hospital.isDistributor && <Tag>{t('hospitals.distributor')}</Tag>}
                  </label>
                );
              })}
            </span>
          </fieldset>
        ) : (
          <span className="alloc-field alloc-field--source">
            <label htmlFor={`${id}-src`} className="sr-only">{t('allocation.source')}</label>
            <SourceSelect id={`${id}-src`} options={options} sourceId={sourceId} onSource={onSource} />
          </span>
        )}
        {distributor && source && (
          <>
            <button
              type="button"
              className="icon-button alloc-strip__dist"
              aria-pressed={source.isDistributor}
              aria-label={t('allocation.distributorSwitch', { name: source.name })}
              aria-describedby={`${id}-dist`}
              aria-disabled={distributor.pending || undefined}
              title={t(source.isDistributor ? 'distributor.unmarkNamed' : 'distributor.markNamed', { name: source.name })}
              onClick={() => { if (!distributor.pending) distributor.request(source); }}
            >
              <Icon name="distribute" size={18} />
            </button>
            <span id={`${id}-dist`} className="sr-only">{t('allocation.distributorSwitchHint')}</span>
          </>
        )}
      </div>
      <fieldset className="alloc-strip__scope">
        <legend className="sr-only">{t('allocation.scope')}</legend>
        <ScopeFields state={state} scope={scope} onScope={onScope} idBase={id} compact />
      </fieldset>
      <div className="alloc-strip__run">
        <RunButton onRun={onRun} runDisabled={runDisabled} describedBy={`${id}-run`} />
        <p id={`${id}-run`} className={runNote ? 'alloc-setup__hint alloc-strip__note' : 'sr-only'}>{runNote ?? t('allocation.runHint')}</p>
      </div>
    </section>
  );
}
