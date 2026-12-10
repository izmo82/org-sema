// Departman / birim / hastane düzeltmesi ve hastane ekleme (yalnız yönetici; canlı ana veri). Alanlar sunucu
// şemalarıyla aynı (server/src/routes/org.ts): ad, "ne iş yapar" açıklaması, aksan (yalnız palet tonları ya da
// otomatik), sorumlu kişi (canlıdaki çalışanlar arasında arama); hastanede ad, kısa ad, (eklemede) dağıtıcı işareti ve
// "ARGE hastanesi" işareti (eklemede ve düzeltmede; en çok bir hastanede: başka hastanede açıksa kayıtta orada kalkar,
// pencere bunu önceden söyler).
// Kayıt sonrası canlı yapı yeniden çekilir: şema, liste, hastaneler ve dağıtım yenilemeden günceller.
import type { Department, Hospital, Id, OrgState, Unit } from '@os/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useMemo, useState } from 'react';
import { api, ApiError, describeError } from '../../api.ts';
import {
  ACCENTS, deptFormOf, deptPatch, hospitalFormOf, hospitalSubmit, rdHolder, searchPeople, toneImpact, unitFormOf, unitPatch,
  type DeptForm, type HospitalForm, type UnitEditForm,
} from '../../admin/orgEntityForm.ts';
import { departmentTones } from '../../chart/tones.ts';
import { Checkbox, Select, Switch } from '../../components/Data.tsx';
import { Dialog } from '../../components/Dialog.tsx';
import { Icon } from '../../components/Icon.tsx';
import { useToast } from '../../components/Toast.tsx';
import { t, type TrKey } from '../../i18n/tr.ts';
import { keys } from '../../scenario/data.ts';
import type { FormErrors } from '../../scenario/forms.ts';
import { Field, inputProps } from '../../scenario/ScenarioDialogs.tsx';

export type EntityTarget =
  | { kind: 'department'; id: Id }
  | { kind: 'unit'; id: Id }
  | { kind: 'hospital'; id: Id | null };

type AnyForm = DeptForm & UnitEditForm & HospitalForm;

/** Sunucunun alan hatası kodları → form alanı (çakışma kodu ad ya da kısa ada düşer). */
function serverFieldError(e: unknown, kind: EntityTarget['kind']): FormErrors<AnyForm> | null {
  if (!(e instanceof ApiError)) return null;
  if (e.code === 'duplicate') return kind === 'hospital' ? { code: 'entity.err.codeDup' } : { name: kind === 'unit' ? 'unit.err.nameDup' : 'unit.err.deptDup' };
  if (e.code === 'inactive' || (e.code === 'invalidTarget' && kind !== 'hospital')) return { headPersonId: 'entity.err.headInactive' };
  return null;
}

