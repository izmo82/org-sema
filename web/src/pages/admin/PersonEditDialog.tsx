// Canlı kişi düzeltmesi (yalnız yönetici, senaryo kapalıyken): ad, soyad, görev, işe başlama, özel durum, ARGE süresi
// (%; değişmediyse PATCH gövdesine girmez); fotoğraf
// yükle/kaldır (aydınlatma notuyla); "İşten ayrıldı" (sonuçları söyleyen onayla); "Kişinin verisini indir" (KVKK m.11).
// Ücret, efor, birim ve yönetici burada yok: "Bu değişiklik için senaryo açın" bağlantısı ScenarioBar "Yeni senaryo"
// akışını açar. Kural A (2026-12-10): ARGE hastane eforlarıyla birlikte %100 olmalı; sunucu `effortSum` derse açıklama
// ve "Efor ve ARGE'yi birlikte düzenle" düğmesi çıkar (birleşik düzenleyici, girilen ARGE değeriyle açılır). Yeni işe giriş (oluşturma kipi) senaryodaki kişi ekleme formunu `hire` ile kullanır (HireDialog).
// Yazmalar sunucuda oturum + admin + CSRF + Zod + denetim; başarıda canlı yapı yeniden çekilir (tüm ekranlar güncellenir).
// Tutar bu ekranda gösterilmez; KVKK dosyası yalnız bellekte Blob olarak indirilir (adında kişi adı yok).
import type { OrgState, Person } from '@os/domain';
import type { DeptTone } from '../../components/Avatar.tsx';
import type { PayrollParams } from '@os/cost';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { api, ApiError, describeError } from '../../api.ts';
import { editFormOf, exportFileName, type HireBody, istanbulDay, leaveEffects, leaveProblem, personPatch, photoProblem, PHOTO_TYPES, retentionLine, type PersonEditForm } from '../../admin/personForm.ts';
import { PersonAvatar } from '../../chart/ChartNode.tsx';
import { bumpPhoto } from '../../chart/photoRev.ts';
import { departmentTones } from '../../chart/tones.ts';
import { DayInput } from '../../components/Data.tsx';
import { Dialog } from '../../components/Dialog.tsx';
import { Icon } from '../../components/Icon.tsx';
import { useToast } from '../../components/Toast.tsx';
import { saveBlob } from '../../download.ts';
import { t, type TrKey } from '../../i18n/tr.ts';
import { formatRdInput, rdChange } from '../../rdInput.ts';
import { keys } from '../../scenario/data.ts';
import type { FormErrors, PersonForm } from '../../scenario/forms.ts';
import { AddPersonDialog, Field, inputProps } from '../../scenario/ScenarioDialogs.tsx';

