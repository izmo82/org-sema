// /yonetim/izinler: işe giriş tarihi ve kalan izin günü girişi (2026-12-15; docs/superpowers/specs/2026-12-15-izin-girisi-design.md).
// İki rol açar; kullanıcı salt okunur görür. Yönetici satırları seçip toplu değer verir ya da hücreye yazar; tek "Kaydet"
// yalnız değişen hücreleri PUT /api/people-leave ile gönderir. Başka yönetici araya girdiyse 409: taslak kalır, uyarı.
// Mantık admin/leaveForm.ts'te (testli). URL'ye ve tarayıcı deposuna değer yazılmaz.
import type { Id, OrgState } from '@os/domain';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useMemo, useState } from 'react';
import {
  applyBulk, buildRows, cellText, counts, daysText, dirtyCount, filterRows, toRequest, validate,
  type Draft, type DraftCell, type LeaveBalance, type LeaveFilter, type LeaveRowView,
} from '../../admin/leaveForm.ts';
import { istanbulDay } from '../../admin/personForm.ts';
import { api, ApiError, describeError } from '../../api.ts';
import { Checkbox, Empty, Select, Skeleton, TableWrap } from '../../components/Data.tsx';
import { Dialog } from '../../components/Dialog.tsx';
import { Icon } from '../../components/Icon.tsx';
import { BarScope, useLeaveGuard } from '../../components/Shell.tsx';
import { useToast } from '../../components/Toast.tsx';
import { dayInputTR, fmt } from '../../format.ts';
import { t } from '../../i18n/tr.ts';
import { keys, useLeaveBalances, useLiveOrg } from '../../scenario/data.ts';
import { useSession } from '../../session.tsx';

const EMPTY_FILTER: LeaveFilter = { q: '', departmentId: null, onlyMissing: false };
const fullName = (r: LeaveRowView) => `${r.person.firstName} ${r.person.lastName}`;

export function LeavePage() {
  const { isAdmin } = useSession();
  const org = useLiveOrg();
  const bal = useLeaveBalances();
  const error = org.error ?? bal.error;

  return (
    <div className="page page--admin page--leave">
      <header className="page-head admin-head">
        <h1 className="page-title">{t('page.izinler')}</h1>
      </header>
      <p className="page-lead admin-lead">{t('izin.lead')}</p>
      {!isAdmin && <div className="notice notice--neutral params-note" role="note"><Icon name="info" className="notice__icon" /><p>{t('izin.readOnly')}</p></div>}
      {error && !(org.data && bal.data) ? (
        <div className="admin-state">
          <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{describeError(error)}</p></div>
          <button type="button" className="button button--secondary" onClick={() => { void org.refetch(); void bal.refetch(); }}>{t('action.retry')}</button>
        </div>
      ) : !org.data || !bal.data ? (
        <Skeleton rows={8} />
      ) : (
        <>
          {/* Yeniden okuma hata verirse düzenleyici ve taslak yerinde kalır (inceleme düzeltmesi 2026-12-15). */}
          {error && (
            <div className="notice notice--warning params-note" role="alert">
              <Icon name="alert" className="notice__icon" />
              <div>
                <p>{t('izin.refetchError')}</p>
                <button type="button" className="button button--secondary button--sm params-note__action" onClick={() => { void org.refetch(); void bal.refetch(); }}>{t('action.retry')}</button>
              </div>
            </div>
          )}
          <LeaveEditor org={org.data} balances={bal.data} editable={isAdmin} />
        </>
      )}
    </div>
  );
}

