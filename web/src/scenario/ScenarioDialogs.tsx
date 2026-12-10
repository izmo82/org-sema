// Senaryo iletişim kutuları: kişi ekle (canlı maliyet önizlemesi), birim/departman ekle, onayla, arşivle.
// Kişi ekle formu `hire` verilince canlıda yeni işe giriş (Task 15b, POST /api/people) için de kullanılır; verilmezse
// senaryodaki davranış birebir aynıdır. İşe girişte ek olarak "ARGE süresi (%)" alanı (varsayılan 0; senaryoda yok).
// Tutar girişi parseMoneyTR ile kuruşa çevrilir; değer yalnız bellekte (form durumu), günlüğe/URL'ye yazılmaz.
import { annualCost, type PayType } from '@os/cost';
import type { OpBody, OrgState, Person } from '@os/domain';
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { Checkbox, DayInput, Select } from '../components/Data.tsx';
import { Dialog } from '../components/Dialog.tsx';
import { Icon } from '../components/Icon.tsx';
import { fmt, formatPercentTR, parseMoneyTR } from '../format.ts';
import { t, type TrKey } from '../i18n/tr.ts';
import { nextAccent } from '../chart/tones.ts';
import type { PayrollParams } from '@os/cost';
import { DeltaValue } from './DiffStrip.tsx';
import { blankPerson, blankUnit, defaultsFor, validatePerson, validateUnit, type FormErrors, type PersonForm, type UnitForm } from './forms.ts';
import { shortName } from './model.ts';
import { Link } from 'react-router';
import { hireBody, hireGap, istanbulDay, type HireBody } from '../admin/personForm.ts';
import { hireRdSplit, parseRdInput } from '../rdInput.ts';
import type { DragSource } from '../chart/dnd.ts';
import type { ApproveSummary } from './data.ts';
import { moveDefaults, moveFormChange, moveOptions, movePlace, moveVerdict, type MoveForm } from './moveModel.ts';

const PAY_TYPES: readonly PayType[] = ['net', 'sgdp', 'gross', 'direct'];
const collator = new Intl.Collator('tr');
const byName = (a: Person, b: Person) => collator.compare(`${a.firstName} ${a.lastName}`, `${b.firstName} ${b.lastName}`);
const today = () => new Date().toISOString().slice(0, 10);

export function Field({ id, label, error, hint, children, wide }: {
  id: string; label: string; error?: TrKey; hint?: string; children: ReactNode; wide?: boolean;
}) {
  return (
    <div className={wide ? 'field field--wide' : 'field'}>
      <label htmlFor={id} className="field__label">{label}</label>
      {children}
      {hint && !error && <p className="field-hint" id={`${id}-hint`}>{hint}</p>}
      {error && <p className="field-error" id={`${id}-err`} role="alert">{t(error)}</p>}
    </div>
  );
}

export const inputProps = (id: string, error?: TrKey, hint?: boolean) => ({
  id,
  'aria-invalid': error ? true : undefined,
  'aria-describedby': error ? `${id}-err` : hint ? `${id}-hint` : undefined,
});

// ---------------------------------------------------------------- Kişi ekle

/** Canlıda işe giriş: doğrulama canlıya karşı (hireBody); sunucu alan hatası dönerse form gösterir. */
export interface HireMode {
  onHire: (body: HireBody, name: string) => Promise<FormErrors<PersonForm> | null>;
  /** Yapı eksikken tek dokunuşluk yollar (fix round 2 Z4): senaryo aç, hastane ekle. İçe aktarma bağlantıdır. */
  onOpenScenario?: () => void;
  onAddHospital?: () => void;
}