const fullName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`.trim();

/** Ayarlar ekranıyla aynı sorgu anahtarı (SettingsPage): kayıt sonrası iki ekran aynı değeri görür. */
const RETENTION_KEY = ['settings', 'retention'] as const;

export function PersonEditDialog({ person, live, onClose, onOpenScenario, onEditEffort }: {
  /** Düzenlenen kişi (canlı); null iken kapalı. */
  person: Person | null;
  live: OrgState;
  onClose: () => void;
  /** "Bu değişiklik için senaryo açın": düzenleme kapanır, yeni senaryo kutusu açılır. */
  onOpenScenario: () => void;
  /** "Efor ve ARGE'yi birlikte düzenle": birleşik düzenleyici (girilen ARGE değeriyle; geçersiz/boşsa kayıtlı değer). */
  onEditEffort?: (rdBp: number | undefined) => void;
}) {
  const uid = useId();
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState<PersonEditForm | null>(null);
  const [errors, setErrors] = useState<FormErrors<PersonEditForm>>({});
  /** ARGE süresi (%) alanı: ad/görev formundan ayrı tutulur (personPatch sözleşmesi değişmez). */
  const [rd, setRd] = useState('');
  const [rdError, setRdError] = useState<TrKey | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** Sunucu Kural A'yı reddetti (`effortSum`): açıklama ve birleşik düzenleyici düğmesi. */
  const [effortSum, setEffortSum] = useState(false);
  const [nothing, setNothing] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const open = person !== null;

  // Açılışta canlı değerlerle doldurulur; açıkken canlı yeniden çekilse de yazılan form korunur. Sıfırlama çizim
  // sırasında: etkide yapılsa kutunun ilk karesinde önceki kişinin alanları bir an görünürdü.
  const [formFor, setFormFor] = useState<string | null>(null);
  const pid = person?.id ?? null;
  if (pid !== formFor) {
    setFormFor(pid);
    if (person) {
      setF(editFormOf(person));
      setRd(formatRdInput(person.rdBp));
      setRdError(undefined);
      setErrors({});
      setProblem(null);
      setEffortSum(false);
      setNothing(false);
      setLeaving(false);
    }
  }

  // canlıdaki güncel kayıt (fotoğraf durumu yükleme/kaldırma sonrası buradan gelir)
  const current = person ? live.people.find((p) => p.id === person.id) ?? person : null;
  const tone = useMemo(() => (current ? departmentTones(live.departments).get(current.departmentId) ?? null : null), [live, current]);

  const set = <K extends keyof PersonEditForm>(k: K, v: PersonEditForm[K]) => {
    setF((o) => (o ? { ...o, [k]: v } : o));
    setNothing(false);
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const save = async () => {
    if (!current || !f || busy) return;
    const r = personPatch(f, current);
    const rdc = rdChange(rd, current.rdBp);
    setErrors(r.errors);
    setRdError(rdc.error);
    setProblem(null);
    setEffortSum(false);
    if (Object.keys(r.errors).length > 0 || rdc.error) {
      const first = Object.keys(r.errors)[0] ?? 'rdPct';
      document.getElementById(`${uid}-${first}`)?.focus();
      return;
    }
    const patch = rdc.rdBp === undefined ? r.patch : { ...r.patch, rdBp: rdc.rdBp };
    if (!patch) {
      setNothing(true);
      return;
    }
    setBusy(true);
    try {
      await api.send('PATCH', `/api/people/${encodeURIComponent(current.id)}`, patch);
      await qc.invalidateQueries({ queryKey: keys.org });
      toast.show(t('personEdit.saved', { name: fullName({ firstName: patch.firstName ?? current.firstName, lastName: patch.lastName ?? current.lastName }) }), 'success');
      onClose();
    } catch (e) {
      void qc.invalidateQueries({ queryKey: keys.org });
      if (e instanceof ApiError && e.code === 'effortSum') setEffortSum(true);
      else setProblem(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const runExport = async () => {
    if (!current || exporting) return;
    setExporting(true);
    try {
      const data = await api.get<unknown>(`/api/people/${encodeURIComponent(current.id)}/export`);
      const name = exportFileName(current.employeeNo, istanbulDay());
      saveBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), name);
      toast.show(t('personEdit.exported', { file: name }), 'success');
    } catch (e) {
      toast.show(describeError(e), 'error');
    } finally {
      setExporting(false);
    }
  };

  const fid = (k: keyof PersonEditForm) => `${uid}-${k}`;
  return (
    <>
      <Dialog
        open={open && !leaving}
        onClose={() => { if (!busy) onClose(); }}
        title={current ? t('personEdit.title', { name: fullName(current) }) : ''}
        size="lg"
        actions={(
          <>
            <button type="button" className="button button--ghost" onClick={onClose} disabled={busy}>{t('action.cancel')}</button>
            <button type="submit" form={`${uid}-form`} className="button button--primary" disabled={busy} aria-busy={busy || undefined}>
              {busy ? t('live.saving') : t('personEdit.save')}
            </button>
          </>
        )}
      >
        {current && f && (
          <div className="live-edit">
            <p className="live-note"><Icon name="info" size={16} /><span>{t('live.note')}</span></p>
            <form id={`${uid}-form`} className="form form--grid" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
              <Field id={fid('firstName')} label={t('person.firstName')} error={errors.firstName}>
                <input className="input" autoComplete="off" value={f.firstName} onChange={(e) => set('firstName', e.target.value)} {...inputProps(fid('firstName'), errors.firstName)} />
              </Field>
              <Field id={fid('lastName')} label={t('person.lastName')} error={errors.lastName}>
                <input className="input" autoComplete="off" value={f.lastName} onChange={(e) => set('lastName', e.target.value)} {...inputProps(fid('lastName'), errors.lastName)} />
              </Field>
              <Field id={fid('title')} label={t('person.title')} error={errors.title}>
                <input className="input" autoComplete="off" value={f.title} onChange={(e) => set('title', e.target.value)} {...inputProps(fid('title'), errors.title)} />
              </Field>
              <Field id={fid('startDate')} label={t('person.startDate')} error={errors.startDate} hint={t('person.startDateOptionalHint')}>
                <DayInput value={f.startDate} onChange={(v) => set('startDate', v)} {...inputProps(fid('startDate'), errors.startDate, true)} />
              </Field>
              <Field id={fid('specialCase')} label={t('person.specialCase')} error={errors.specialCase} hint={t('person.specialCaseHint')} wide>
                <input className="input" autoComplete="off" value={f.specialCase} onChange={(e) => set('specialCase', e.target.value)} {...inputProps(fid('specialCase'), errors.specialCase, true)} />
              </Field>
              <Field id={`${uid}-rdPct`} label={t('rd.field')} error={rdError} hint={t('rd.hint')}>
                <input
                  className="input num"
                  inputMode="decimal"
                  autoComplete="off"
                  value={rd}
                  onChange={(e) => { setRd(e.target.value); setNothing(false); setRdError(undefined); }}
                  {...inputProps(`${uid}-rdPct`, rdError, true)}
                />
              </Field>
            </form>
            {nothing && <p className="field-hint live-edit__nothing" role="status">{t('live.nothing')}</p>}
            {problem && (
              <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{problem}</p></div>
            )}
            {effortSum && (
              <div className="notice notice--danger live-edit__effort-sum" role="alert">
                <Icon name="alert" className="notice__icon" />
                <div>
                  <p>{t('personEdit.effortSum')}</p>
                  {onEditEffort && (
                    <button
                      type="button"
                      className="button button--secondary"
                      onClick={() => { const v = rdChange(rd, current.rdBp); onEditEffort(v.error ? undefined : v.rdBp); }}
                    >
                      <Icon name="sliders" size={16} />{t('personEdit.effortSumAction')}
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="live-scenario">
              <p>{t('live.scenarioNote')}</p>
              <button type="button" className="button button--secondary button--sm" onClick={onOpenScenario} disabled={busy}>
                <Icon name="scenarios" size={16} />{t('live.scenarioLink')}
              </button>
            </div>

            <PhotoSection person={current} tone={tone} disabled={busy} />

            <section className="live-section" aria-labelledby={`${uid}-other`}>
              <h3 id={`${uid}-other`} className="live-section__title">{t('personEdit.other')}</h3>
              <div className="live-actions">
                <div className="live-action">
                  <button type="button" className="button button--secondary button--sm" onClick={() => { void runExport(); }} disabled={exporting || busy} aria-describedby={`${uid}-exp`}>
                    <Icon name="download" size={16} />{exporting ? t('personEdit.exporting') : t('personEdit.export')}
                  </button>
                  <p id={`${uid}-exp`} className="field-hint">{t('personEdit.exportHint')}</p>
                </div>
                <div className="live-action">
                  <button type="button" className="button button--secondary button--sm" onClick={() => setLeaving(true)} disabled={busy} aria-describedby={`${uid}-leave`}>
                    <Icon name="logout" size={16} />{t('personEdit.leave')}
                  </button>
                  <p id={`${uid}-leave`} className="field-hint">{t('personEdit.leaveHint')}</p>
                </div>
              </div>
            </section>
          </div>
        )}
      </Dialog>
      {current && (
        <LeaveDialog
          open={open && leaving}
          person={current}
          live={live}
          onCancel={() => setLeaving(false)}
          onDone={onClose}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------- Fotoğraf

function PhotoSection({ person, tone, disabled }: { person: Person; tone: DeptTone | null; disabled: boolean }) {
  const uid = useId();
  const qc = useQueryClient();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  useEffect(() => { setError(null); }, [person.id]);

  const upload = async (file: File) => {
    const problem: TrKey | null = photoProblem(file);
    if (problem) {
      setError(t(problem));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', file, 'photo');
      await api.send('PUT', `/api/people/${encodeURIComponent(person.id)}/photo`, fd);
      bumpPhoto(person.id);
      await qc.invalidateQueries({ queryKey: keys.org });
      toast.show(t('personEdit.photoSaved'), 'success');
    } catch (e) {
      // sunucunun boyut/tür hataları Türkçe (413 → boyut sınırı, invalidImage → biçim)
      setError(e instanceof ApiError && e.code === 'payload_too_large' ? t('photo.err.size') : describeError(e));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.send('DELETE', `/api/people/${encodeURIComponent(person.id)}/photo`);
      // Sürüm artırılmaz: canlı yeniden çekilince hasPhoto false olur ve kartlar baş harfe döner. Artırılsaydı yeni
      // veri çizilmeden önce kartlar silinmiş fotoğrafı yeni adresle bir kez daha ister (404). Sonraki yükleme zaten
      // sürümü artırır.
      await qc.invalidateQueries({ queryKey: keys.org });
      toast.show(t('personEdit.photoRemoved'), 'success');
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
      setConfirmRemove(false);
    }
  };

  return (
    <section className="live-section photo-edit" aria-labelledby={`${uid}-title`}>
      <h3 id={`${uid}-title`} className="live-section__title">{t('personEdit.photo')}</h3>
      <div className="photo-edit__row">
        <PersonAvatar personId={person.id} firstName={person.firstName} lastName={person.lastName} hasPhoto={person.hasPhoto} tone={tone} size="lg" />
        <div className="photo-edit__body">
          <p className="photo-edit__consent" id={`${uid}-consent`}><Icon name="info" size={16} /><span>{t('personEdit.photoConsent')}</span></p>
          <p className="field-hint" id={`${uid}-hint`}>{person.hasPhoto ? t('personEdit.photoHint') : `${t('personEdit.photoNone')} ${t('personEdit.photoHint')}`}</p>
          <input
            ref={input}
            type="file"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            accept={PHOTO_TYPES.join(',')}
            onChange={(e) => { const file = e.target.files?.[0]; if (file) void upload(file); }}
          />
          <div className="photo-edit__buttons">
            <button
              type="button"
              className="button button--secondary button--sm"
              onClick={() => input.current?.click()}
              disabled={busy || disabled}
              aria-describedby={`${uid}-consent ${uid}-hint`}
              aria-busy={busy || undefined}
            >
              <Icon name="upload" size={16} />
              {busy ? t('personEdit.photoUploading') : t(person.hasPhoto ? 'personEdit.photoReplace' : 'personEdit.photoUpload')}
            </button>
            {person.hasPhoto && (
              <button type="button" className="button button--ghost button--sm" onClick={() => setConfirmRemove(true)} disabled={busy || disabled}>
                <Icon name="trash" size={16} />{t('personEdit.photoRemove')}
              </button>
            )}
          </div>
          {error && <p className="field-error" role="alert">{error}</p>}
        </div>
      </div>
      <Dialog
        open={confirmRemove}
        onClose={() => { if (!busy) setConfirmRemove(false); }}
        size="sm"
        title={t('personEdit.photoRemoveTitle')}
        actions={(
          <>
            <button type="button" className="button button--ghost" onClick={() => setConfirmRemove(false)} disabled={busy}>{t('action.cancel')}</button>
            <button type="button" className="button button--primary" onClick={() => { void remove(); }} disabled={busy} aria-busy={busy || undefined}>{t('personEdit.photoRemove')}</button>
          </>
        )}
      >
        <p>{t('personEdit.photoRemoveBody', { name: fullName(person) })}</p>
      </Dialog>
    </section>
  );
}

// ---------------------------------------------------------------- İşten ayrılış

function LeaveDialog({ open, person, live, onCancel, onDone }: {
  open: boolean; person: Person; live: OrgState; onCancel: () => void; onDone: () => void;
}) {
  const uid = useId();
  const qc = useQueryClient();
  const toast = useToast();
  const [leftAt, setLeftAt] = useState(istanbulDay);
  const [error, setError] = useState<TrKey | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // her açılışta bugünün tarihi ve temiz hata durumu (çizim sırasında: ilk karede eski değer görünmez)
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setLeftAt(istanbulDay());
      setError(null);
      setProblem(null);
    }
  }
  const retention = useQuery({
    queryKey: RETENTION_KEY,
    queryFn: () => api.get<{ leaverPurgeDays: number | null }>('/api/settings/retention'),
    enabled: open,
  });
  const effects = useMemo(() => leaveEffects(live, person.id), [live, person.id]);
  // okunamazsa (ör. ağ) "okunamadı" yazılır; değer gelene dek yükleniyor
  const rl = retentionLine(retention.isSuccess ? retention.data.leaverPurgeDays : undefined);
  const retentionText = retention.isPending ? null : rl.key === 'leave.retentionOn' ? t('leave.retentionOn', { days: rl.days }) : t(rl.key);

  const confirm = async () => {
    const p = leaveProblem(leftAt, person.startDate);
    setError(p);
    if (p) {
      document.getElementById(`${uid}-date`)?.focus();
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      await api.send('POST', `/api/people/${encodeURIComponent(person.id)}/leave`, { leftAt });
      await qc.invalidateQueries({ queryKey: keys.org });
      toast.show(t('leave.done', { name: fullName(person) }), 'success');
      onDone();
    } catch (e) {
      void qc.invalidateQueries({ queryKey: keys.org });
      setProblem(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => { if (!busy) onCancel(); }}
      size="md"
      title={t('leave.title', { name: fullName(person) })}
      actions={(
        <>
          <button type="button" className="button button--ghost" onClick={onCancel} disabled={busy}>{t('action.cancel')}</button>
          <button type="button" className="button button--primary" onClick={() => { void confirm(); }} disabled={busy} aria-busy={busy || undefined}>
            {busy ? t('live.saving') : t('leave.confirm')}
          </button>
        </>
      )}
    >
      <div className="leave-confirm">
        <Field id={`${uid}-date`} label={t('leave.date')} error={error ?? undefined} hint={t('fmt.dayHint')}>
          <DayInput value={leftAt} onChange={(v) => { setLeftAt(v); setError(null); }} {...inputProps(`${uid}-date`, error ?? undefined, true)} />
        </Field>
        <p className="leave-confirm__lead">{t('leave.lead')}</p>
        <ul className="leave-confirm__list">
          <li>{t('leave.effectChart')}</li>
          {effects.reports > 0 && (
            <li>{effects.managerName ? t('leave.effectReports', { n: effects.reports, manager: effects.managerName }) : t('leave.effectReportsNone', { n: effects.reports })}</li>
          )}
          {effects.headOf.length > 0 && <li>{t('leave.effectHead', { names: effects.headOf.join(', ') })}</li>}
          <li aria-busy={retentionText === null || undefined}>{retentionText ?? t('app.loading')}</li>
          <li>{t('leave.undoNote')}</li>
        </ul>
        {problem && (
          <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{problem}</p></div>
        )}
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Yeni işe giriş (oluşturma kipi)

/** Canlıda yeni kişi: senaryodaki kişi ekleme formu (alanlar ve doğrulama aynı), gönderim POST /api/people. */
export function HireDialog({ open, nodeId, resume = null, live, params, onClose, onOpenScenario, onAddHospital }: {
  open: boolean;
  /** Ön doldurma: şemada üzerine gelinen birim/departman/kişi düğümü (nodeIds biçimi) ya da null. */
  nodeId: string | null;
  /** "Hastane ekle" kutusundan dönüş: form sıfırlanmaz; eklenen hastane (varsa) kadro hastanesi olur (Z-C1). */
  resume?: { hospitalId: string | null } | null;
  live: OrgState;
  params: PayrollParams | null;
  onClose: () => void;
  /** Yapı eksikken yollar (fix round 2 Z4). */
  onOpenScenario?: () => void;
  onAddHospital?: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const onHire = async (body: HireBody, name: string): Promise<FormErrors<PersonForm> | null> => {
    try {
      await api.send('POST', '/api/people', body);
      await qc.invalidateQueries({ queryKey: keys.org });
      toast.show(t('hire.done', { name }), 'success');
      onClose();
      return null;
    } catch (e) {
      void qc.invalidateQueries({ queryKey: keys.org });
      if (e instanceof ApiError && e.code === 'employeeNoTaken') return { employeeNo: 'opErr.employeeNoTaken' };
      if (e instanceof ApiError && e.code === 'duplicate') return { employeeNo: 'person.err.employeeNoLive' };
      toast.show(describeError(e), 'error');
      return {};
    }
  };
  return (
    <AddPersonDialog
      open={open}
      onClose={onClose}
      view={live}
      live={live}
      params={params}
      raisePct={0}
      selectedId={nodeId}
      onAdd={() => undefined}
      hire={{ onHire, onOpenScenario, onAddHospital }}
      resume={resume}
    />
  );
}

