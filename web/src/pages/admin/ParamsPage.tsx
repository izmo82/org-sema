// /yonetim/parametreler: bordro parametreleri (yıl başına). Her iki rol açar (GET kullanıcıya açık); kullanıcı salt
// okunur görür, yönetici düzenler. Oranlar yüzde ("21,75"), tutarlar ₺ ("33.030,00") girilir; dönüşüm ve doğrulama
// admin/paramsForm.ts'te (testli). Kayıt PUT /api/payroll-params/:yıl, öncesinde maliyetlerin yeniden hesaplanacağını
// söyleyen onay. Kayıttan sonra parametre sorgusu yenilenir; maliyet ekranları yeni değerlerle hesaplar.
// URL yalnız yılı taşır (?yil=2026); hiçbir değer URL'ye, depoya ya da hata metnine yazılmaz.
import type { PayrollParams } from '@os/cost';
import { useQueryClient } from '@tanstack/react-query';
import { Fragment, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import {
  FIELD_ORDER, NOTE_MAX, addBracket, formatDecimalTR, formatRatePctTR, freshAfterAdd, freshAfterRemove, freshAfterSync, fromForm, noteSegments,
  parseDecimalTR, removeBracket, syncFromServer, toForm, visibleBracketErrors, type BracketRow, type EditorSync, type FormErrors,
  type ParamsForm,
} from '../../admin/paramsForm.ts';
import { api, ApiError, describeError } from '../../api.ts';
import { pickPayrollParams, type ParamsRow } from '../../chart/payrollYear.ts';
import { Empty, Select, Skeleton, Switch, TableWrap } from '../../components/Data.tsx';
import { Dialog } from '../../components/Dialog.tsx';
import { Icon } from '../../components/Icon.tsx';
import { BarActions, BarScope, useLeaveGuard } from '../../components/Shell.tsx';
import { useToast } from '../../components/Toast.tsx';
import { fmt, parseMoneyTR } from '../../format.ts';
import { t, type TrKey } from '../../i18n/tr.ts';
import { prefersReducedMotion } from '../../motion.ts';
import { keys, usePayrollParams } from '../../scenario/data.ts';
import { useSession } from '../../session.tsx';

const YEAR_PARAM = 'yil';

const emptyForm = (): ParamsForm => ({
  minWageGross: '', multiplier: '', employeeSgk: '', employeeUnemployment: '', employerSgk: '', incentivePoints: '',
  employerUnemployment: '', sgdpEmployee: '', sgdpEmployer: '', stampTaxRate: '', brackets: [{ upTo: '', rate: '' }],
  minWageExemption: true, verified: false, sourceNote: '',
});

type Scalar = Exclude<keyof ParamsForm, 'brackets' | 'minWageExemption' | 'verified'>;

export function ParamsPage() {
  const { isAdmin } = useSession();
  const params = usePayrollParams({ refetchOnFocus: true });
  const [search, setSearch] = useSearchParams();
  const rows = useMemo(() => [...(params.data ?? [])].sort((a, b) => b.year - a.year), [params.data]);
  const used = params.data ? pickPayrollParams(params.data) : null;
  // taslak: henüz kaydedilmemiş yeni yıl (yalnız bellekte)
  const [draft, setDraft] = useState<{ year: number; form: ParamsForm } | null>(null);
  const [newYearOpen, setNewYearOpen] = useState(false);

  const asked = Number(search.get(YEAR_PARAM));
  const year = draft && asked === draft.year ? draft.year
    : rows.some((r) => r.year === asked) ? asked
    : used?.year ?? rows[0]?.year ?? null;
  const row = rows.find((r) => r.year === year) ?? null;
  const isDraft = draft !== null && year === draft.year && !row;

  const selectYear = (y: number) => setSearch((s) => { const n = new URLSearchParams(s); n.set(YEAR_PARAM, String(y)); return n; }, { replace: true });

  return (
    <div className="page page--admin page--params">
      <header className="page-head admin-head">
        <h1 className="page-title">{t('page.parametreler')}</h1>
      </header>
      <p className="page-lead admin-lead">{t('params.lead')}</p>
      {params.data && <BarScope>{t('params.scope', { n: rows.length })}</BarScope>}
      {isAdmin && rows.length > 0 && (
        <BarActions>
          <button type="button" className="button button--secondary button--sm" onClick={() => setNewYearOpen(true)}>
            <Icon name="plus" size={16} />{t('params.newYear')}
          </button>
        </BarActions>
      )}

      {params.error ? (
        <div className="admin-state">
          <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{describeError(params.error)}</p></div>
          <button type="button" className="button button--secondary" onClick={() => { void params.refetch(); }}>{t('action.retry')}</button>
        </div>
      ) : params.isPending ? (
        <Skeleton rows={6} />
      ) : rows.length === 0 && !isDraft ? (
        <Empty
          title={t('params.emptyTitle')}
          action={isAdmin ? (
            <button type="button" className="button button--primary" onClick={() => setNewYearOpen(true)}>
              <Icon name="plus" size={16} />{t('params.firstYear')}
            </button>
          ) : undefined}
        >
          <p>{isAdmin ? t('params.emptyBodyAdmin') : t('params.emptyBodyUser')}</p>
        </Empty>
      ) : year !== null && (
        isAdmin ? (
          <ParamsEditor
            // yıl başına bir düzenleyici: sunucu verisi değişince yeniden kurulmaz (kaydedilmemiş değişiklik atılmaz)
            key={`${year}:${isDraft ? 'draft' : 'saved'}`}
            year={year}
            rows={rows}
            draftYear={draft?.year ?? null}
            usedYear={used?.year ?? null}
            initial={isDraft ? draft!.form : toForm(row!.params)}
            revision={isDraft ? null : row!.revision ?? null}
            isDraft={isDraft}
            onSelectYear={(y) => { if (draft && y !== draft.year) setDraft(null); selectYear(y); }}
            onSaved={(y) => { if (draft?.year === y) setDraft(null); selectYear(y); }}
          />
        ) : (
          <ParamsView year={year} rows={rows} usedYear={used?.year ?? null} params={row!.params} onSelectYear={selectYear} />
        )
      )}

      {isAdmin && (
        <NewYearDialog
          open={newYearOpen}
          from={row && !isDraft ? row.year : null}
          taken={rows.map((r) => r.year)}
          onClose={() => setNewYearOpen(false)}
          onCreate={(y) => {
            const base = row && !isDraft ? { ...toForm(row.params), verified: false, sourceNote: '' } : emptyForm();
            setDraft({ year: y, form: base });
            setNewYearOpen(false);
            selectYear(y);
          }}
        />
      )}
    </div>
  );
}

/** Yıl seçici + durum: düzenleyici ve salt okunur görünüm ortak. */
export function YearBar({ year, rows, draftYear, usedYear, verified, onSelectYear, children }: {
  year: number; rows: readonly { year: number }[]; draftYear: number | null; usedYear: number | null; verified: boolean;
  onSelectYear: (y: number) => void; children?: ReactNode;
}) {
  const id = useId();
  const years = [...new Set([...rows.map((r) => r.year), ...(draftYear !== null ? [draftYear] : [])])].sort((a, b) => b - a);
  return (
    <div className="params-yearbar">
      <div className="field params-yearbar__year">
        <label htmlFor={id} className="field__label">{t('params.year')}</label>
        <Select id={id} value={String(year)} onChange={(e) => onSelectYear(Number(e.target.value))}>
          {years.map((y) => (
            <option key={y} value={y}>{y === draftYear && !rows.some((r) => r.year === y) ? t('params.draftOption', { year: y }) : String(y)}</option>
          ))}
        </Select>
      </div>
      <span className={verified ? 'user-status user-status--active' : 'user-status user-status--warn'}>
        {verified ? <Icon name="check" size={14} /> : <Icon name="alert" size={14} />}
        {t(verified ? 'params.status.verified' : 'params.status.unverified')}
      </span>
      {usedYear === year && <span className="params-yearbar__used">{t('params.usedNow')}</span>}
      {children}
    </div>
  );
}

// --- Yönetici: düzenleyici ---

function ParamsEditor({ year, rows, draftYear, usedYear, initial, revision, isDraft, onSelectYear, onSaved }: {
  year: number; rows: readonly ParamsRow[]; draftYear: number | null; usedYear: number | null; initial: ParamsForm;
  /** Düzenleyicinin gördüğü sunucu satırının sürümü (taslak yılda null). */
  revision: number | null;
  isDraft: boolean; onSelectYear: (y: number) => void; onSaved: (y: number) => void;
}) {
  const uid = useId();
  const qc = useQueryClient();
  const toast = useToast();
  const [sync, setSync] = useState<EditorSync>({ base: initial, form: initial, conflict: false });
  const { form, base } = sync;
  const setForm = (f: ParamsForm | ((f: ParamsForm) => ParamsForm)) =>
    setSync((s) => ({ ...s, form: typeof f === 'function' ? f(s.form) : f }));
  // sunucu verisi değişti mi (başka yönetici ya da kendi kaydımız): değişiklik korunur, gerekirse uyarı (paramsForm.ts)
  const incoming = JSON.stringify(initial);
  const [seen, setSeen] = useState(incoming);
  const [ownSave, setOwnSave] = useState(false);
  const [tried, setTried] = useState(false);
  // yeni eklenen dilim satırları: hatası satırdan ayrılınca ya da sonraki kayıt denemesinde görünür
  const [fresh, setFresh] = useState<number[]>([]);
  if (incoming !== seen) {
    const next = syncFromServer(sync, initial, ownSave);
    setSeen(incoming);
    setOwnSave(false);
    setSync(next);
    // sunucu formu benimsendiyse eski "yeni satır" işaretleri sıfırlanır
    setFresh((f) => freshAfterSync(f, sync, next));
  }
  const [confirm, setConfirm] = useState<PayrollParams | null>(null);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [leave, setLeave] = useState<{ year: number } | { go: () => void } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const conflictRef = useRef<HTMLDivElement>(null);

  const dirty = isDraft || JSON.stringify(form) !== JSON.stringify(base);
  const result = useMemo(() => fromForm(form, year), [form, year]);
  const allErrors: FormErrors = tried && !result.ok ? result.errors : {};
  const errors: FormErrors = { ...allErrors, brackets: visibleBracketErrors(allErrors.brackets, fresh) };
  const shownInvalid = Object.entries(errors).some(([k, v]) => (k === 'brackets' ? (v as unknown[] | undefined)?.some(Boolean) : Boolean(v)));
  const set = <K extends keyof ParamsForm>(k: K, v: ParamsForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  // onaylı ayrılışta koruma kalkar (taslak yılda form sıfırlansa da "kaydedilmemiş" sayılır; çıkışta tarayıcı uyarısı çıkmasın)
  const [leaving, setLeaving] = useState(false);
  useLeaveGuard(dirty && !busy && !leaving, (go) => setLeave({ go }));

  const focusFirstError = (errs: FormErrors) => {
    const field = FIELD_ORDER.find((k) => errs[k]);
    const bi = errs.brackets?.findIndex(Boolean) ?? -1;
    const fieldIdx = field ? FIELD_ORDER.indexOf(field) : Infinity;
    // dilimler kaynak notundan önce gelir
    const target = bi >= 0 && fieldIdx >= FIELD_ORDER.indexOf('sourceNote')
      ? `${uid}-b${bi}-${errs.brackets![bi]!.upTo ? 'upTo' : 'rate'}`
      : field ? `${uid}-${field}` : null;
    if (target) document.getElementById(target)?.focus();
  };

  const trySave = () => {
    setTried(true);
    setFresh([]);
    setSaveErr(null);
    if (!result.ok) {
      focusFirstError(result.errors);
      return;
    }
    setConfirm(result.params);
  };

  const save = async () => {
    if (!confirm) return;
    setBusy(true);
    setSaveErr(null);
    try {
      // Görülen sürümle yazılır: arada başka oturum kaydettiyse sunucu 409 paramsStale döner, üzerine sessizce yazılmaz (F-A1).
      await api.send('PUT', `/api/payroll-params/${year}`, confirm, revision === null ? undefined : { 'x-params-revision': String(revision) });
      setOwnSave(true); // dönen veri kendi kaydımız: benimsenir, "başka yönetici" uyarısı açılmaz
      await qc.invalidateQueries({ queryKey: keys.params });
      toast.show(t('params.saved', { year }), 'success');
      setConfirm(null);
      onSaved(year);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.code === 'paramsStale') {
        // Güncel değerler gelir; değişiklikler korunur ve mevcut "başka yönetici güncelledi" uyarısı açılır
        // (syncFromServer). Yönetici uyarıyı gördükten sonra isterse yeniden kaydeder.
        setConfirm(null);
        toast.show(describeError(e), 'error');
        await qc.invalidateQueries({ queryKey: keys.params });
      } else setSaveErr(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const ceiling = (() => {
    const w = parseMoneyTR(form.minWageGross);
    const m = parseDecimalTR(form.multiplier);
    return w !== null && w > 0 && m !== null && m > 0 ? Math.round(w * m) : null;
  })();

  const field = (k: Scalar, label: TrKey, unit: 'pct' | 'try' | null, hint?: TrKey, extra?: ReactNode) => (
    <ParamField
      id={`${uid}-${k}`}
      label={t(label)}
      unit={unit}
      hint={hint ? t(hint) : undefined}
      error={errors[k] ? t(errors[k]!) : undefined}
      value={form[k]}
      onChange={(v) => set(k, v)}
      extra={extra}
    />
  );

  return (
    <>
      <YearBar
        year={year}
        rows={rows}
        draftYear={draftYear}
        usedYear={usedYear}
        verified={!isDraft && initial.verified}
        onSelectYear={(y) => { if (y === year) return; if (dirty) setLeave({ year: y }); else onSelectYear(y); }}
      />
      {sync.conflict && (
        <div id={`${uid}-conflict`} ref={conflictRef} tabIndex={-1} className="notice notice--warning params-note" role="alert">
          <Icon name="alert" className="notice__icon" />
          <div>
            <p>{t('params.conflict', { year })}</p>
            <button
              type="button"
              className="button button--secondary button--sm params-note__action"
              onClick={() => { setSync((s) => ({ ...s, form: s.base, conflict: false })); setTried(false); setFresh([]); }}
            >
              {t('params.conflictReload')}
            </button>
          </div>
        </div>
      )}
      {isDraft && (
        <div className="notice notice--warning params-note" role="status"><Icon name="info" className="notice__icon" /><p>{t('params.draftNote', { year })}</p></div>
      )}

      <form ref={formRef} className="params-form" noValidate onSubmit={(e) => { e.preventDefault(); trySave(); }}>
        <fieldset className="params-section">
          <legend className="params-section__title">{t('params.section.wage')}</legend>
          <div className="params-grid">
            {field('minWageGross', 'params.minWageGross', 'try')}
            {field('multiplier', 'params.multiplier', null, 'params.multiplierHint',
              ceiling !== null ? <p className="field-hint params-derived">{t('params.ceiling', { value: fmt.money(ceiling) })}</p> : null)}
          </div>
        </fieldset>

        <fieldset className="params-section">
          <legend className="params-section__title">{t('params.section.employee')}</legend>
          <div className="params-grid">
            {field('employeeSgk', 'params.employeeSgk', 'pct')}
            {field('employeeUnemployment', 'params.employeeUnemployment', 'pct')}
          </div>
        </fieldset>

        <fieldset className="params-section">
          <legend className="params-section__title">{t('params.section.employer')}</legend>
          <div className="params-grid">
            {field('employerSgk', 'params.employerSgk', 'pct', 'params.employerSgkHint')}
            {field('incentivePoints', 'params.incentivePoints', 'pct', 'params.incentiveHint')}
            {field('employerUnemployment', 'params.employerUnemployment', 'pct')}
          </div>
        </fieldset>

        <fieldset className="params-section">
          <legend className="params-section__title">{t('params.section.sgdp')}</legend>
          <div className="params-grid">
            {field('sgdpEmployee', 'params.sgdpEmployee', 'pct')}
            {field('sgdpEmployer', 'params.sgdpEmployer', 'pct')}
          </div>
        </fieldset>

        <fieldset className="params-section">
          <legend className="params-section__title">{t('params.section.stamp')}</legend>
          <div className="params-grid">
            {field('stampTaxRate', 'params.stampTaxRate', 'pct')}
            <div className="field">
              <Switch
                label={t('params.minWageExemption')}
                checked={form.minWageExemption}
                aria-describedby={`${uid}-mwe-hint`}
                onChange={(e) => set('minWageExemption', e.target.checked)}
              />
              <p id={`${uid}-mwe-hint`} className="field-hint">{t('params.minWageExemptionHint')}</p>
            </div>
          </div>
        </fieldset>

        <fieldset className="params-section params-section--wide">
          <legend className="params-section__title">{t('params.section.tax')}</legend>
          <p className="field-hint params-section__hint">{t('params.bracket.hint')}</p>
          <BracketEditor
            uid={uid}
            rows={form.brackets}
            errors={errors.brackets}
            onChange={(b) => set('brackets', b)}
            onAdd={() => { setFresh((f) => freshAfterAdd(f, form.brackets)); set('brackets', addBracket(form.brackets)); }}
            onRemove={(i) => { setFresh((f) => freshAfterRemove(f, i)); set('brackets', removeBracket(form.brackets, i)); }}
            onLeaveRow={(i) => setFresh((f) => (f.includes(i) ? f.filter((x) => x !== i) : f))}
          />
        </fieldset>

        <fieldset className="params-section params-section--wide">
          <legend className="params-section__title">{t('params.section.source')}</legend>
          <div className="field">
            <Switch
              label={t('params.verified')}
              checked={form.verified}
              aria-describedby={`${uid}-verified-hint`}
              onChange={(e) => set('verified', e.target.checked)}
            />
            <p id={`${uid}-verified-hint`} className="field-hint">{t('params.verifiedHint')}</p>
          </div>
          <div className="field">
            <label htmlFor={`${uid}-sourceNote`} className="field__label">{t('params.sourceNote')}</label>
            <textarea
              id={`${uid}-sourceNote`}
              className="input params-note-input"
              rows={8}
              value={form.sourceNote}
              aria-invalid={errors.sourceNote ? true : undefined}
              aria-describedby={`${uid}-sourceNote-hint${errors.sourceNote ? ` ${uid}-sourceNote-err` : ''}`}
              onChange={(e) => set('sourceNote', e.target.value)}
            />
            <p id={`${uid}-sourceNote-hint`} className="field-hint">
              {t('params.sourceNoteHint')} {t('params.noteCount', { n: fmt.count(form.sourceNote.trim().length), max: fmt.count(NOTE_MAX) })}
            </p>
            {errors.sourceNote && <p id={`${uid}-sourceNote-err`} className="field-error" role="alert">{t(errors.sourceNote)}</p>}
          </div>
        </fieldset>

        <div className="params-foot">
          <div className="params-foot__status">
            {shownInvalid ? (
              <p className="field-error params-foot__msg" role="alert">{t('params.invalid')}</p>
            ) : dirty ? (
              <p className="params-foot__msg">{t('params.unsaved')}</p>
            ) : null}
            {/* başka yöneticinin kaydı: uyarı sayfanın üstünde kalsa da kayıt düğmesinin yanında da görünür */}
            {sync.conflict && (
              <p className="params-foot__msg params-foot__conflict">
                <Icon name="alert" size={16} />
                <button
                  type="button"
                  className="params-foot__conflict-link"
                  aria-controls={`${uid}-conflict`}
                  onClick={() => { conflictRef.current?.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' }); conflictRef.current?.focus({ preventScroll: true }); }}
                >
                  {t('params.conflictShort')}
                </button>
              </p>
            )}
          </div>
          <div className="params-foot__actions">
            {dirty && !isDraft && (
              <button type="button" className="button button--ghost" onClick={() => { setSync((s) => ({ ...s, form: s.base, conflict: false })); setTried(false); setFresh([]); }}>{t('params.reset')}</button>
            )}
            <button type="submit" className="button button--primary" disabled={!dirty}>{t('params.save')}</button>
          </div>
        </div>
      </form>

      <Dialog
        open={confirm !== null}
        onClose={() => { if (!busy) setConfirm(null); }}
        size="sm"
        title={t('params.confirmTitle', { year })}
        actions={(
          <>
            <button type="button" className="button button--ghost" onClick={() => setConfirm(null)} disabled={busy}>{t('action.cancel')}</button>
            <button type="button" className="button button--primary" onClick={() => { void save(); }} disabled={busy}>
              {busy ? t('params.saving') : t('params.confirmSave')}
            </button>
          </>
        )}
      >
        <div className="confirm-body">
          <p>{t('params.confirmBody')}</p>
          <p>{t(confirm?.verified ? 'params.confirmVerified' : 'params.confirmUnverified')}</p>
          {saveErr && <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{saveErr}</p></div>}
        </div>
      </Dialog>

      <Dialog
        open={leave !== null}
        onClose={() => setLeave(null)}
        size="sm"
        title={t('params.discardTitle')}
        actions={(
          <>
            <button type="button" className="button button--ghost" onClick={() => setLeave(null)}>{t('action.cancel')}</button>
            <button
              type="button"
              className="button button--secondary"
              onClick={() => {
                const l = leave!;
                setLeave(null);
                if ('go' in l) {
                  // korumayı kaldırmak için önce formu kaydedilmiş hâline döndür, sonra git
                  setSync((s) => ({ ...s, form: s.base, conflict: false }));
                  setLeaving(true);
                  setTimeout(l.go, 0);
                } else onSelectYear(l.year);
              }}
            >
              {t('params.discardConfirm')}
            </button>
          </>
        )}
      >
        <p>{t(leave && 'go' in leave ? 'params.discardBodyLeave' : 'params.discardBody', { year })}</p>
      </Dialog>
    </>
  );
}

export function ParamField({ id, label, unit, hint, error, value, onChange, extra }: {
  id: string; label: string; unit: 'pct' | 'try' | null; hint?: string; error?: string; value: string;
  onChange: (v: string) => void; extra?: ReactNode;
}) {
  const describedBy = [hint && `${id}-hint`, error && `${id}-err`].filter(Boolean).join(' ') || undefined;
  return (
    <div className="field">
      <label htmlFor={id} className="field__label">{label}</label>
      <span className={unit ? `unit-input unit-input--${unit}` : 'unit-input'}>
        <input
          id={id}
          className="input num"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.value)}
        />
        {unit && <span className="unit-input__unit" aria-hidden="true">{t(unit === 'pct' ? 'params.unit.pct' : 'params.unit.try')}</span>}
      </span>
      {hint && <p id={`${id}-hint`} className="field-hint">{hint}</p>}
      {extra}
      {error && <p id={`${id}-err`} className="field-error" role="alert">{error}</p>}
    </div>
  );
}

/** Dilim tablosu: alt sınır bir önceki satırın üst sınırından türetilir; son satır sınırsız ve silinmez. */
function BracketEditor({ uid, rows, errors, onChange, onAdd, onRemove, onLeaveRow }: {
  uid: string; rows: readonly BracketRow[]; errors: FormErrors['brackets']; onChange: (b: BracketRow[]) => void;
  onAdd: () => void; onRemove: (i: number) => void; onLeaveRow: (i: number) => void;
}) {
  const last = rows.length - 1;
  const lower = (i: number): string => {
    if (i === 0) return fmt.money(0);
    const v = parseMoneyTR(rows[i - 1]!.upTo);
    return v !== null && v > 0 ? fmt.money(v) : t('fmt.empty');
  };
  const setRow = (i: number, patch: Partial<BracketRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="bracket-editor">
      <TableWrap label={t('params.tableLabel')}>
        <table className="table bracket-table" aria-label={t('params.tableLabel')}>
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">{t('params.bracketsLabel')}</span></th>
              <th scope="col" className="num bracket-table__from">{t('params.bracket.from')}</th>
              <th scope="col" className="num">{t('params.bracket.upTo')}</th>
              <th scope="col" className="num">{t('params.bracket.rate')}</th>
              <th scope="col"><span className="sr-only">{t('users.col.actions')}</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const e = errors?.[i];
              const n = i + 1;
              return (
                <tr key={i} onBlur={(ev) => { if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) onLeaveRow(i); }}>
                  <th scope="row">{t('params.bracket.n', { n })}</th>
                  <td className="num bracket-table__from">{lower(i)}</td>
                  <td>
                    {i === last ? (
                      <span className="bracket-table__unbounded">{t('params.bracket.unbounded')}</span>
                    ) : (
                      <div className="field">
                        <span className="unit-input unit-input--try">
                          <input
                            id={`${uid}-b${i}-upTo`}
                            className="input num"
                            inputMode="decimal"
                            autoComplete="off"
                            aria-label={`${t('params.bracket.n', { n })} · ${t('params.bracket.upTo')}`}
                            value={r.upTo}
                            aria-invalid={e?.upTo ? true : undefined}
                            aria-describedby={e?.upTo ? `${uid}-b${i}-upTo-err` : undefined}
                            onChange={(ev) => setRow(i, { upTo: ev.target.value })}
                          />
                          <span className="unit-input__unit" aria-hidden="true">{t('params.unit.try')}</span>
                        </span>
                        {e?.upTo && <p id={`${uid}-b${i}-upTo-err`} className="field-error" role="alert">{t(e.upTo)}</p>}
                      </div>
                    )}
                  </td>
                  <td>
                    <div className="field">
                      <span className="unit-input unit-input--pct unit-input--short">
                        <input
                          id={`${uid}-b${i}-rate`}
                          className="input num"
                          inputMode="decimal"
                          autoComplete="off"
                          aria-label={`${t('params.bracket.n', { n })} · ${t('params.bracket.rate')}`}
                          value={r.rate}
                          aria-invalid={e?.rate ? true : undefined}
                          aria-describedby={e?.rate ? `${uid}-b${i}-rate-err` : undefined}
                          onChange={(ev) => setRow(i, { rate: ev.target.value })}
                        />
                        <span className="unit-input__unit" aria-hidden="true">{t('params.unit.pct')}</span>
                      </span>
                      {e?.rate && <p id={`${uid}-b${i}-rate-err`} className="field-error" role="alert">{t(e.rate)}</p>}
                    </div>
                  </td>
                  <td className="bracket-table__actions">
                    {i !== last && (
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={t('params.bracket.remove', { n })}
                        title={t('params.bracket.remove', { n })}
                        onClick={() => onRemove(i)}
                      >
                        <Icon name="trash" size={18} />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableWrap>
      <button type="button" className="button button--secondary button--sm" onClick={onAdd}>
        <Icon name="plus" size={16} />{t('params.bracket.add')}
      </button>
    </div>
  );
}

// --- Kullanıcı: salt okunur görünüm ---

function ParamsView({ year, rows, usedYear, params: p, onSelectYear }: {
  year: number; rows: readonly ParamsRow[]; usedYear: number | null; params: PayrollParams; onSelectYear: (y: number) => void;
}) {
  const pct = (r: number) => `${t('params.unit.pct')}${formatRatePctTR(r)}`;
  const item = (label: TrKey, value: string, hint?: string) => (
    <div className="params-dl__item">
      <dt>{t(label)}</dt>
      <dd className="num">{value}{hint && <span className="params-dl__hint">{hint}</span>}</dd>
    </div>
  );
  const last = p.incomeTaxBrackets.length - 1;
  return (
    <>
      <YearBar year={year} rows={rows} draftYear={null} usedYear={usedYear} verified={p.verified} onSelectYear={onSelectYear} />
      <div className="notice notice--neutral params-note" role="note"><Icon name="info" className="notice__icon" /><p>{t('params.readOnly')}</p></div>
      <div className="params-form params-form--view">
        <section className="params-section" aria-label={t('params.section.wage')}>
          <h2 className="params-section__title">{t('params.section.wage')}</h2>
          <dl className="params-dl">
            {item('params.minWageGross', fmt.money(p.minWageGross))}
            {item('params.multiplier', formatDecimalTR(p.sgkCeilingMultiplier), t('params.ceiling', { value: fmt.money(Math.round(p.minWageGross * p.sgkCeilingMultiplier)) }))}
          </dl>
        </section>
        <section className="params-section" aria-label={t('params.section.employee')}>
          <h2 className="params-section__title">{t('params.section.employee')}</h2>
          <dl className="params-dl">
            {item('params.employeeSgk', pct(p.employee.sgk))}
            {item('params.employeeUnemployment', pct(p.employee.unemployment))}
          </dl>
        </section>
        <section className="params-section" aria-label={t('params.section.employer')}>
          <h2 className="params-section__title">{t('params.section.employer')}</h2>
          <dl className="params-dl">
            {item('params.employerSgk', pct(p.employer.sgk))}
            {item('params.incentivePoints', pct(p.employer.incentivePoints))}
            {item('params.employerUnemployment', pct(p.employer.unemployment))}
          </dl>
        </section>
        <section className="params-section" aria-label={t('params.section.sgdp')}>
          <h2 className="params-section__title">{t('params.section.sgdp')}</h2>
          <dl className="params-dl">
            {item('params.sgdpEmployee', pct(p.sgdp.employee))}
            {item('params.sgdpEmployer', pct(p.sgdp.employer))}
          </dl>
        </section>
        <section className="params-section" aria-label={t('params.section.stamp')}>
          <h2 className="params-section__title">{t('params.section.stamp')}</h2>
          <dl className="params-dl">
            {item('params.stampTaxRate', pct(p.stampTaxRate))}
            {item('params.minWageExemption', t(p.minWageExemption ? 'params.yes' : 'params.no'))}
          </dl>
        </section>
        <section className="params-section params-section--wide" aria-label={t('params.section.tax')}>
          <h2 className="params-section__title">{t('params.section.tax')}</h2>
          <p className="field-hint params-section__hint">{t('params.bracket.hint')}</p>
          <TableWrap label={t('params.tableLabel')}>
            <table className="table bracket-table bracket-table--view" aria-label={t('params.tableLabel')}>
              <thead>
                <tr>
                  <th scope="col"><span className="sr-only">{t('params.bracketsLabel')}</span></th>
                  <th scope="col" className="num bracket-table__from">{t('params.bracket.from')}</th>
                  <th scope="col" className="num">{t('params.bracket.upTo')}</th>
                  <th scope="col" className="num bracket-table__rate">{t('params.bracket.rate')}</th>
                </tr>
              </thead>
              <tbody>
                {p.incomeTaxBrackets.map((b, i) => (
                  <tr key={i}>
                    <th scope="row">{t('params.bracket.n', { n: i + 1 })}</th>
                    <td className="num bracket-table__from">{fmt.money(i === 0 ? 0 : p.incomeTaxBrackets[i - 1]!.upTo ?? 0)}</td>
                    <td className="num">{i === last || b.upTo === null ? t('params.bracket.unbounded') : fmt.money(b.upTo)}</td>
                    <td className="num bracket-table__rate">{pct(b.rate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </section>
        <section className="params-section params-section--wide" aria-label={t('params.section.source')}>
          <h2 className="params-section__title">{t('params.section.source')}</h2>
          <p>{t(p.verified ? 'params.verifiedOn' : 'params.verifiedOff')}</p>
          <h3 className="field__label params-note-title">{t('params.sourceNote')}</h3>
          {p.sourceNote ? (
            <p className="params-note-text">
              {noteSegments(p.sourceNote).map((seg, i) => ('href' in seg ? (
                <a key={i} href={seg.href} target="_blank" rel="noopener noreferrer" className="params-note-link" title={seg.href}>
                  {seg.label}<Icon name="external" size={12} /><span className="sr-only">{t('params.opensNewTab')}</span>
                </a>
              ) : <Fragment key={i}>{seg.text}</Fragment>))}
            </p>
          ) : <p className="muted">{t('params.noNote')}</p>}
        </section>
      </div>
    </>
  );
}

export function NewYearDialog({ open, from, taken, onClose, onCreate }: {
  open: boolean; from: number | null; taken: readonly number[]; onClose: () => void; onCreate: (y: number) => void;
}) {
  const id = useId();
  const suggested = (taken.length ? Math.max(...taken) : new Date().getFullYear() - 1) + 1;
  const [value, setValue] = useState(String(suggested));
  const [tried, setTried] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) { setValue(String(suggested)); setTried(false); }
  }
  const y = /^\d{4}$/.test(value.trim()) ? Number(value.trim()) : NaN;
  const err: TrKey | null = !(y >= 2000 && y <= 2200) ? 'params.newYearInvalid' : taken.includes(y) ? 'params.newYearExists' : null;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title={t('params.newYearTitle')}
      actions={(
        <>
          <button type="button" className="button button--ghost" onClick={onClose}>{t('action.cancel')}</button>
          <button type="submit" form={`${id}-form`} className="button button--primary">{t('params.newYearSubmit')}</button>
        </>
      )}
    >
      <form id={`${id}-form`} className="form" noValidate onSubmit={(e) => { e.preventDefault(); setTried(true); if (!err) onCreate(y); }}>
        {from !== null && <p>{t('params.newYearBody', { from })}</p>}
        <div className="field">
          <label htmlFor={id} className="field__label">{t('params.newYearField')}</label>
          <input
            id={id}
            className="input num params-year-input"
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            value={value}
            aria-invalid={tried && err ? true : undefined}
            aria-describedby={tried && err ? `${id}-err` : undefined}
            onChange={(e) => setValue(e.target.value)}
          />
          {tried && err && <p id={`${id}-err`} className="field-error" role="alert">{t(err)}</p>}
        </div>
      </form>
    </Dialog>
  );
}