export function OrgEntityDialog({ target, live, onClose }: {
  /** null iken kapalı. Hastanede id null: yeni hastane. */
  target: EntityTarget | null;
  live: OrgState;
  /** `createdId`: yeni hastane eklendiyse kimliği (çağıran, ör. işe giriş kutusu, onu seçebilir). */
  onClose: (createdId?: Id) => void;
}) {
  const uid = useId();
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState<AnyForm | null>(null);
  const [errors, setErrors] = useState<FormErrors<AnyForm>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [nothing, setNothing] = useState(false);
  const [query, setQuery] = useState('');

  const dept: Department | null = target?.kind === 'department' ? live.departments.find((d) => d.id === target.id) ?? null : null;
  const unit: Unit | null = target?.kind === 'unit' ? live.units.find((u) => u.id === target.id) ?? null : null;
  const hospital: Hospital | null = target?.kind === 'hospital' && target.id ? live.hospitals.find((h) => h.id === target.id) ?? null : null;
  const isNewHospital = target?.kind === 'hospital' && target.id === null;
  const key = target ? `${target.kind}:${target.kind === 'hospital' ? target.id ?? 'new' : target.id}` : '';

  // Açılışta (ya da başka bir kayda geçişte) form canlı değerlerle doldurulur. Sıfırlama çizim sırasında yapılır
  // (etkide değil): yoksa kutunun ilk karesinde önceki kaydın alanları (ör. önceki hastanenin dağıtıcı işareti)
  // bir an görünür. Açıkken canlı yeniden çekilse de yazılan form korunur (anahtar değişmez).
  const [formKey, setFormKey] = useState('');
  if (key !== formKey) {
    setFormKey(key);
    if (target) {
      const blank = { name: '', description: '', accent: '', headPersonId: '', code: '', isDistributor: false, isRd: false };
      if (dept) setF({ ...blank, ...deptFormOf(dept) });
      else if (unit) setF({ ...blank, ...unitFormOf(unit) });
      else setF({ ...blank, ...hospitalFormOf(hospital) });
      setErrors({});
      setProblem(null);
      setNothing(false);
      setQuery('');
    }
  }

  const set = <K extends keyof AnyForm>(k: K, v: AnyForm[K]) => {
    setF((o) => (o ? { ...o, [k]: v } : o));
    setNothing(false);
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  // Sorumlu seçici: canlıdaki çalışanlar; seçili kişi süzgeç dışında kalsa da listede görünür
  const people = useMemo(() => {
    const found = searchPeople(live.people, query);
    const sel = f?.headPersonId ? live.people.find((p) => p.id === f.headPersonId) : undefined;
    return sel && !found.some((p) => p.id === sel.id) ? [sel, ...found] : found;
  }, [live.people, query, f?.headPersonId]);
  const totalMatches = useMemo(() => searchPeople(live.people, query, Number.MAX_SAFE_INTEGER).length, [live.people, query]);

  const tones = useMemo(() => departmentTones(live.departments), [live.departments]);
  const impact = useMemo(() => (dept && f ? toneImpact(live.departments, dept.id, f.accent) : null), [live.departments, dept, f?.accent]);
  const legacyAccent = dept && dept.accent !== '' && !ACCENTS.includes(dept.accent) ? dept.accent : null;
  const rdOther = target?.kind === 'hospital' ? rdHolder(live.hospitals, hospital?.id ?? null) : null;

  const title = dept ? t('entity.deptTitle', { name: dept.name })
    : unit ? t('entity.unitTitle', { name: unit.name })
      : hospital ? t('entity.hospitalTitle', { name: hospital.name }) : t('entity.hospitalAdd');

  const submit = async () => {
    if (!target || !f || busy) return;
    let path: string;
    let method: 'PATCH' | 'POST' = 'PATCH';
    let body: object | null;
    let errs: FormErrors<AnyForm>;
    let name: string;
    if (dept) {
      const r = deptPatch(f, dept, live);
      ({ errors: errs } = r);
      body = r.patch;
      path = `/api/departments/${encodeURIComponent(dept.id)}`;
      name = f.name.trim();
    } else if (unit) {
      const r = unitPatch(f, unit, live);
      ({ errors: errs } = r);
      body = r.patch;
      path = `/api/units/${encodeURIComponent(unit.id)}`;
      name = f.name.trim();
    } else {
      const r = hospitalSubmit(f, hospital, live);
      ({ errors: errs } = r);
      body = r.body;
      path = hospital ? `/api/hospitals/${encodeURIComponent(hospital.id)}` : '/api/hospitals';
      if (!hospital) method = 'POST';
      name = f.name.trim();
    }
    setErrors(errs);
    setProblem(null);
    if (Object.keys(errs).length > 0) {
      const first = Object.keys(errs)[0];
      if (first) document.getElementById(`${uid}-${first}`)?.focus();
      return;
    }
    if (!body) {
      setNothing(true);
      return;
    }
    setBusy(true);
    try {
      const res = await api.send<{ id?: Id } | undefined>(method, path, body);
      await qc.invalidateQueries({ queryKey: keys.org });
      toast.show(t(method === 'POST' ? 'entity.added' : 'entity.saved', { name }), 'success');
      onClose(method === 'POST' ? res?.id : undefined);
    } catch (e) {
      void qc.invalidateQueries({ queryKey: keys.org });
      const fe = serverFieldError(e, target.kind);
      if (fe) setErrors(fe);
      else setProblem(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const fid = (k: keyof AnyForm) => `${uid}-${k}`;
  const headSearchId = `${uid}-headSearch`;
  const open = target !== null && (dept !== null || unit !== null || hospital !== null || isNewHospital);
  return (
    <Dialog
      open={open}
      onClose={() => { if (!busy) onClose(); }}
      title={title}
      size="md"
      actions={(
        <>
          <button type="button" className="button button--ghost" onClick={() => onClose()} disabled={busy}>{t('action.cancel')}</button>
          <button type="submit" form={`${uid}-form`} className="button button--primary" disabled={busy} aria-busy={busy || undefined}>
            {busy ? t('live.saving') : t(isNewHospital ? 'entity.add' : 'entity.save')}
          </button>
        </>
      )}
    >
      {f && (
        <div className="live-edit">
          <p className="live-note"><Icon name="info" size={16} /><span>{t('live.note')}</span></p>
          <form id={`${uid}-form`} className="form" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
            <Field id={fid('name')} label={t('entity.name')} error={errors.name}>
              <input className="input" autoComplete="off" value={f.name} onChange={(e) => set('name', e.target.value)} {...inputProps(fid('name'), errors.name)} />
            </Field>

            {target?.kind === 'hospital' ? (
              <>
                <Field id={fid('code')} label={t('entity.code')} error={errors.code} hint={t('entity.codeHint')}>
                  <input className="input entity-code" autoComplete="off" value={f.code} onChange={(e) => set('code', e.target.value)} {...inputProps(fid('code'), errors.code, true)} />
                </Field>
                {isNewHospital && (
                  <div className="field field--check">
                    <Checkbox label={t('entity.distributor')} checked={f.isDistributor} onChange={(e) => set('isDistributor', e.target.checked)} aria-describedby={`${uid}-dist`} />
                    <p className="field-hint" id={`${uid}-dist`}>{t('entity.distributorHint')}</p>
                  </div>
                )}
                <div className="field field--check">
                  <Switch label={t('entity.rd')} checked={f.isRd === true} onChange={(e) => set('isRd', e.target.checked)} aria-describedby={`${uid}-rd`} />
                  <p className="field-hint" id={`${uid}-rd`}>{t('entity.rdHint')}</p>
                  {f.isRd === true && rdOther && (
                    <p className="entity-impact" role="status"><Icon name="info" size={16} /><span>{t('entity.rdMoves', { name: rdOther.name })}</span></p>
                  )}
                </div>
              </>
            ) : (
              <>
                <Field id={fid('description')} label={t('entity.description')} error={errors.description} hint={t('entity.descriptionHint')}>
                  <textarea className="input entity-desc" rows={3} value={f.description} onChange={(e) => set('description', e.target.value)} {...inputProps(fid('description'), errors.description, true)} />
                </Field>

                {dept && (
                  <fieldset className="form__group" aria-describedby={`${uid}-accent-hint`}>
                    <legend className="field__label">{t('entity.accent')}</legend>
                    <div className="swatches" role="radiogroup" aria-label={t('entity.accent')} id={fid('accent')}>
                      <label className={f.accent === '' ? 'swatch-opt is-on' : 'swatch-opt'}>
                        <input type="radio" name={`${uid}-accent`} value="" checked={f.accent === ''} onChange={() => set('accent', '')} />
                        <span className="swatch swatch--auto" aria-hidden="true" />
                        <span className="swatch-opt__label">{t('entity.accentAuto')}</span>
                      </label>
                      {ACCENTS.map((hex, i) => (
                        <label key={hex} className={f.accent === hex ? 'swatch-opt is-on' : 'swatch-opt'}>
                          <input type="radio" name={`${uid}-accent`} value={hex} checked={f.accent === hex} onChange={() => set('accent', hex)} />
                          <span className={`swatch tone-${i + 1}`} aria-hidden="true" />
                          <span className="swatch-opt__label">{t(`entity.tone.${i + 1}` as TrKey)}</span>
                        </label>
                      ))}
                      {/* palet dışı eski renk: sekiz tondan sonra, ince çizgiyle ayrık */}
                      {legacyAccent && (
                        <>
                          <span className="swatches__rule" aria-hidden="true" />
                          <label className={f.accent === legacyAccent ? 'swatch-opt is-on' : 'swatch-opt'}>
                            <input type="radio" name={`${uid}-accent`} value={legacyAccent} checked={f.accent === legacyAccent} onChange={() => set('accent', legacyAccent)} />
                            <span className={`swatch tone-${tones.get(dept.id) ?? 1}`} aria-hidden="true" />
                            <span className="swatch-opt__label">{t('entity.accentKept')}</span>
                          </label>
                        </>
                      )}
                    </div>
                    <p className="field-hint" id={`${uid}-accent-hint`}>{t('entity.accentHint')}{legacyAccent ? ` ${t('entity.accentKeptHint')}` : ''}</p>
                    {errors.accent && <p className="field-error" role="alert">{t(errors.accent)}</p>}
                    {impact && impact.changed.length > 0 && (
                      <p className="entity-impact" role="status">
                        <Icon name="info" size={16} />
                        <span>{t('entity.toneChanged', { names: impact.changed.map((c) => c.name).join(', ') })}</span>
                      </p>
                    )}
                  </fieldset>
                )}

                <div className="field">
                  <label htmlFor={headSearchId} className="field__label">{t('entity.headSearch')}</label>
                  <div className="entity-search">
                    <input
                      id={headSearchId}
                      className="input entity-search__input"
                      type="search"
                      autoComplete="off"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      aria-describedby={`${headSearchId}-hint ${headSearchId}-count`}
                      aria-controls={fid('headPersonId')}
                    />
                    {query !== '' && (
                      <button
                        type="button"
                        className="icon-button icon-button--sm entity-search__clear"
                        aria-label={t('filter.qClear')}
                        onClick={() => { setQuery(''); document.getElementById(headSearchId)?.focus(); }}
                      >
                        <Icon name="close" size={14} />
                      </button>
                    )}
                  </div>
                  <p className="field-hint" id={`${headSearchId}-hint`}>
                    {t('entity.headSearchHint')} <span id={`${headSearchId}-count`} aria-live="polite">{t('entity.headMatches', { n: totalMatches })}</span>
                  </p>
                </div>
                <Field id={fid('headPersonId')} label={t('entity.head')} error={errors.headPersonId}>
                  <Select value={f.headPersonId} onChange={(e) => set('headPersonId', e.target.value)} {...inputProps(fid('headPersonId'), errors.headPersonId)}>
                    <option value="">{t('entity.headNone')}</option>
                    {people.map((p) => <option key={p.id} value={p.id}>{`${p.firstName} ${p.lastName}`}{p.title ? ` · ${p.title}` : ''}{` · ${p.employeeNo}`}</option>)}
                  </Select>
                </Field>
              </>
            )}
          </form>
          {nothing && <p className="field-hint live-edit__nothing" role="status">{t('live.nothing')}</p>}
          {problem && (
            <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{problem}</p></div>
          )}
        </div>
      )}
    </Dialog>
  );
}
