// Hastane özeti efor tablosu: kişi başına satır; kadro yeri, her hastane için efor yüzdesi, toplam ve "Yıllık maliyet
// (12 ay)". Süzgeç satırı (ad, birim, kadro yeri, matris seçimi), başlıkta sıralama (ilk yön → ters → varsayılan),
// yapışkan alt satır (hastane başına maliyet payı; senaryoda canlıya göre fark). Kişi sütunu sola yapışır, tablo kabı
// yatay kayar. Tutarlar kuruş tamsayıdan fmt ile; hiçbiri URL'ye ya da depoya yazılmaz.
// Senaryoda (yönetici, editable): kadro yeri seçim kutusu (setPayrollHospital); yüzde hücreleri giriş alanı. Satır taslağı
// istemcide; yalnız odak satırdan çıkınca ya da Enter'da, toplam tam %100 ise setEffort gönderilir. Esc taslağı geri
// alır. Düzenleme sırasında satır sırası sabit (frozenOrder); düzenlenen kişi süzgeçten çıksa da sorgu değişene dek
// görünür kalır. Gönderilmemiş taslakla ekrandan ayrılırken onay sorulur.
// ARGE (2026-12-10): hastane sütunlarından sonra "ARGE" sütunu (kişinin ARGE yüzdesi; 0 ise boş). ARGE hastanesi işaretliyse
// o hastanenin sütununda kişinin ARGE tutarı ("ARGE 400 B ₺", Kural B) da yazılır; alt satır o tutarı içerir. Senaryoda ARGE
// hücresi de giriş alanıdır; satır toplamı hastaneler + ARGE (Kural A) ve kayıt tek setEffort { effort, rdBp? } işlemidir
// (ARGE değişmediyse rdBp gövdeye girmez).
// Maliyeti sıfırla (senaryoda çıkış): bayraklı kişide adın altında "Çıkış (senaryo)" rozeti, maliyet hücresinde 0 ve özgün
// tutar "sıfırlandı" notuyla; yönetici + açık senaryoda (editable) maliyet hücresinde onay kutusu (kişi sütunu genişlemez).
import { activeManualSplit, type CostMap, type EffortShare, type Hospital, type Id, type OrgState, type Person } from '@os/domain';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { Dialog } from '../components/Dialog.tsx';
import { useLeaveGuard } from '../components/Shell.tsx';
import { Avatar } from '../components/Avatar.tsx';
import { Select } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { CostZeroBadge, CostZeroBox, CostZeroWas } from '../scenario/CostZero.tsx';
import { signedCompact } from '../scenario/DiffStrip.tsx';
import {
  changedFields, draftEffort, frozenOrder, gridFooter, gridRows, hasFilter, nextGridSort, sameEffort, DEFAULT_QUERY,
  type GridQuery, type GridSortKey, type RowDraft,
} from './effortGrid.ts';
import { formatEffortInput } from './effortInput.ts';
import { formatRdInput } from '../rdInput.ts';
import type { OverviewPick } from './overview.ts';

type SortKey = Exclude<GridSortKey, 'default'>;

function SortTh({ label, k, q, onQuery, end }: { label: string; k: SortKey; q: GridQuery; onQuery: (q: GridQuery) => void; end?: boolean }) {
  const state = q.sort !== k ? 'none' : q.dir === 'asc' ? 'ascending' : 'descending';
  const icon = state === 'ascending' ? 'sortAsc' : state === 'descending' ? 'sortDesc' : 'sort';
  return (
    <th scope="col" aria-sort={state} className={end ? 'num' : undefined}>
      <button type="button" className="sort-button" onClick={() => onQuery(nextGridSort(q, k))}>
        {label}
        <Icon name={icon} size={16} className="sort-button__icon" />
      </button>
    </th>
  );
}

export function pickLabel(pick: OverviewPick, byId: ReadonlyMap<Id, Hospital>): string {
  if (!pick) return '';
  const name = (id: Id) => byId.get(id)?.code ?? id;
  if (pick.kind === 'row') return t('summary.pickRow', { name: name(pick.payrollId) });
  if (pick.kind === 'col') return t('summary.pickCol', { name: name(pick.servedId) });
  return t('summary.pickChip', { row: name(pick.payrollId), col: name(pick.servedId) });
}

