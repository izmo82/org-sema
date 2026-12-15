// /yonetim/cikis-haklari: çıkış hakları parametreleri (yıl başına; 2026-12-15). Her iki rol açar (GET kullanıcıya
// açık); kullanıcı salt okunur görür, yönetici düzenler. Kurallar ve dönüşüm admin/exitParamsForm.ts'te (testli).
// Kayıt PUT /api/exit-params/:yıl, görülen sürümle (başka yönetici arada kaydettiyse 409). URL yalnız yılı taşır.
import type { ExitParams } from '@os/cost';
import { useQueryClient } from '@tanstack/react-query';
import { Fragment, useId, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import {
  copyExitFormForYear, emptyExitForm, EXIT_FIELD_ORDER, fromExitForm, toExitForm, type ExitFormErrors, type ExitParamsForm,
} from '../../admin/exitParamsForm.ts';
import { formatDecimalTR, NOTE_MAX, noteSegments } from '../../admin/paramsForm.ts';
import { api, ApiError, describeError } from '../../api.ts';
import { istanbulYear } from '../../chart/payrollYear.ts';
import { DayInput, Empty, Skeleton, Switch, TableWrap } from '../../components/Data.tsx';
import { Dialog } from '../../components/Dialog.tsx';
import { Icon } from '../../components/Icon.tsx';
import { BarActions, BarScope, useLeaveGuard } from '../../components/Shell.tsx';
import { useToast } from '../../components/Toast.tsx';
import { fmt } from '../../format.ts';
import { t, type TrKey } from '../../i18n/tr.ts';
import { keys, useExitParams, type ExitParamsRow } from '../../scenario/data.ts';
import { useSession } from '../../session.tsx';
import { NewYearDialog, ParamField, YearBar } from './ParamsPage.tsx';

const YEAR_PARAM = 'yil';

export function ExitParamsPage() {
  const { isAdmin } = useSession();
  const q = useExitParams({ refetchOnFocus: true });
  const [search, setSearch] = useSearchParams();
  const rows = useMemo(() => [...(q.data ?? [])].sort((a, b) => b.year - a.year), [q.data]);
  const nowYear = istanbulYear();
  const usedYear = rows.some((r) => r.year === nowYear) ? nowYear : null;
  const [draft, setDraft] = useState<{ year: number; form: ExitParamsForm } | null>(null);
  const [newYearOpen, setNewYearOpen] = useState(false);

  const asked = Number(search.get(YEAR_PARAM));
  const year = draft && asked === draft.year ? draft.year
    : rows.some((r) => r.year === asked) ? asked
    : usedYear ?? rows[0]?.year ?? null;
  const row = rows.find((r) => r.year === year) ?? null;
  const isDraft = draft !== null && year === draft.year && !row;
  const selectYear = (y: number) => setSearch((s) => { const n = new URLSearchParams(s); n.set(YEAR_PARAM, String(y)); return n; }, { replace: true });

  return (
    <div className="page page--admin page--params">
      <header className="page-head admin-head">
        <h1 className="page-title">{t('page.cikisHaklari')}</h1>
      </header>
      <p className="page-lead admin-lead">{t('exitParams.lead')}</p>
      {q.data && <BarScope>{t('exitParams.scope', { n: rows.length })}</BarScope>}
      {isAdmin && rows.length > 0 && (
        <BarActions>
          <button type="button" className="button button--secondary button--sm" onClick={() => setNewYearOpen(true)}>
            <Icon name="plus" size={16} />{t('params.newYear')}
          </button>
        </BarActions>
      )}

      {q.error ? (
        <div className="admin-state">
          <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{describeError(q.error)}</p></div>
          <button type="button" className="button button--secondary" onClick={() => { void q.refetch(); }}>{t('action.retry')}</button>
        </div>
      ) : q.isPending ? (
        <Skeleton rows={6} />
      ) : rows.length === 0 && !isDraft ? (
        <Empty
          title={t('exitParams.emptyTitle')}
          action={isAdmin ? (
            <button type="button" className="button button--primary" onClick={() => setNewYearOpen(true)}>
              <Icon name="plus" size={16} />{t('params.firstYear')}
            </button>
          ) : undefined}
        >
          <p>{isAdmin ? t('exitParams.emptyBodyAdmin') : t('exitParams.emptyBodyUser')}</p>
        </Empty>
      ) : year !== null && (
        isAdmin ? (
          <ExitParamsEditor
            key={`${year}:${isDraft ? 'draft' : 'saved'}`}
            year={year}
            rows={rows}
            draftYear={draft?.year ?? null}
            usedYear={usedYear}
            initial={isDraft ? draft!.form : toExitForm(row!.params)}
            revision={isDraft ? null : row!.revision}
            isDraft={isDraft}
            onSelectYear={(y) => { if (draft && y !== draft.year) setDraft(null); selectYear(y); }}
            onSaved={(y) => { if (draft?.year === y) setDraft(null); selectYear(y); }}
          />
        ) : (
          <ExitParamsView year={year} rows={rows} usedYear={usedYear} params={row!.params} onSelectYear={selectYear} />
        )
      )}

      {isAdmin && (
        <NewYearDialog
          open={newYearOpen}
          from={row && !isDraft ? row.year : null}
          taken={rows.map((r) => r.year)}
          onClose={() => setNewYearOpen(false)}
          onCreate={(y) => {
            const form = row && !isDraft ? copyExitFormForYear(toExitForm(row.params), y) : emptyExitForm(y);
            setDraft({ year: y, form });
            setNewYearOpen(false);
            selectYear(y);
          }}
        />
      )}
    </div>
  );
}

// --- Satır tablosu (tavan dönemleri, ihbar ve izin basamakları) ---

type Kind = 'day' | 'money' | 'int';
interface Col<R> { key: keyof R & string; label: TrKey; kind: Kind }

function RowsTable<R extends Record<string, string>>({ uid, name, label, rowLabel, rows, cols, errors, tableError, onChange, blank, addLabel, removeLabel }: {
  uid: string; name: string; label: TrKey; rowLabel: TrKey; rows: readonly R[]; cols: readonly Col<R>[];
  errors: (Partial<Record<keyof R, TrKey>> | undefined)[]; tableError?: TrKey; onChange: (rows: R[]) => void; blank: R;
  addLabel: TrKey; removeLabel: TrKey;
}) {
  const setCell = (i: number, k: keyof R, v: string) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <div className="bracket-editor">
      <TableWrap label={t(label)}>
        <table className="table bracket-table" aria-label={t(label)}>
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">{t(label)}</span></th>
              {cols.map((c) => <th key={c.key} scope="col" className={c.kind === 'day' ? undefined : 'num'}>{t(c.label)}</th>)}
              <th scope="col"><span className="sr-only">{t('users.col.actions')}</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const rl = t(rowLabel, { n: i + 1 });
              return (
                <tr key={i}>
                  <th scope="row">{rl}</th>
                  {cols.map((c) => {
                    const id = `${uid}-${name}${i}-${c.key}`;
                    const err = errors[i]?.[c.key];
                    const common = {
                      id,
                      'aria-label': `${rl} · ${t(c.label)}`,
                      'aria-invalid': err ? true : undefined,
                      'aria-describedby': err ? `${id}-err` : undefined,
                    } as const;
                    return (
                      <td key={c.key}>
                        <div className="field">
                          {c.kind === 'day' ? (
                            <DayInput {...common} className="input num" value={r[c.key] ?? ''} onChange={(v) => setCell(i, c.key, v)} />
                          ) : c.kind === 'money' ? (
                            <span className="unit-input unit-input--try">
                              <input {...common} className="input num" inputMode="decimal" autoComplete="off" value={r[c.key] ?? ''} onChange={(e) => setCell(i, c.key, e.target.value)} />
                              <span className="unit-input__unit" aria-hidden="true">{t('params.unit.try')}</span>
                            </span>
                          ) : (
                            <input {...common} className="input num exit-params__int" inputMode="numeric" autoComplete="off" value={r[c.key] ?? ''} onChange={(e) => setCell(i, c.key, e.target.value)} />
                          )}
                          {err && <p id={`${id}-err`} className="field-error" role="alert">{t(err)}</p>}
                        </div>
                      </td>
                    );
                  })}
                  <td className="bracket-table__actions">
                    {rows.length > 1 && (
                      <button type="button" className="icon-button" aria-label={t(removeLabel, { n: i + 1 })} title={t(removeLabel, { n: i + 1 })}
                        onClick={() => onChange(rows.filter((_, j) => j !== i))}>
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
      {tableError && <p className="field-error" role="alert">{t(tableError)}</p>}
      <button type="button" className="button button--secondary button--sm" onClick={() => onChange([...rows, { ...blank }])}>
        <Icon name="plus" size={16} />{t(addLabel)}
      </button>
    </div>
  );
}

// --- Yönetici: düzenleyici ---

const sameForm = (a: ExitParamsForm, b: ExitParamsForm) => JSON.stringify(a) === JSON.stringify(b);

function ExitParamsEditor({ year, rows, draftYear, usedYear, initial, revision, isDraft, onSelectYear, onSaved }: {
  year: number; rows: readonly ExitParamsRow[]; draftYear: number | null; usedYear: number | null; initial: ExitParamsForm;
  revision: number | null; isDraft: boolean; onSelectYear: (y: number) => void; onSaved: (y: number) => void;
}) {
  const uid = useId();
  const qc = useQueryClient();
  const toast = useToast();
  const [base, setBase] = useState(initial);
  const [form, setForm] = useState(initial);
  const [conflict, setConflict] = useState(false);
  const [ownSave, setOwnSave] = useState(false);
  // Sunucu verisi değişti (başka yönetici ya da kendi kaydımız): kaydedilmemiş değişiklik korunur, uyarı açılır.
  if (!sameForm(initial, base)) {
    setBase(initial);
    if (ownSave || sameForm(form, base)) { setForm(initial); setConflict(false); } else setConflict(true);
    setOwnSave(false);
  }
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [leave, setLeave] = useState<{ year: number } | { go: () => void } | null>(null);
  const [leaving, setLeaving] = useState(false);

  const dirty = isDraft || !sameForm(form, base);
  const result = useMemo(() => fromExitForm(form, year), [form, year]);
  const empty: ExitFormErrors = { scalar: {}, ceilings: [], noticeTiers: [], leaveTiers: [], tables: {} };
  const errors = tried && !result.ok ? result.errors : empty;
  const invalid = tried && !result.ok;
  const set = <K extends keyof ExitParamsForm>(k: K, v: ExitParamsForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  useLeaveGuard(dirty && !busy && !leaving, (go) => setLeave({ go }));

  const save = async () => {
    setTried(true);
    setSaveErr(null);
    if (!result.ok) {
      const field = EXIT_FIELD_ORDER.find((k) => result.errors.scalar[k]);
      const firstRow = (['ceilings', 'noticeTiers', 'leaveTiers'] as const)
        .map((n) => ({ n, i: result.errors[n].findIndex(Boolean) })).find((x) => x.i >= 0);
      const target = field && field !== 'sourceNote' ? `${uid}-${field}`
        : firstRow ? `${uid}-${firstRow.n}${firstRow.i}-${Object.keys(result.errors[firstRow.n][firstRow.i]!)[0]}`
        : field ? `${uid}-${field}` : null;
      if (target) document.getElementById(target)?.focus();
      return;
    }
    setBusy(true);
    try {
      await api.send('PUT', `/api/exit-params/${year}`, result.params, revision === null ? undefined : { 'x-params-revision': String(revision) });
      setOwnSave(true);
      await qc.invalidateQueries({ queryKey: keys.exitParams });
      toast.show(t('exitParams.saved', { year }), 'success');
      setTried(false);
      onSaved(year);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.code === 'paramsStale') {
        toast.show(describeError(e), 'error');
        await qc.invalidateQueries({ queryKey: keys.exitParams });
      } else setSaveErr(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const reset = () => { setForm(base); setConflict(false); setTried(false); };
  const scalar = (k: 'severanceDaysPerYear' | 'severanceMinYears' | 'unusedLeaveYears', label: TrKey, hint?: TrKey) => (
    <ParamField id={`${uid}-${k}`} label={t(label)} unit={null} hint={hint ? t(hint) : undefined}
      error={errors.scalar[k] ? t(errors.scalar[k]!) : undefined} value={form[k]} onChange={(v) => set(k, v)} />
  );

  return (
    <>
      <YearBar year={year} rows={rows} draftYear={draftYear} usedYear={usedYear} verified={!isDraft && initial.verified}
        onSelectYear={(y) => { if (y === year) return; if (dirty) setLeave({ year: y }); else onSelectYear(y); }} />
      {conflict && (
        <div className="notice notice--warning params-note" role="alert">
          <Icon name="alert" className="notice__icon" />
          <div>
            <p>{t('exitParams.conflict', { year })}</p>
            <button type="button" className="button button--secondary button--sm params-note__action" onClick={reset}>{t('params.conflictReload')}</button>
          </div>
        </div>
      )}
      {isDraft && (
        <div className="notice notice--warning params-note" role="status"><Icon name="info" className="notice__icon" /><p>{t('params.draftNote', { year })}</p></div>
      )}

      <form className="params-form" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <fieldset className="params-section params-section--wide">
          <legend className="params-section__title">{t('exitParams.section.severance')}</legend>
          <div className="params-grid">
            {scalar('severanceDaysPerYear', 'exitParams.severanceDaysPerYear', 'exitParams.severanceDaysPerYearHint')}
            {scalar('severanceMinYears', 'exitParams.severanceMinYears')}
          </div>
          <h3 className="field__label">{t('exitParams.ceilings')}</h3>
          <p className="field-hint params-section__hint">{t('exitParams.ceilingsHint')}</p>
          <RowsTable uid={uid} name="ceilings" label="exitParams.tableCeilings" rowLabel="exitParams.ceiling.n" rows={form.ceilings}
            cols={[{ key: 'from', label: 'exitParams.ceiling.from', kind: 'day' }, { key: 'amount', label: 'exitParams.ceiling.amount', kind: 'money' }]}
            errors={errors.ceilings} tableError={errors.tables.ceilings} onChange={(r) => set('ceilings', r)} blank={{ from: '', amount: '' }}
            addLabel="exitParams.ceiling.add" removeLabel="exitParams.ceiling.remove" />
        </fieldset>

        <fieldset className="params-section params-section--wide">
          <legend className="params-section__title">{t('exitParams.section.notice')}</legend>
          <p className="field-hint params-section__hint">{t('exitParams.noticeHint')}</p>
          <RowsTable uid={uid} name="noticeTiers" label="exitParams.tableNotice" rowLabel="exitParams.notice.n" rows={form.noticeTiers}
            cols={[{ key: 'minMonths', label: 'exitParams.notice.minMonths', kind: 'int' }, { key: 'weeks', label: 'exitParams.notice.weeks', kind: 'int' }]}
            errors={errors.noticeTiers} tableError={errors.tables.noticeTiers} onChange={(r) => set('noticeTiers', r)} blank={{ minMonths: '', weeks: '' }}
            addLabel="exitParams.notice.add" removeLabel="exitParams.notice.remove" />
        </fieldset>

        <fieldset className="params-section params-section--wide">
          <legend className="params-section__title">{t('exitParams.section.leave')}</legend>
          <p className="field-hint params-section__hint">{t('exitParams.leaveHint')}</p>
          <RowsTable uid={uid} name="leaveTiers" label="exitParams.tableLeave" rowLabel="exitParams.leave.n" rows={form.leaveTiers}
            cols={[{ key: 'minYears', label: 'exitParams.leave.minYears', kind: 'int' }, { key: 'days', label: 'exitParams.leave.days', kind: 'int' }]}
            errors={errors.leaveTiers} tableError={errors.tables.leaveTiers} onChange={(r) => set('leaveTiers', r)} blank={{ minYears: '', days: '' }}
            addLabel="exitParams.leave.add" removeLabel="exitParams.leave.remove" />
          <div className="params-grid">
            {scalar('unusedLeaveYears', 'exitParams.unusedLeaveYears', 'exitParams.unusedLeaveYearsHint')}
          </div>
        </fieldset>

        <fieldset className="params-section params-section--wide">
          <legend className="params-section__title">{t('params.section.source')}</legend>
          <div className="field">
            <Switch label={t('params.verified')} checked={form.verified} aria-describedby={`${uid}-verified-hint`} onChange={(e) => set('verified', e.target.checked)} />
            <p id={`${uid}-verified-hint`} className="field-hint">{t('exitParams.verifiedHint')}</p>
          </div>
          <div className="field">
            <label htmlFor={`${uid}-sourceNote`} className="field__label">{t('params.sourceNote')}</label>
            <textarea id={`${uid}-sourceNote`} className="input params-note-input" rows={8} value={form.sourceNote}
              aria-invalid={errors.scalar.sourceNote ? true : undefined}
              aria-describedby={`${uid}-sourceNote-hint${errors.scalar.sourceNote ? ` ${uid}-sourceNote-err` : ''}`}
              onChange={(e) => set('sourceNote', e.target.value)} />
            <p id={`${uid}-sourceNote-hint`} className="field-hint">
              {t('params.sourceNoteHint')} {t('params.noteCount', { n: fmt.count(form.sourceNote.trim().length), max: fmt.count(NOTE_MAX) })}
            </p>
            {errors.scalar.sourceNote && <p id={`${uid}-sourceNote-err`} className="field-error" role="alert">{t(errors.scalar.sourceNote)}</p>}
          </div>
        </fieldset>

        {saveErr && <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{saveErr}</p></div>}
        <div className="params-foot">
          <div className="params-foot__status">
            {invalid ? <p className="field-error params-foot__msg" role="alert">{t('params.invalid')}</p>
              : dirty ? <p className="params-foot__msg">{t('params.unsaved')}</p> : null}
          </div>
          <div className="params-foot__actions">
            {dirty && !isDraft && <button type="button" className="button button--ghost" onClick={reset}>{t('params.reset')}</button>}
            <button type="submit" className="button button--primary" disabled={!dirty || busy}>{busy ? t('params.saving') : t('params.save')}</button>
          </div>
        </div>
      </form>

      <Dialog
        open={leave !== null}
        onClose={() => setLeave(null)}
        size="sm"
        title={t('params.discardTitle')}
        actions={(
          <>
            <button type="button" className="button button--ghost" onClick={() => setLeave(null)}>{t('action.cancel')}</button>
            <button type="button" className="button button--secondary" onClick={() => {
              const l = leave!;
              setLeave(null);
              if ('go' in l) { setForm(base); setLeaving(true); setTimeout(l.go, 0); } else onSelectYear(l.year);
            }}>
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

// --- Kullanıcı: salt okunur görünüm ---

function ViewTable({ label, head, body }: { label: TrKey; head: TrKey[]; body: ReactNode[][] }) {
  return (
    <TableWrap label={t(label)}>
      <table className="table bracket-table bracket-table--view" aria-label={t(label)}>
        <thead><tr>{head.map((h, i) => <th key={h} scope="col" className={i === 0 ? undefined : 'num'}>{t(h)}</th>)}</tr></thead>
        <tbody>{body.map((cells, i) => <tr key={i}>{cells.map((c, j) => (j === 0 ? <th key={j} scope="row">{c}</th> : <td key={j} className="num">{c}</td>))}</tr>)}</tbody>
      </table>
    </TableWrap>
  );
}

function ExitParamsView({ year, rows, usedYear, params: p, onSelectYear }: {
  year: number; rows: readonly ExitParamsRow[]; usedYear: number | null; params: ExitParams; onSelectYear: (y: number) => void;
}) {
  const item = (label: TrKey, value: string) => (
    <div className="params-dl__item"><dt>{t(label)}</dt><dd className="num">{value}</dd></div>
  );
  return (
    <>
      <YearBar year={year} rows={rows} draftYear={null} usedYear={usedYear} verified={p.verified} onSelectYear={onSelectYear} />
      <div className="notice notice--neutral params-note" role="note"><Icon name="info" className="notice__icon" /><p>{t('exitParams.readOnly')}</p></div>
      <div className="params-form params-form--view">
        <section className="params-section params-section--wide" aria-label={t('exitParams.section.severance')}>
          <h2 className="params-section__title">{t('exitParams.section.severance')}</h2>
          <dl className="params-dl">
            {item('exitParams.severanceDaysPerYear', `${p.severanceDaysPerYear} ${t('exitParams.unit.day')}`)}
            {item('exitParams.severanceMinYears', `${p.severanceMinYears} ${t('exitParams.unit.year')}`)}
          </dl>
          <ViewTable label="exitParams.tableCeilings" head={['exitParams.ceiling.from', 'exitParams.ceiling.amount']}
            body={p.severanceCeilings.map((c) => [t('exitParams.fromValue', { date: fmt.date(c.from) }), fmt.money(c.amount)])} />
        </section>
        <section className="params-section params-section--wide" aria-label={t('exitParams.section.notice')}>
          <h2 className="params-section__title">{t('exitParams.section.notice')}</h2>
          <ViewTable label="exitParams.tableNotice" head={['exitParams.notice.minMonths', 'exitParams.notice.weeks']}
            body={p.noticeTiers.map((x) => [`${x.minMonths} ${t('exitParams.unit.month')}`, `${x.weeks} ${t('exitParams.unit.week')}`])} />
        </section>
        <section className="params-section params-section--wide" aria-label={t('exitParams.section.leave')}>
          <h2 className="params-section__title">{t('exitParams.section.leave')}</h2>
          <ViewTable label="exitParams.tableLeave" head={['exitParams.leave.minYears', 'exitParams.leave.days']}
            body={p.leaveTiers.map((x) => [`${x.minYears} ${t('exitParams.unit.year')}`, `${x.days} ${t('exitParams.unit.day')}`])} />
          <dl className="params-dl">{item('exitParams.unusedLeaveYears', formatDecimalTR(p.unusedLeaveYears))}</dl>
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