export function AddPersonDialog({ open, onClose, view, live, params, raisePct, selectedId, onAdd, hire, resume = null }: {
  open: boolean;
  onClose: () => void;
  view: OrgState;
  live: OrgState;
  params: PayrollParams | null;
  raisePct: number;
  /** Ön doldurma: şemada seçili düğüm. */
  selectedId: string | null;
  onAdd: (body: OpBody, name: string) => void;
  hire?: HireMode;
  /** Ara kutudan (ör. "Hastane ekle") dönüş: yazılanlar korunur; verilen hastane kadro hastanesi olarak seçilir. */
  resume?: { hospitalId: string | null } | null;
}) {
  const uid = useId();
  const [busy, setBusy] = useState(false);
  // canlı işe giriş: başlangıç günü İstanbul günü (00:00-03:00 arası UTC günü dündür)
  const startDay = () => (hire ? istanbulDay() : today());
  const [f, setF] = useState<PersonForm>(() => blankPerson(startDay()));
  const [errors, setErrors] = useState<FormErrors<PersonForm>>({});
  /** İşe giriş: ARGE süresi (%) alanı (senaryo formu ve doğrulaması değişmez). */
  const [rd, setRd] = useState('0');
  const [rdError, setRdError] = useState<TrKey | undefined>(undefined);
  // Kural A: işe girişte kadro hastanesi ARGE'den kalan payı alır; ipucu toplamı gösterir (ör. %60 + ARGE %40 = %100)
  const rdSplit = hire ? hireRdSplit(rd) : null;
  const [personId, setPersonId] = useState(() => crypto.randomUUID());
  useEffect(() => {
    if (!open) return;
    if (resume) {
      const h = resume.hospitalId;
      if (h) setF((o) => ({ ...o, payrollHospitalId: h }));
      if (h) setErrors((e) => ({ ...e, payrollHospitalId: undefined }));
      return;
    }
    setF({ ...blankPerson(startDay()), ...defaultsFor(view, selectedId) });
    setErrors({});
    setRd('0');
    setRdError(undefined);
    setPersonId(crypto.randomUUID());
    // yalnız açılışta doldurulur (açıkken senaryo değişirse form korunur)
  }, [open]);
  const set = <K extends keyof PersonForm>(k: K, v: PersonForm[K]) => {
    setF((o) => ({ ...o, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const depts = view.departments;
  const units = useMemo(() => view.units.filter((u) => u.departmentId === f.departmentId), [view, f.departmentId]);
  const managers = useMemo(() => {
    const act = view.people.filter((p) => p.active);
    const inDept = act.filter((p) => p.departmentId === f.departmentId).sort(byName);
    const current = f.managerId && !inDept.some((p) => p.id === f.managerId) ? act.filter((p) => p.id === f.managerId) : [];
    return [...current, ...inDept];
  }, [view, f.departmentId, f.managerId]);
  const hospitals = useMemo(() => [...view.hospitals].sort((a, b) => a.sortOrder - b.sortOrder), [view]);

  const amount = parseMoneyTR(f.amount);
  const preview = useMemo(() => {
    if (amount === null || !params) return null;
    try {
      return annualCost({ payType: f.payType, amount, incentive: f.sgk }, params, raisePct || undefined);
    } catch {
      return null; // tutar hata iletisine yazılmaz
    }
  }, [amount, params, f.payType, f.sgk, raisePct]);

  const submit = () => {
    if (hire) {
      if (busy) return;
      const h = hireBody(f, live, personId);
      const rdBp = parseRdInput(rd);
      const rdErr: TrKey | undefined = rdBp === 'invalid' ? 'rd.invalid' : undefined;
      setErrors(h.errors);
      setRdError(rdErr);
      if (!h.body || rdBp === 'invalid') {
        const first = Object.keys(h.errors)[0] ?? 'rdPct';
        document.getElementById(`${uid}-${first}`)?.focus();
        return;
      }
      setBusy(true);
      void hire.onHire({ ...h.body, rdBp: rdBp ?? 0 }, shortName({ firstName: f.firstName, lastName: f.lastName })).then((errs) => {
        setBusy(false);
        if (errs) setErrors(errs);
      });
      return;
    }
    const r = validatePerson(f, view, live, personId);
    setErrors(r.errors);
    if (!r.body) {
      const first = Object.keys(r.errors)[0];
      if (first) document.getElementById(`${uid}-${first}`)?.focus();
      return;
    }
    onAdd(r.body, shortName({ firstName: f.firstName, lastName: f.lastName }));
  };

  const fid = (k: keyof PersonForm) => `${uid}-${k}`;
  // canlı işe giriş: yapı eksikse görünür neden ve yollar; zorunlu alan seçilemiyorsa gönderim kapalı
  const gap = hire ? hireGap(live) : null;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t(hire ? 'hire.title' : 'person.addTitle')}
      size="lg"
      actions={(
        <>
          <button type="button" className="button button--ghost" onClick={onClose} disabled={busy}>{t('action.cancel')}</button>
          <button type="submit" form={`${uid}-form`} className="button button--primary" disabled={busy || Boolean(gap?.blocking)} aria-busy={busy || undefined}>
            {hire ? t(busy ? 'live.saving' : 'hire.submit') : t('person.add')}
          </button>
        </>
      )}
    >
      {hire && (
        <p className="live-note"><Icon name="info" size={16} /><span>{t('hire.note')}</span></p>
      )}
      {hire && gap && (
        <div className={gap.blocking ? 'notice notice--warning hire-gap' : 'notice hire-gap hire-gap--info'} role="status">
          <Icon name={gap.blocking ? 'alert' : 'info'} className="notice__icon" />
          <div className="hire-gap__body">
            <p>{t(gap.reason)}</p>
            <div className="hire-gap__routes">
              {gap.routes.map((r) => {
                if (r === 'import') {
                  return (
                    <Link key={r} className="button button--secondary button--sm" to="/yonetim/ice-aktar" onClick={onClose}>
                      <Icon name="import" size={16} />{t('hire.gap.import')}
                    </Link>
                  );
                }
                const run = r === 'scenario' ? hire.onOpenScenario : hire.onAddHospital;
                if (!run) return null;
                return (
                  <button key={r} type="button" className="button button--secondary button--sm" onClick={run}>
                    <Icon name={r === 'scenario' ? 'scenarios' : 'hospital'} size={16} />{t(r === 'scenario' ? 'hire.gap.scenario' : 'hire.gap.addHospital')}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
      <form id={`${uid}-form`} className="form form--grid" noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <Field id={fid('firstName')} label={t('person.firstName')} error={errors.firstName}>
          <input className="input" autoComplete="off" value={f.firstName} onChange={(e) => set('firstName', e.target.value)} {...inputProps(fid('firstName'), errors.firstName)} />
        </Field>
        <Field id={fid('lastName')} label={t('person.lastName')} error={errors.lastName}>
          <input className="input" autoComplete="off" value={f.lastName} onChange={(e) => set('lastName', e.target.value)} {...inputProps(fid('lastName'), errors.lastName)} />
        </Field>
        <Field id={fid('title')} label={t('person.title')} error={errors.title}>
          <input className="input" autoComplete="off" value={f.title} onChange={(e) => set('title', e.target.value)} {...inputProps(fid('title'), errors.title)} />
        </Field>
        <Field id={fid('employeeNo')} label={t('person.employeeNo')} error={errors.employeeNo}>
          <input className="input num" autoComplete="off" value={f.employeeNo} onChange={(e) => set('employeeNo', e.target.value)} {...inputProps(fid('employeeNo'), errors.employeeNo)} />
        </Field>

        <Field id={fid('departmentId')} label={t('person.department')} error={errors.departmentId}>
          <Select
            value={f.departmentId}
            onChange={(e) => {
              const d = view.departments.find((x) => x.id === e.target.value);
              const head = d?.headPersonId && view.people.some((p) => p.id === d.headPersonId && p.active) ? d.headPersonId : '';
              setF((o) => ({ ...o, departmentId: e.target.value, unitId: '', managerId: head }));
            }}
            {...inputProps(fid('departmentId'), errors.departmentId)}
          >
            {/* hiç departman yoksa boş seçim yerine açık yer tutucu (fix round 3 M2) */}
            {depts.length === 0 && <option value="" disabled>{t('person.departmentNone')}</option>}
            {depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </Field>
        <Field id={fid('unitId')} label={t('person.unit')}>
          <Select
            value={f.unitId}
            onChange={(e) => {
              const u = view.units.find((x) => x.id === e.target.value);
              const head = u?.headPersonId && view.people.some((p) => p.id === u.headPersonId && p.active) ? u.headPersonId : f.managerId;
              setF((o) => ({ ...o, unitId: e.target.value, managerId: head }));
            }}
            id={fid('unitId')}
          >
            <option value="">{t('person.unitNone')}</option>
            {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </Select>
        </Field>
        <Field id={fid('managerId')} label={t('person.manager')}>
          <Select value={f.managerId} onChange={(e) => set('managerId', e.target.value)} id={fid('managerId')}>
            <option value="">{t('person.managerNone')}</option>
            {managers.map((p) => <option key={p.id} value={p.id}>{`${p.firstName} ${p.lastName}`}{p.title ? ` · ${p.title}` : ''}</option>)}
          </Select>
        </Field>
        <Field id={fid('payrollHospitalId')} label={t('person.payrollHospital')} error={errors.payrollHospitalId}>
          <Select value={f.payrollHospitalId} onChange={(e) => set('payrollHospitalId', e.target.value)} {...inputProps(fid('payrollHospitalId'), errors.payrollHospitalId)}>
            {hospitals.length === 0 && <option value="" disabled>{t('person.payrollHospitalNone')}</option>}
            {hospitals.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
          </Select>
        </Field>
        <Field id={fid('startDate')} label={t('person.startDate')} error={errors.startDate} hint={t('fmt.dayHint')}>
          <DayInput value={f.startDate} onChange={(v) => set('startDate', v)} {...inputProps(fid('startDate'), errors.startDate, true)} />
        </Field>

        <fieldset className="form__group field--wide">
          <legend className="field__label">{t('person.payType')}</legend>
          <div className="segmented" role="radiogroup" aria-label={t('person.payType')}>
            {PAY_TYPES.map((pt) => (
              <label key={pt} className={f.payType === pt ? 'segmented__item is-on' : 'segmented__item'}>
                <input type="radio" name={`${uid}-payType`} value={pt} checked={f.payType === pt} onChange={() => set('payType', pt)} />
                <span>{t(`person.payType.${pt}`)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <Field id={fid('amount')} label={t(`person.amount.${f.payType}`)} error={errors.amount} hint={t('person.amountHint')}>
          <span className="money-input">
            <span className="money-input__unit" aria-hidden="true">₺</span>
            <input className="input num" inputMode="decimal" autoComplete="off" value={f.amount} onChange={(e) => set('amount', e.target.value)} {...inputProps(fid('amount'), errors.amount, true)} />
          </span>
        </Field>
        <div className="field field--check">
          <Checkbox label={t('person.sgk')} checked={f.sgk} disabled={f.payType === 'direct'} onChange={(e) => set('sgk', e.target.checked)} />
        </div>
        <Field id={fid('specialCase')} label={t('person.specialCase')} hint={t('person.specialCaseHint')} wide>
          <input className="input" autoComplete="off" value={f.specialCase} onChange={(e) => set('specialCase', e.target.value)} {...inputProps(fid('specialCase'), undefined, true)} />
        </Field>

        <output className="cost-preview field--wide" htmlFor={fid('amount')} aria-live="polite">
          <span className="cost-preview__label">{t('person.preview')}</span>
          {preview ? (
            <>
              <span className="cost-preview__value num">{fmt.money(preview.annual)}</span>
              <span className="cost-preview__meta">
                {t('person.previewMonthly', { v: fmt.money(preview.monthlyAvg) })}
                {raisePct !== 0 && ` · ${t('person.previewRaise', { pct: formatPercentTR(raisePct) })}`}
              </span>
            </>
          ) : (
            <span className="cost-preview__meta">{t('person.previewNone')}</span>
          )}
        </output>
        {/* işe giriş: ARGE süresi en sonda (mevcut alanların ve önizlemenin yeri değişmez) */}
        {hire && (
          <Field id={`${uid}-rdPct`} label={t('rd.field')} error={rdError} hint={rdSplit ? `${t('rd.hint')} ${t('hire.rdTotal', { pct: fmt.pct(rdSplit.payrollBp), rd: fmt.pct(rdSplit.rdBp) })}` : t('rd.hint')}>
            <input
              className="input num"
              inputMode="decimal"
              autoComplete="off"
              value={rd}
              onChange={(e) => { setRd(e.target.value); setRdError(undefined); }}
              {...inputProps(`${uid}-rdPct`, rdError, true)}
            />
          </Field>
        )}
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Birim / departman ekle

export function AddUnitDialog({ open, onClose, view, selectedId, onAdd }: {
  open: boolean;
  onClose: () => void;
  view: OrgState;
  selectedId: string | null;
  onAdd: (body: OpBody, name: string) => void;
}) {
  const uid = useId();
  const [f, setF] = useState<UnitForm>(blankUnit);
  const [errors, setErrors] = useState<FormErrors<UnitForm>>({});
  const [newId, setNewId] = useState(() => crypto.randomUUID());
  useEffect(() => {
    if (!open) return;
    setF({ ...blankUnit(), departmentId: defaultsFor(view, selectedId).departmentId });
    setErrors({});
    setNewId(crypto.randomUUID());
  }, [open]);
  const set = <K extends keyof UnitForm>(k: K, v: UnitForm[K]) => {
    setF((o) => ({ ...o, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };
  const heads = useMemo(() => {
    const act = view.people.filter((p) => p.active);
    return (f.kind === 'unit' ? act.filter((p) => p.departmentId === f.departmentId) : act).sort(byName);
  }, [view, f.kind, f.departmentId]);

  const submit = () => {
    const r = validateUnit(f, view, newId, nextAccent(view.departments));
    setErrors(r.errors);
    if (!r.body) {
      const first = Object.keys(r.errors)[0];
      if (first) document.getElementById(`${uid}-${first}`)?.focus();
      return;
    }
    onAdd(r.body, f.name.trim());
  };
  const fid = (k: keyof UnitForm) => `${uid}-${k}`;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('unit.addTitle')}
      size="md"
      actions={(
        <>
          <button type="button" className="button button--ghost" onClick={onClose}>{t('action.cancel')}</button>
          <button type="submit" form={`${uid}-form`} className="button button--primary">{t('unit.add')}</button>
        </>
      )}
    >
      <form id={`${uid}-form`} className="form" noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <fieldset className="form__group">
          <legend className="field__label">{t('unit.kind')}</legend>
          <div className="segmented" role="radiogroup" aria-label={t('unit.kind')}>
            {(['unit', 'department'] as const).map((k) => (
              <label key={k} className={f.kind === k ? 'segmented__item is-on' : 'segmented__item'}>
                <input type="radio" name={`${uid}-kind`} value={k} checked={f.kind === k} onChange={() => { set('kind', k); set('headPersonId', ''); }} />
                <span>{t(`unit.kind.${k}`)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <Field id={fid('name')} label={t('unit.name')} error={errors.name}>
          <input className="input" autoComplete="off" maxLength={120} value={f.name} onChange={(e) => set('name', e.target.value)} {...inputProps(fid('name'), errors.name)} />
        </Field>
        {f.kind === 'unit' && (
          <Field id={fid('departmentId')} label={t('unit.department')} error={errors.departmentId}>
            <Select value={f.departmentId} onChange={(e) => { set('departmentId', e.target.value); set('headPersonId', ''); }} {...inputProps(fid('departmentId'), errors.departmentId)}>
              {view.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </Field>
        )}
        <Field id={fid('description')} label={t('unit.description')} error={errors.description}>
          <input className="input" autoComplete="off" value={f.description} onChange={(e) => set('description', e.target.value)} {...inputProps(fid('description'), errors.description)} />
        </Field>
        <Field id={fid('headPersonId')} label={t('unit.head')}>
          <Select value={f.headPersonId} onChange={(e) => set('headPersonId', e.target.value)} id={fid('headPersonId')}>
            <option value="">{t('unit.headNone')}</option>
            {heads.map((p) => <option key={p.id} value={p.id}>{`${p.firstName} ${p.lastName}`}{p.title ? ` · ${p.title}` : ''}</option>)}
          </Select>
        </Field>
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Taşı… (sürüklemesiz taşıma)

/**
 * "Taşı…" (Task 17 fix round 1, R5b; WCAG 2.2 SC 2.5.7): sürükle-bırakın tek işaretçili karşılığı. Kişi için hedef
 * departman, birim ve yönetici; birim için hedef departman. Karar ve işlem bırakmayla aynı (moveModel.ts → dropToOp);
 * geçersiz seçimde sürüklemedeki Türkçe neden görünür ve "Taşı" kapalıdır. Sürükleme yerinde kalır.
 */
export function MoveDialog({ open, onClose, view, source, onMove }: {
  open: boolean;
  onClose: () => void;
  view: OrgState;
  /** Açılışta seçili kaynak (bilgi kartından ya da şemada seçili düğüm); yoksa kişi seçilir. */
  source: DragSource | null;
  onMove: (body: OpBody, name: string) => void;
}) {
  const uid = useId();
  const [src, setSrc] = useState<DragSource | null>(source);
  const [f, setF] = useState<MoveForm | null>(null);
  useEffect(() => {
    if (!open) return;
    setSrc(source);
    setF(source ? moveDefaults(view, source) : null);
    // yalnız açılışta (açıkken senaryo değişirse seçim korunur)
  }, [open]);
  const people = useMemo(() => view.people.filter((p) => p.active).sort(byName), [view]);
  const opts = src && f ? moveOptions(view, src, f) : null;
  const verdict = src && f ? moveVerdict(view, src, f) : null;
  const deptName = (id: string | null | undefined) => view.departments.find((d) => d.id === id)?.name ?? t('change.unknown');
  const unitName = (id: string | null | undefined) => view.units.find((u) => u.id === id)?.name ?? null;

  let subject = '';
  let name = '';
  if (src?.kind === 'person') {
    const p = view.people.find((x) => x.id === src.id);
    name = p ? `${p.firstName} ${p.lastName}` : t('change.unknown');
    const unit = unitName(p?.unitId);
    subject = t('move.personNow', { name, place: unit ? `${deptName(p?.departmentId)} / ${unit}` : deptName(p?.departmentId) });
  } else if (src?.kind === 'unit') {
    const u = view.units.find((x) => x.id === src.id);
    name = u?.name ?? t('change.unknown');
    subject = t('move.unitNow', { unit: name, n: fmt.count(view.people.filter((p) => p.active && p.unitId === src.id).length), department: deptName(u?.departmentId) });
  }
  const place = verdict?.ok ? movePlace(view, verdict.body) : null;

  const submit = () => { if (verdict?.ok) onMove(verdict.body, name); };
  const change = (field: keyof MoveForm, value: string) => setF((o) => (o ? moveFormChange(o, field, value) : o));
  const fid = (k: string) => `${uid}-${k}`;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t(src?.kind === 'unit' ? 'move.titleUnit' : 'move.titlePerson')}
      size="sm"
      actions={(
        <>
          <button type="button" className="button button--ghost" onClick={onClose}>{t('action.cancel')}</button>
          <button type="submit" form={`${uid}-form`} className="button button--primary" disabled={!verdict?.ok}>
            <Icon name="moveTo" size={16} />{t('move.submit')}
          </button>
        </>
      )}
    >
      <form id={`${uid}-form`} className="form move" noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
        {src?.kind !== 'unit' && (
          <Field id={fid('who')} label={t('move.who')}>
            <Select
              id={fid('who')}
              value={src?.kind === 'person' ? src.id : ''}
              onChange={(e) => {
                const next: DragSource = { kind: 'person', id: e.target.value };
                setSrc(next);
                setF(moveDefaults(view, next));
              }}
            >
              {!src && <option value="" disabled>{t('move.whoPick')}</option>}
              {people.map((p) => <option key={p.id} value={p.id}>{`${p.firstName} ${p.lastName}`}{p.title ? ` · ${p.title}` : ''}</option>)}
            </Select>
          </Field>
        )}
        {subject && <p className="move__subject">{subject}</p>}
        {opts && f && (
          <>
            <Field id={fid('departmentId')} label={t('move.department')}>
              <Select id={fid('departmentId')} value={f.departmentId} onChange={(e) => change('departmentId', e.target.value)}>
                {opts.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </Select>
            </Field>
            {src?.kind === 'person' && (
              <>
                <Field id={fid('unitId')} label={t('move.unit')}>
                  <Select id={fid('unitId')} value={f.unitId} onChange={(e) => change('unitId', e.target.value)}>
                    <option value="">{t('person.unitNone')}</option>
                    {opts.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </Select>
                </Field>
                <Field id={fid('managerId')} label={t('move.manager')}>
                  <Select id={fid('managerId')} value={f.managerId} onChange={(e) => change('managerId', e.target.value)}>
                    <option value="">{t('move.managerDefault')}</option>
                    {opts.managers.map((p) => <option key={p.id} value={p.id}>{`${p.firstName} ${p.lastName}`}{p.title ? ` · ${p.title}` : ''}</option>)}
                  </Select>
                </Field>
              </>
            )}
          </>
        )}
        {verdict && (
          <p className={verdict.ok ? 'move__result' : 'move__result move__result--refused'} role="status">
            {verdict.ok
              ? (src?.kind === 'unit'
                ? t('move.resultUnit', { department: place!.department })
                : t('move.result', { place: place!.unit ? `${place!.department} / ${place!.unit}` : place!.department, manager: place!.manager ?? t('move.noManager') }))
              : t(`dnd.reason.${verdict.reason}`)}
          </p>
        )}
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Onayla / arşivle

export function ApproveDialog({ open, onClose, name, summary, opCount, failing, busy, onConfirm, stale = false, pending = false }: {
  open: boolean;
  onClose: () => void;
  name: string;
  /** Canlıya yazılacak fark ve (varsa) canlıya yazılmayan senaryo varsayımı öngörüsü (F1). */
  summary: ApproveSummary | null;
  opCount: number;
  failing: number;
  busy: boolean;
  onConfirm: () => void;
  /** Son onay denemesinde senaryo başka oturumda değişmişti: özet yenilendi, yeniden onay istenir (F-B1). */
  stale?: boolean;
  /** Kaydı süren değişiklik var: onaylanan liste gösterilenle aynı olsun diye onay kayıt bitince açılır (F-B1). */
  pending?: boolean;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('approve.title')}
      size="sm"
      actions={(
        <>
          <button type="button" className="button button--ghost" onClick={onClose} disabled={busy}>{t('action.cancel')}</button>
          <button type="button" className="button button--primary" onClick={onConfirm} disabled={busy || pending || opCount === 0}>
            {busy ? t('approve.working') : t('approve.confirm')}
          </button>
        </>
      )}
    >
      <p>{t('approve.lead', { name })}</p>
      {stale && (
        <div className="notice notice--warning" role="alert">
          <Icon name="alert" className="notice__icon" />
          <p>{t('approve.stale')}</p>
        </div>
      )}
      {pending && (
        <div className="notice notice--neutral" role="status">
          <p>{t('approve.pending')}</p>
        </div>
      )}
      {opCount === 0 ? (
        <p className="field-hint">{t('approve.empty')}</p>
      ) : (
        <dl className="approve-sum">
          <div><dt>{t('approve.ops')}</dt><dd className="num">{opCount}</dd></div>
          {summary && (
            <>
              <div><dt>{t('approve.total')}</dt><dd className="num"><DeltaValue value={summary.applied.total.diff} whole /></dd></div>
              <div><dt>{t('approve.headcount')}</dt><dd className="num"><DeltaValue value={summary.applied.headcount.diff} money={false} /></dd></div>
            </>
          )}
        </dl>
      )}
      {opCount > 0 && summary?.projection && <ApproveProjection p={summary.projection} />}
      {failing > 0 && (
        <div className="notice notice--warning" role="status">
          <Icon name="alert" className="notice__icon" />
          <p>{t('approve.failing', { n: failing })}</p>
        </div>
      )}
    </Dialog>
  );
}

/**
 * Senaryonun kendi maliyet varsayımlarının (ücret artışı, parametre yılı) etkisi: öngörüdür, onay canlıya yazmaz
 * (canlı artışsızdır; artış canlıda "Artışlı görünüm" ile görülür). Canlıya yazılan farktan ayrı ve etiketli.
 */
function ApproveProjection({ p }: { p: NonNullable<ApproveSummary['projection']> }) {
  // etiket tutarın içerdiğini söyler: artış, parametre yılı ya da ikisi (fix round 3 Z13)
  const pct = formatPercentTR(p.raisePct);
  const raise = p.raisePct !== 0;
  const both = raise && p.yearDiffers;
  const label = both ? t('approve.projectionBoth', { pct, year: p.paramsYear })
    : raise ? t('approve.projection', { pct }) : t('approve.projectionYear', { year: p.paramsYear });
  const hint = both ? t('approve.projectionBothHint') : raise ? t('approve.projectionHint') : t('approve.projectionYearHint');
  return (
    <div className="approve-proj">
      <dl className="approve-sum approve-sum--proj">
        <div><dt>{label}</dt><dd className="num"><DeltaValue value={p.diff} whole /></dd></div>
      </dl>
      <p className="field-hint">{hint}</p>
    </div>
  );
}

export function ArchiveDialog({ open, onClose, name, busy, onConfirm }: {
  open: boolean; onClose: () => void; name: string; busy: boolean; onConfirm: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('archive.title')}
      size="sm"
      actions={(
        <>
          <button type="button" className="button button--ghost" onClick={onClose} disabled={busy}>{t('action.cancel')}</button>
          <button type="button" className="button button--secondary" onClick={onConfirm} disabled={busy}>{t('archive.confirm')}</button>
        </>
      )}
    >
      <p>{t('archive.body', { name })}</p>
    </Dialog>
  );
}