export function EffortGrid({ state, live, costs, liveCosts, zeroed = null, costZeroPending, hospitals, query, onQuery, editable = false, onPayroll, onEffort, onCostZero }: {
  state: OrgState;
  /** Senaryo açıkken canlı yapı (alt satır farkı için); canlıda undefined. */
  live: OrgState | undefined;
  costs: CostMap | null;
  liveCosts: CostMap | null;
  /** Bayraklı kişilerin özgün maliyeti ("sıfırlandı" notu). */
  zeroed?: CostMap | null;
  /** Sunucuya gitmekte işlemi olan kişiler: kutu kilitli. */
  costZeroPending?: ReadonlySet<Id>;
  hospitals: Hospital[];
  query: GridQuery;
  onQuery: (q: GridQuery) => void;
  /** Senaryo taslağı ve yönetici: hücreler düzenlenebilir. */
  editable?: boolean;
  onPayroll?: (personId: Id, hospitalId: Id) => void;
  /** Satır kaydı: efor ve (değiştiyse) ARGE tek işlemde. */
  onEffort?: (personId: Id, effort: EffortShare[], rdBp?: number) => Promise<boolean>;
  /** "Maliyeti sıfırla" kutusu; yalnız editable iken çizilir. */
  onCostZero?: (person: Person, on: boolean) => void;
}) {
  const id = useId();
  const liveRef = useRef<HTMLParagraphElement>(null);
  const [drafts, setDrafts] = useState<ReadonlyMap<Id, RowDraft>>(() => new Map());
  const [flash, setFlash] = useState<Id | null>(null);
  const [leave, setLeave] = useState<(() => void) | null>(null);
  // Sorgu değişene dek düzenlenen kişiler süzgeçten çıksa da görünür; satır sırası sabit (yazar kararı 5).
  const touched = useRef<{ q: GridQuery; ids: Set<Id> }>({ q: query, ids: new Set() });
  if (touched.current.q !== query) touched.current = { q: query, ids: new Set() };
  const order = useRef<{ q: GridQuery; ids: Id[] } | null>(null);
  const baseRows = useMemo(() => gridRows(state, costs, query), [state, costs, query]);
  const rows = useMemo(() => {
    if (!editable) return baseRows;
    let list = baseRows;
    const have = new Set(list.map((r) => r.person.id));
    const missing = [...touched.current.ids].filter((x) => !have.has(x));
    if (missing.length > 0) {
      const extra = new Set(missing);
      list = [...list, ...gridRows(state, costs, DEFAULT_QUERY).filter((r) => extra.has(r.person.id))];
    }
    const prev = order.current;
    const ids = frozenOrder(prev?.ids ?? null, list, !prev || prev.q !== query);
    order.current = { q: query, ids };
    const by = new Map(list.map((r) => [r.person.id, r]));
    return ids.flatMap((x) => (by.has(x) ? [by.get(x)!] : []));
  }, [baseRows, editable, query, state, costs]);
  const livePeople = useMemo(() => new Map(live?.people.map((p) => [p.id, p]) ?? []), [live]);
  useEffect(() => {
    if (flash === null) return;
    const h = window.setTimeout(() => setFlash(null), 700);
    return () => window.clearTimeout(h);
  }, [flash]);
  // Senaryodan çıkınca ya da düzenleme kapanınca taslaklar düşer
  useEffect(() => { if (!editable) setDrafts(new Map()); }, [editable]);
  useLeaveGuard(editable && drafts.size > 0, (go) => setLeave(() => go));

  const announce = useCallback((msg: string) => {
    const el = liveRef.current;
    if (!el) return;
    el.textContent = '';
    requestAnimationFrame(() => { el.textContent = msg; });
  }, []);
  const dropDraft = useCallback((pid: Id) => setDrafts((m) => {
    if (!m.has(pid)) return m;
    const n = new Map(m);
    n.delete(pid);
    return n;
  }), []);
  const setText = (pid: Id, hid: Id, text: string) => setDrafts((m) => {
    const n = new Map(m);
    const prev = m.get(pid);
    const texts = new Map(prev?.texts ?? []);
    texts.set(hid, text);
    n.set(pid, { ...prev, personId: pid, texts });
    return n;
  });
  const setRdText = (pid: Id, rdText: string) => setDrafts((m) => {
    const n = new Map(m);
    const prev = m.get(pid);
    n.set(pid, { personId: pid, texts: prev?.texts ?? new Map(), rdText });
    return n;
  });
  const commit = useCallback(async (p: Person) => {
    const d = drafts.get(p.id);
    if (!d || !onEffort) return;
    const r = draftEffort(p, d, hospitals);
    if (r.effort === null) {
      announce(r.problem === 'format'
        ? t('summary.badFormat', { name: `${p.firstName} ${p.lastName}` })
        : t('summary.totalNot100Live', { name: `${p.firstName} ${p.lastName}`, pct: fmt.pct(r.totalBp ?? 0) }));
      return;
    }
    dropDraft(p.id);
    if (sameEffort(r.effort, p.effort) && r.rdBp === undefined) return;
    touched.current.ids.add(p.id);
    const ok = await onEffort(p.id, r.effort, r.rdBp);
    if (ok) {
      setFlash(p.id);
      announce(t('summary.effortSaved', { name: `${p.firstName} ${p.lastName}` }));
    }
  }, [drafts, onEffort, hospitals, announce, dropDraft]);
  const onRowBlur = (p: Person) => (e: FocusEvent<HTMLTableRowElement>) => {
    if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
    void commit(p);
  };
  const onCellKey = (p: Person) => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); void commit(p); }
    else if (e.key === 'Escape' && drafts.has(p.id)) { e.preventDefault(); e.stopPropagation(); dropDraft(p.id); }
  };
  const changePayroll = (p: Person, hid: Id) => {
    if (!onPayroll || hid === p.payrollHospitalId) return;
    touched.current.ids.add(p.id);
    setFlash(p.id);
    onPayroll(p.id, hid);
  };
  /** Odaklanan alan yapışkan kişi sütununun altında kalmasın (WebKit klavyeyle geri gelişte alanı sol kenara kaydırıyor). */
  const keepClear = (e: FocusEvent<HTMLDivElement>) => {
    const el = e.target;
    const box = e.currentTarget;
    if (el === box || !(el instanceof HTMLElement) || el.closest('th')) return;
    const sticky = el.closest('tr')?.querySelector('th');
    if (!sticky) return;
    const gap = sticky.getBoundingClientRect().right - el.getBoundingClientRect().left;
    if (gap > 0) box.scrollLeft -= gap + 8;
  };
  const footer = useMemo(() => gridFooter(rows, hospitals), [rows, hospitals]);
  const liveFooter = useMemo(() => {
    if (!live || !liveCosts) return null;
    return gridFooter(gridRows(live, liveCosts, { ...query, sort: 'default', dir: 'asc' }), hospitals);
  }, [live, liveCosts, query, hospitals]);
  const total = rows.every((r) => r.annual !== null) ? rows.reduce((a, r) => a + (r.annual ?? 0), 0) : null;
  const liveTotal = liveFooter ? [...liveFooter.values()].reduce<number | null>((a, v) => (a === null || v === null ? null : a + v), 0) : null;
  const byId = useMemo(() => new Map(hospitals.map((h) => [h.id, h])), [hospitals]);
  const rdH = useMemo(() => hospitals.find((h) => h.isRd === true)?.id ?? null, [hospitals]);
  const units = useMemo(
    () => [...state.units].sort((a, b) => a.name.localeCompare(b.name, 'tr')),
    [state.units],
  );
  const filtered = hasFilter(query);
  const activeCount = state.people.filter((p) => p.active).length;

  const footDelta = (now: number | null, before: number | null | undefined) => {
    if (now === null || before === null || before === undefined || now === before) return null;
    const d = now - before;
    return <span className={d > 0 ? 'delta delta--up sum-cell__delta' : 'delta delta--down sum-cell__delta'}>{signedCompact(d)}</span>;
  };

  const manualNames = state.hospitals.filter((h) => activeManualSplit(state, h.id) !== null).map((h) => h.name);

  return (
    <div className="sum-grid">
      {manualNames.length > 0 && (
        <div className="notice notice--neutral sum-grid__manual" role="note">
          <Icon name="info" className="notice__icon" />
          <p>{t('split.effortNote', { name: manualNames.join(', ') })}</p>
        </div>
      )}
      <div className="sum-filters" role="search" aria-label={t('summary.filters')}>
        <label className="sum-filters__field">
          <span className="sr-only">{t('summary.search')}</span>
          <input
            className="input sum-filters__search"
            type="search"
            placeholder={t('summary.search')}
            value={query.text}
            onChange={(e) => onQuery({ ...query, text: e.target.value })}
          />
        </label>
        <label className="sum-filters__field">
          <span className="sum-filters__label">{t('list.col.unit')}</span>
          <Select value={query.unitId} onChange={(e) => onQuery({ ...query, unitId: e.target.value })}>
            <option value="all">{t('summary.allUnits')}</option>
            <option value="none">{t('list.noUnit')}</option>
            {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </Select>
        </label>
        <label className="sum-filters__field">
          <span className="sum-filters__label">{t('summary.rowHead')}</span>
          <Select value={query.payrollId} onChange={(e) => onQuery({ ...query, payrollId: e.target.value })}>
            <option value="all">{t('summary.allHospitals')}</option>
            {hospitals.map((h) => <option key={h.id} value={h.id}>{h.code === h.name ? h.code : `${h.code} · ${h.name}`}</option>)}
          </Select>
        </label>
        {query.pick && (
          <button type="button" className="filter-chip" onClick={() => onQuery({ ...query, pick: null })} aria-label={`${pickLabel(query.pick, byId)}. ${t('summary.clearPick')}`}>
            <span className="filter-chip__text">{pickLabel(query.pick, byId)}</span>
            <Icon name="close" size={14} />
          </button>
        )}
        {filtered && (
          <button type="button" className="button button--ghost button--sm" onClick={() => onQuery({ ...DEFAULT_QUERY, sort: query.sort, dir: query.dir })}>
            {t('summary.clearFilters')}
          </button>
        )}
        <p className="sum-filters__count" aria-live="polite" aria-atomic="true">
          {filtered ? t('summary.countFiltered', { n: fmt.count(rows.length), total: fmt.count(activeCount) }) : t('summary.count', { n: fmt.count(rows.length) })}
        </p>
      </div>

      <div className="table-scroll sum-grid-scroll" role="region" aria-labelledby={`${id}-cap`} tabIndex={0} onFocus={keepClear}>
        <table className="table sum-grid__table">
          <caption id={`${id}-cap`} className="sr-only">{t('summary.gridCaption')}</caption>
          <thead>
            <tr>
              <SortTh label={t('list.col.person')} k="name" q={query} onQuery={onQuery} />
              <SortTh label={t('list.col.unit')} k="unit" q={query} onQuery={onQuery} />
              <SortTh label={t('summary.payrollShort')} k="payroll" q={query} onQuery={onQuery} />
              {hospitals.map((h) => (
                <th key={h.id} scope="col" className="num sum-grid__hosp" title={h.name}>{h.code}</th>
              ))}
              <th scope="col" className="num sum-grid__rd-head" title={t('summary.rdColHint')}>{t('summary.rdCol')}</th>
              <th scope="col" className="num">{t('summary.totalPct')}</th>
              <SortTh label={t('fmt.annualCost')} k="annual" q={query} onQuery={onQuery} end />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={hospitals.length + 6} className="sum-grid__empty">{t('summary.noRows')}</td></tr>
            )}
            {rows.map((r) => {
              const p = r.person;
              const draft = editable ? drafts.get(p.id) : undefined;
              const check = draft ? draftEffort(p, draft, hospitals) : null;
              const sum = check ? check.totalBp : [...r.bp.values()].reduce((a, b) => a + b, r.rdBp);
              const changed = live ? changedFields(livePeople.get(p.id), p) : null;
              const name = `${p.firstName} ${p.lastName}`;
              const mark = (k: Id | 'payroll' | 'rd') => (changed?.has(k) ? ' is-changed' : '');
              const changedNote = <span className="sr-only">{t('summary.changed')}</span>;
              return (
                <tr key={p.id} data-person={p.id} className={flash === p.id ? 'is-flash' : undefined} onBlur={editable ? onRowBlur(p) : undefined}>
                  <th scope="row" className="sum-grid__person">
                    <span className="sum-grid__who">
                      <Avatar person={p} size="sm" />
                      <span className="sum-grid__names" title={`${name} · ${p.title}`}>
                        <span className="sum-grid__name">{name}</span>
                        <span className="sum-grid__title">{p.title}</span>
                        {p.costZeroed && <CostZeroBadge />}
                      </span>
                    </span>
                  </th>
                  <td className="sum-grid__unit">{r.unitName ?? t('list.noUnit')}</td>
                  <td className={`sum-grid__payroll${mark('payroll')}`} title={byId.get(p.payrollHospitalId)?.name}>
                    {editable ? (
                      <Select
                        className="select--sm sum-grid__payroll-select"
                        aria-label={t('summary.payrollLabel', { name })}
                        value={p.payrollHospitalId}
                        onChange={(e) => changePayroll(p, e.target.value)}
                      >
                        {hospitals.map((h) => <option key={h.id} value={h.id}>{h.code}</option>)}
                      </Select>
                    ) : (byId.get(p.payrollHospitalId)?.code ?? t('fmt.empty'))}
                    {mark('payroll') && changedNote}
                  </td>
                  {hospitals.map((h) => {
                    const bp = r.bp.get(h.id) ?? 0;
                    const part = r.split.get(h.id);
                    const text = draft?.texts.get(h.id);
                    // ARGE hastanesi sütununda kişinin ARGE tutarı (Kural B; eforu orada olmasa da)
                    const rdAmt = h.id === rdH ? r.rdAmount : null;
                    return (
                      <td key={h.id} className={`num sum-grid__pct${mark(h.id)}`} title={part !== undefined && (bp > 0 || rdAmt !== null) ? fmt.money(part) : undefined}>
                        {editable ? (
                          <input
                            className="input input--sm sum-grid__input"
                            inputMode="decimal"
                            autoComplete="off"
                            aria-label={t('summary.pctLabel', { name, hospital: h.name })}
                            value={text ?? (bp > 0 ? formatEffortInput(bp) : '')}
                            placeholder="0"
                            onChange={(e) => setText(p.id, h.id, e.target.value)}
                            onKeyDown={onCellKey(p)}
                          />
                        ) : bp > 0 ? fmt.pct(bp) : <span className="sum-cell__value is-zero">{t('fmt.empty')}</span>}
                        {rdAmt !== null && <span className="sum-grid__rd-amt">{t('summary.rdAmount', { amount: fmt.moneyCompact(rdAmt) })}</span>}
                        {mark(h.id) && changedNote}
                      </td>
                    );
                  })}
                  <td className={`num sum-grid__pct sum-grid__rd${mark('rd')}`}>
                    {editable ? (
                      <input
                        className="input input--sm sum-grid__input"
                        inputMode="decimal"
                        autoComplete="off"
                        aria-label={t('summary.rdLabel', { name })}
                        value={draft?.rdText ?? (r.rdBp > 0 ? formatRdInput(r.rdBp) : '')}
                        placeholder="0"
                        onChange={(e) => setRdText(p.id, e.target.value)}
                        onKeyDown={onCellKey(p)}
                      />
                    ) : r.rdBp > 0 ? fmt.pct(r.rdBp) : <span className="sum-cell__value is-zero">{t('fmt.empty')}</span>}
                    {mark('rd') && changedNote}
                  </td>
                  <td className={check && check.effort === null ? 'num sum-grid__bad' : 'num'}>
                    {check && check.effort === null ? (
                      <span className="sum-grid__warn">
                        <Icon name="alert" size={14} />
                        {check.problem === 'format' ? t('summary.badFormatShort') : t('summary.totalNot100', { pct: fmt.pct(sum ?? 0) })}
                      </span>
                    ) : fmt.pct(sum ?? 0)}
                  </td>
                  <td className="num sum-grid__cost" title={r.annual === null ? undefined : fmt.money(r.annual)}>
                    {r.annual === null ? t('fmt.empty') : fmt.moneyWhole(r.annual)}
                    {p.costZeroed && zeroed?.get(p.id) && <CostZeroWas annual={zeroed.get(p.id)!.annual} />}
                    {editable && onCostZero && <CostZeroBox name={name} checked={Boolean(p.costZeroed)} disabled={costZeroPending?.has(p.id)} onChange={(on) => onCostZero(p, on)} />}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              {/* Etiket yalnız yapışkan kişi sütununda: yatay kaydırınca hastane toplamlarının üstüne binmez */}
              <th scope="row" className="sum-grid__foot-label">
                {filtered ? t('summary.footerFiltered', { n: fmt.count(rows.length) }) : t('summary.footerAll')}
              </th>
              <td colSpan={2} />
              {hospitals.map((h) => {
                const v = footer.get(h.id) ?? null;
                return (
                  <td key={h.id} className="num" title={v === null ? undefined : fmt.money(v)}>
                    <span className="sum-cell__value">{v === null ? t('fmt.empty') : fmt.moneyCompact(v)}</span>
                    {footDelta(v, liveFooter?.get(h.id))}
                  </td>
                );
              })}
              <td />
              <td />
              <td className="num" title={total === null ? undefined : fmt.money(total)}>
                <span className="sum-cell__value">{total === null ? t('fmt.empty') : fmt.moneyWhole(total)}</span>
                {footDelta(total, liveTotal)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="sr-only" aria-live="polite" aria-atomic="true" ref={liveRef} />
      <Dialog
        open={leave !== null}
        onClose={() => setLeave(null)}
        size="sm"
        title={t('summary.leaveTitle')}
        actions={(
          <>
            <button type="button" className="button button--ghost" onClick={() => setLeave(null)}>{t('action.cancel')}</button>
            <button
              type="button"
              className="button button--secondary"
              onClick={() => {
                const go = leave!;
                setLeave(null);
                setDrafts(new Map());
                setTimeout(go, 0);
              }}
            >
              {t('summary.leaveConfirm')}
            </button>
          </>
        )}
      >
        <p>{t('summary.leaveDraft')}</p>
      </Dialog>
    </div>
  );
}