function LeaveEditor({ org, balances, editable }: { org: OrgState; balances: readonly LeaveBalance[]; editable: boolean }) {
  const uid = useId();
  const qc = useQueryClient();
  const toast = useToast();
  const live = useMemo(() => buildRows(org, balances), [org, balances]);
  // Düzenleme sürerken tablo, düzenlemeye başlanan andaki okunan hâlle sabit kalır: arka planda yeniden okuma (bağlantı
  // geri gelince) araya giren yöneticinin değişikliğini "beklenen" değer yapıp sessizce ezdirmesin; kayıt 409 alır.
  const [frozen, setFrozen] = useState<readonly LeaveRowView[] | null>(null);
  const rows = frozen ?? live;
  const [filter, setFilter] = useState<LeaveFilter>(EMPTY_FILTER);
  const shown = useMemo(() => filterRows(rows, filter), [rows, filter]);
  const c = useMemo(() => counts(rows), [rows]);
  const [draft, setDraft] = useState<Draft>(new Map());
  const [selected, setSelected] = useState<ReadonlySet<Id>>(new Set());
  const [bulk, setBulk] = useState<Required<DraftCell>>({ startText: '', daysText: '', asOfText: '' });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [leave, setLeave] = useState<{ go: () => void } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  useEffect(() => {
    if (!focusId) return;
    document.getElementById(focusId)?.focus();
    setFocusId(null);
  }, [focusId, shown]);

  const dirty = dirtyCount(rows, draft);
  const errors = useMemo(() => (tried ? validate(rows, draft) : new Map()), [tried, rows, draft]);
  useLeaveGuard(dirty > 0 && !busy && !leaving, (go) => setLeave({ go }));

  const deps = org.departments;
  const unitName = new Map(org.units.map((u) => [u.id, u.name]));
  const depName = new Map(deps.map((d) => [d.id, d.name]));
  const hospName = new Map(org.hospitals.map((h) => [h.id, h.name]));

  const edit = (fn: (d: Draft) => Draft) => {
    if (!frozen) setFrozen(live);
    setDraft(fn);
  };
  const clearDraft = () => { setDraft(new Map()); setFrozen(null); };
  const setCell = (id: Id, k: keyof DraftCell, v: string) => edit((d) => applyBulk(d, [id], { [k]: v }));
  const shownIds = new Set(shown.map((r) => r.person.id));
  const hiddenSelected = [...selected].filter((id) => !shownIds.has(id)).length;
  const toggle = (id: Id, on: boolean) => setSelected((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
  const allShown = shown.length > 0 && shown.every((r) => selected.has(r.person.id));
  const toggleAll = (on: boolean) => setSelected((s) => {
    const n = new Set(s);
    for (const r of shown) if (on) n.add(r.person.id); else n.delete(r.person.id);
    return n;
  });

  const reload = async () => {
    clearDraft();
    setConflict(false);
    setTried(false);
    setSaveErr(null);
    await Promise.all([qc.invalidateQueries({ queryKey: keys.org }), qc.invalidateQueries({ queryKey: keys.leaveBalances })]);
  };

  const save = async () => {
    setTried(true);
    setSaveErr(null);
    const errs = validate(rows, draft);
    if (errs.size) {
      const [id, e] = [...errs][0]!;
      // Hatalı satır süzgeçte gizliyse süzgeç açılır; odak çizimden sonra alana gider.
      if (!shownIds.has(id)) setFilter(EMPTY_FILTER);
      setFocusId(`${uid}-${id}-${Object.keys(e)[0]}`);
      return;
    }
    const req = toRequest(rows, draft, istanbulDay());
    if (req.length === 0) { clearDraft(); setTried(false); return; }
    setBusy(true);
    try {
      await api.send('PUT', '/api/people-leave', { rows: req });
      setSelected(new Set());
      await reload();
      toast.show(t('izin.saved'), 'success');
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.code === 'stale') setConflict(true);
      else setSaveErr(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const field = (r: LeaveRowView, k: 'start' | 'days' | 'asOf') => {
    const text = cellText(r, draft);
    const key = k === 'start' ? 'startText' : k === 'days' ? 'daysText' : 'asOfText';
    const err = errors.get(r.person.id)?.[k];
    const id = `${uid}-${r.person.id}-${k}`;
    const label = t(k === 'start' ? 'izin.field.start' : k === 'days' ? 'izin.field.days' : 'izin.field.asOf', { name: fullName(r) });
    const changed = draft.get(r.person.id)?.[key] !== undefined;
    return (
      <div className="leave-cell">
        <input id={id} type="text" autoComplete="off" inputMode={k === 'days' ? 'decimal' : 'numeric'}
          className={`input leave-input leave-input--${k}${changed ? ' leave-input--changed' : ''}`}
          placeholder={k === 'days' ? undefined : t('fmt.dayPlaceholder')}
          aria-label={label} aria-invalid={err ? true : undefined} aria-describedby={err ? `${id}-err` : undefined}
          value={text[key]} onChange={(e) => setCell(r.person.id, key, e.target.value)} />
        {err && <p id={`${id}-err`} className="field-error">{t(err)}</p>}
      </div>
    );
  };

  return (
    <>
      <BarScope>{t('izin.scope', { n: fmt.count(c.total) })}</BarScope>
      <div className="leave-filters">
        <div className="field leave-filters__search">
          <label htmlFor={`${uid}-q`} className="field__label">{t('izin.search')}</label>
          <input id={`${uid}-q`} type="search" className="input" autoComplete="off" placeholder={t('izin.searchPlaceholder')}
            value={filter.q} onChange={(e) => setFilter((f) => ({ ...f, q: e.target.value }))} />
        </div>
        <div className="field">
          <label htmlFor={`${uid}-dep`} className="field__label">{t('izin.department')}</label>
          <Select id={`${uid}-dep`} value={filter.departmentId ?? ''} onChange={(e) => setFilter((f) => ({ ...f, departmentId: e.target.value || null }))}>
            <option value="">{t('izin.allDepartments')}</option>
            {deps.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </div>
        <Checkbox label={t('izin.onlyMissing')} checked={filter.onlyMissing} onChange={(e) => setFilter((f) => ({ ...f, onlyMissing: e.target.checked }))} />
        <p className="leave-filters__counts">{t('izin.counts', { n: fmt.count(shown.length), s: fmt.count(c.missingStart), l: fmt.count(c.missingLeave) })}</p>
      </div>

      {editable && selected.size > 0 && (
        <div className="leave-bulk" role="group" aria-label={t('izin.selected', { n: fmt.count(selected.size) })}>
          <p className="leave-bulk__count">
            {t('izin.selected', { n: fmt.count(selected.size) })}
            {hiddenSelected > 0 && <span className="leave-bulk__hidden"> · {t('izin.selectedHidden', { h: fmt.count(hiddenSelected) })}</span>}
          </p>
          <div className="leave-bulk__group">
            <input type="text" className="input leave-input leave-input--start" inputMode="numeric" autoComplete="off" aria-label={t('izin.bulkStart')}
              placeholder={t('fmt.dayPlaceholder')} value={bulk.startText} onChange={(e) => setBulk((b) => ({ ...b, startText: e.target.value }))} />
            <button type="button" className="button button--secondary button--sm"
              onClick={() => edit((d) => applyBulk(d, [...selected], { startText: bulk.startText }))}>{t('izin.applyStart')}</button>
          </div>
          <div className="leave-bulk__group">
            <input type="text" className="input leave-input leave-input--days" inputMode="decimal" autoComplete="off" aria-label={t('izin.bulkDays')}
              value={bulk.daysText} onChange={(e) => setBulk((b) => ({ ...b, daysText: e.target.value }))} />
            <input type="text" className="input leave-input leave-input--asOf" inputMode="numeric" autoComplete="off" aria-label={t('izin.bulkAsOf')}
              placeholder={t('fmt.dayPlaceholder')} value={bulk.asOfText} onChange={(e) => setBulk((b) => ({ ...b, asOfText: e.target.value }))} />
            <button type="button" className="button button--secondary button--sm"
              onClick={() => edit((d) => applyBulk(d, [...selected], { daysText: bulk.daysText, asOfText: bulk.asOfText }))}>{t('izin.applyDays')}</button>
          </div>
          <button type="button" className="button button--ghost button--sm" onClick={() => setSelected(new Set())}>{t('izin.clearSelection')}</button>
        </div>
      )}

      {conflict && (
        <div className="notice notice--warning params-note" role="alert">
          <Icon name="alert" className="notice__icon" />
          <div>
            <p>{t('izin.conflict')}</p>
            <button type="button" className="button button--secondary button--sm params-note__action" onClick={() => { void reload(); }}>{t('params.conflictReload')}</button>
          </div>
        </div>
      )}

      {shown.length === 0 ? (
        <Empty title={t('izin.empty')}><p>{t('izin.emptyBody')}</p></Empty>
      ) : (
        <TableWrap label={t('page.izinler')}>
          <table className="table leave-table" aria-label={t('page.izinler')}>
            <thead>
              <tr>
                {editable && (
                  <th scope="col" className="leave-table__check">
                    <Checkbox label={<span className="sr-only">{t('izin.selectAll')}</span>} checked={allShown} onChange={(e) => toggleAll(e.target.checked)} />
                  </th>
                )}
                <th scope="col">{t('izin.col.name')}</th>
                <th scope="col">{t('izin.col.employeeNo')}</th>
                <th scope="col">{t('izin.col.department')}</th>
                <th scope="col">{t('izin.col.hospital')}</th>
                <th scope="col">{t('izin.col.start')}</th>
                <th scope="col" className="num">{t('izin.col.days')}</th>
                <th scope="col">{t('izin.col.asOf')}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const p = r.person;
                return (
                  <tr key={p.id} aria-selected={editable ? selected.has(p.id) : undefined}>
                    {editable && (
                      <td className="leave-table__check">
                        <Checkbox label={<span className="sr-only">{t('izin.selectRow', { name: fullName(r) })}</span>}
                          checked={selected.has(p.id)} onChange={(e) => toggle(p.id, e.target.checked)} />
                      </td>
                    )}
                    <th scope="row">{fullName(r)}</th>
                    <td>{p.employeeNo}</td>
                    <td>{depName.get(p.departmentId) ?? t('fmt.empty')}{p.unitId && unitName.get(p.unitId) ? <span className="leave-table__unit"><span className="sr-only"> / </span>{unitName.get(p.unitId)}</span> : null}</td>
                    <td>{hospName.get(p.payrollHospitalId) ?? t('fmt.empty')}</td>
                    {editable ? (
                      <>
                        <td>{field(r, 'start')}</td>
                        <td className="num">{field(r, 'days')}</td>
                        <td>{field(r, 'asOf')}</td>
                      </>
                    ) : (
                      <>
                        <td>{r.startDate ? dayInputTR(r.startDate) : t('fmt.empty')}</td>
                        <td className="num">{r.leave ? daysText(r.leave.days) : t('fmt.empty')}</td>
                        <td>{r.leave ? dayInputTR(r.leave.asOf) : t('fmt.empty')}</td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      )}

      {editable && (
        <>
          {saveErr && <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{saveErr}</p></div>}
          <div className="params-foot leave-foot">
            <div className="params-foot__status">
              {tried && errors.size > 0 ? <p className="field-error params-foot__msg" role="alert">{t('params.invalid')}</p>
                : dirty > 0 ? <p className="params-foot__msg">{t('izin.asOfHint')}</p> : null}
            </div>
            <div className="params-foot__actions">
              {dirty > 0 && <button type="button" className="button button--ghost" onClick={() => { clearDraft(); setTried(false); setConflict(false); }}>{t('params.reset')}</button>}
              <button type="button" className="button button--primary" disabled={dirty === 0 || busy} onClick={() => { void save(); }}>
                {busy ? t('params.saving') : dirty > 0 ? t('izin.save', { n: fmt.count(dirty) }) : t('params.save')}
              </button>
            </div>
          </div>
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
                  clearDraft();
                  setLeaving(true);
                  setTimeout(l.go, 0);
                }}>{t('params.discardConfirm')}</button>
              </>
            )}
          >
            <p>{t('izin.discardBody')}</p>
          </Dialog>
        </>
      )}
    </>
  );
}
