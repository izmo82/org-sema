// /liste: personel listesi. Birim gruplu tablo (gruplar daraltılır; grup ve genel toplam satırları), sıralama grup
// içinde, filtre URL'de (şemayla aynı, ?senaryo ile bir arada). Senaryo açıkken senaryo görünümü (canlı + işlemler),
// canlıda artışlı görünüm açıksa artışlı tutarlar gösterilir. "Excel'e aktar" sunucunun personel dosyasını indirir
// (senaryo açıksa senaryonun). Her iki rol filtreler, sıralar ve dışa aktarır. Yönetici canlı görünümde (senaryo kapalı)
// satırdan kişiyi, grup başlığından birimi/departmanı düzeltir ve "Yeni kişi (işe giriş)" ekler (Task 15b); kullanıcıda
// bu girişler çizilmez. ARGE: yalnız ≥1536 px'te (sığdıkları yerde) "ARGE %" ve "ARGE maliyeti" sütunları en sağda,
// grup ve genel toplamda ARGE kişi-yıl ve ARGE maliyeti; daha dar ekranda sütunlar hiç çizilmez (mevcut düzen birebir
// aynı) ve ARGE'li kişinin görev hücresinde "ARGE %x" rozeti görünür (maliyeti kişi kartında).
// Efor ve ARGE (Task 3, Kural A): yöneticide "Hizmet verdiği hastaneler" hücresi "{ad}: efor ve ARGE'yi düzenle" düğmesidir
// (yeni sütun yok, tablo genişliği aynı). Canlıda birleşik düzenleyici tek PATCH { effort, rdBp } yazar (useLiveEdits);
// senaryo taslağında aynı düzenleyici tek setEffort { effort, rdBp? } işlemi ekler. Kullanıcıda ve kapalı senaryoda hücre
// düz metindir. ARGE'li kişide hastaneler yüzdesiyle ve sonda ARGE payı yazılır ("AH %60 · ARGE %40").
// Tutarlar kuruş tamsayıdan fmt.money ile (Intl tr-TR TRY); hiçbir tutar URL'ye, depoya ya da günlüğe yazılmaz.
import type { EffortShare, Id, Person } from '@os/domain';
import { Fragment, useCallback, useDeferredValue, useId, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { api, describeError } from '../api.ts';
import { Empty, Skeleton, SortHeader, TableWrap, Tag } from '../components/Data.tsx';
import { Avatar } from '../components/Avatar.tsx';
import { FilterBar, useUrlFilter } from '../components/FilterBar.tsx';
import { Icon } from '../components/Icon.tsx';
import { ParamsBand } from '../components/ParamsBand.tsx';
import { MenuButton, type MenuItem } from '../components/Menu.tsx';
import { BarActions, BarScope, ScenarioMode } from '../components/Shell.tsx';
import { useToast } from '../components/Toast.tsx';
import type { SortState } from '../components/sort.ts';
import { EMPTY_FILTER, isEmptyFilter, matchPerson } from '../filter.ts';
import { fmt, fte, rdPct } from '../format.ts';
import { useMediaQuery } from '../useMediaQuery.ts';
import { t } from '../i18n/tr.ts';
import { exportNoteVisible } from '../exportDisclosure.ts';
import { EffortEditor } from '../hospitals/EffortEditor.tsx';
import { buildList, effectiveSort, exportScope, listBarCommands, listEmptyState, type ListRow } from '../listModel.ts';
import { pickPayrollParams } from '../chart/payrollYear.ts';
import { departmentTones } from '../chart/tones.ts';
import { useSession } from '../session.tsx';
import { paramsForYear } from '../scenario/data.ts';
import { ScenarioSwitcher, useScenarioPhoneCommands } from '../scenario/ScenarioBar.tsx';
import { ScenarioProvider, useScenario } from '../scenario/ScenarioContext.tsx';
import { closedNotice } from '../scenario/closedNotice.ts';
import { useLiveEdits } from './admin/useLiveEdits.tsx';

/** Az kayıtlı kadro (5–10 kişi): tablonun altında tek satır yönlendirme. */
const FEW = 10;
const COLS = 8;
/** ARGE sütunlarının çizildiği genişlik (list.css ile aynı eşik): altında tablo eskisi gibi 8 sütun. */
const RD_COLS_MQ = '(min-width: 1536px)';

const money = (v: number | null) => (v === null ? t('fmt.empty') : fmt.money(v));
const payTypeLabel = (p: Person) => t(`person.payType.${p.payType}`);

export function ListPage() {
  return (
    <ScenarioProvider>
      <ListScreen />
    </ScenarioProvider>
  );
}

/** Efor hücresi; `onEdit` verilirse (yönetici: canlı ya da senaryo taslağı) hücre birleşik düzenleyiciyi açan düğmedir. */
function ServedCell({ row, editLabel, onEdit }: { row: ListRow; editLabel?: string; onEdit?: () => void }) {
  // ARGE'li kişide tek hastane de yüzdesiyle ve sonda ARGE payı (tasarım "Gösterim": "AH %30, KUH %30, ARGE %40");
  // ARGE'siz kişide metin eskisiyle aynı
  const rdBp = row.person.rdBp;
  const items = [
    ...row.served.map((s) => ({ key: s.hospitalId, code: s.code, name: s.name, bp: s.bp })),
    ...(rdBp > 0 ? [{ key: '__rd', code: t('summary.rdCol'), name: t('summary.rdCol'), bp: rdBp }] : []),
  ];
  const withPct = row.served.length > 1 || rdBp > 0;
  const full = items.map((s) => (withPct ? `${s.name} ${fmt.pct(s.bp)}` : s.name)).join(', ');
  const visual = items.length === 0 ? <span aria-hidden="true">{t('fmt.empty')}</span> : (
    <span aria-hidden="true">
      {/* "·" kendinden önceki hastaneye yapışık (bölünmez öğenin içinde, bölünmez boşlukla): satır sonu yalnız
          ayırıcıdan sonra gelir, satır başına "·" düşmez (Z-R1). */}
      {items.map((s, i) => (
        <Fragment key={s.key}>
          {i > 0 && ' '}
          <span className="list-served__item">
            <span className="list-served__code">{s.code}</span>
            {withPct && <span className="list-served__pct">{` ${fmt.pct(s.bp)}`}</span>}
            {i < items.length - 1 && <span className="list-served__sep">{'\u00a0·'}</span>}
          </span>
        </Fragment>
      ))}
    </span>
  );
  if (!onEdit) {
    if (items.length === 0) return <>{t('fmt.empty')}</>;
    return (
      <span title={full}>
        {visual}
        <span className="sr-only">{full}</span>
      </span>
    );
  }
  // Düğme hücreyi kaplar (görünen metin düğmenin dışında kalır: erişilebilir ad "{ad}: efor ve ARGE'yi düzenle",
  // görünen metin kısaltma; axe label-content-name-mismatch). Hücre konumu `.list-served--edit`.
  return (
    <>
      <button
        type="button"
        className="list-served__edit"
        aria-label={editLabel}
        title={editLabel}
        onClick={(e) => { e.stopPropagation(); onEdit(); }}
      />
      {visual}
      <span aria-hidden="true" className="list-served__icon"><Icon name="sliders" size={14} /></span>
      <span className="sr-only">{full || t('fmt.empty')}</span>
    </>
  );
}

function ListScreen() {
  const { isAdmin, allDepartments } = useSession();
  const toast = useToast();
  const sc = useScenario();
  // Telefonda senaryodayken katlanan "Yeni senaryo" ve ücret artışı İşlemler menüsünde (şemanın Düzenle sırasıyla)
  const phoneCmds = useScenarioPhoneCommands();
  const liveEdits = useLiveEdits();
  /** Yöneticide sağda düzenle sütunu (satır başı başlığı ve toplamlar buna göre yayılır). */
  const rdCols = useMediaQuery(RD_COLS_MQ);
  const cols = (liveEdits.enabled ? COLS + 1 : COLS) + (rdCols ? 2 : 0);
  const [filter, setFilter] = useUrlFilter();
  const shownFilter = useDeferredValue(filter);
  const [sortRaw, setSort] = useState<SortState | null>({ key: 'name', dir: 'asc' });
  /** ARGE sütunları gizliyken (dar ekran) ARGE anahtarı geçersiz: ada göre artan. */
  const sort = useMemo(() => effectiveSort(sortRaw, rdCols), [sortRaw, rdCols]);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const exportNoteId = useId();

  const { live, paramsRows, scenario, shown, liveRaise, view, canEdit } = sc;
  // Efor ve ARGE: canlıda (yönetici, senaryo kapalı) useLiveEdits; senaryo taslağında burada açılır, setEffort eklenir
  const [effortOf, setEffortOf] = useState<Id | null>(null);
  const scenarioEffort = canEdit && Boolean(view);
  const canEffort = liveEdits.enabled || scenarioEffort;
  const openEffort = useCallback((id: Id) => {
    if (scenarioEffort) setEffortOf(id);
    else liveEdits.open({ kind: 'effort', id });
  }, [scenarioEffort, liveEdits.open]);
  const effortPerson = effortOf && view ? view.people.find((p) => p.id === effortOf && p.active) ?? null : null;
  const saveEffort = useCallback((personId: Id, effort: EffortShare[], rdBp: number) => {
    setEffortOf(null);
    const p = view?.people.find((x) => x.id === personId);
    // ARGE değişmediyse işlem gövdesi eskisi gibi (rdBp yok); değiştiyse aynı işlemde (Hastaneler ile aynı)
    const body = p && rdBp !== p.rdBp ? { kind: 'setEffort' as const, personId, effort, rdBp } : { kind: 'setEffort' as const, personId, effort };
    void sc.addOp(body).then((ok) => {
      if (ok && p) toast.show(t('effort.saved', { name: `${p.firstName} ${p.lastName}`.trim() }), 'success');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, sc.addOp, toast]);
  const state = shown?.state ?? live;
  const costs = shown?.costs ?? null;
  const picked = useMemo(() => (paramsRows ? pickPayrollParams(paramsRows) : null), [paramsRows]);
  const scenarioParams = scenario ? paramsForYear(paramsRows, scenario.paramsYear) : null;
  const tones = useMemo(() => (state ? departmentTones(state.departments) : new Map()), [state]);
  const list = useMemo(() => (state ? buildList(state, costs, shownFilter, sort, payTypeLabel) : null), [state, costs, shownFilter, sort]);
  const activeTotal = useMemo(() => state?.people.filter((p) => p.active).length ?? 0, [state]);
  const matching = useMemo(() => state?.people.filter((p) => p.active && matchPerson(filter, p)).length ?? 0, [state, filter]);
  const filtered = !isEmptyFilter(filter);

  const groups = list?.groups ?? [];
  const allCollapsed = groups.length > 0 && groups.every((g) => collapsed.has(g.key));
  const toggleGroup = (key: string) => setCollapsed((c) => {
    const n = new Set(c);
    if (n.has(key)) n.delete(key);
    else n.add(key);
    return n;
  });
  const toggleAll = useCallback(() => setCollapsed(allCollapsed ? new Set() : new Set(groups.map((g) => g.key))), [allCollapsed, groups]);

  // Dosya her zaman tüm kadro (senaryo açıksa senaryonun); ekran farklıysa etiket, görünür not ve bildirim söyler
  const scope = exportScope({ filtered, liveRaise: liveRaise.on && liveRaise.pct !== 0, scenario: scenario?.status ?? 'none' });
  const exportNotes = scope.notes.map((k) => t(k)).join(' ');
  const showExportNote = exportNoteVisible({ differs: scope.allStaffToast, disabled: scope.disabled });
  const exportLabel = exporting ? t('list.exporting') : t(scope.label);
  const runExport = useCallback(async () => {
    if (scope.disabled) {
      // Görünür nota ek olarak tıklayınca da nedeni söyler (önceki davranış korunur)
      toast.show(t('list.exportArchived'), 'error');
      return;
    }
    setExporting(true);
    try {
      const q = scenario ? `?scenarioId=${encodeURIComponent(scenario.id)}` : '';
      const { blob, filename } = await api.download(`/api/excel/staff${q}`);
      const name = filename ?? 'personel.xlsx';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.show(t(scope.allStaffToast ? 'list.exportedAll' : 'list.exported', { file: name }), 'success');
    } catch (e) {
      toast.show(describeError(e), 'error');
    } finally {
      setExporting(false);
    }
  }, [scope.disabled, scope.allStaffToast, scenario, toast]);

  // Telefonda (≤720) görünür eylem en çok iki: "Filtre" (sayfada) ve bu menü; genişte düğmeler ayrı
  const barBase = listBarCommands(activeTotal, liveEdits.enabled);
  // Excel dışa aktarma yalnız tüm departmanları görenlere (sunucu da 403; departman yetkisi 2026-12-11)
  const bar = { ...barBase, exportFile: barBase.exportFile && allDepartments };
  // boş durum (fix round 2 Z6): kişi yoksa ya da filtre yokken satır yoksa "Henüz kişi yok" + yerinde girişler
  const empty = list ? listEmptyState({ activeTotal, shown: list.total.count, filtered, isAdmin, canHire: liveEdits.enabled }) : null;
  const emptyView = empty && (
    <Empty
      title={t(empty.title)}
      action={empty.actions.length > 0 ? (
        <>
          {empty.actions.includes('hire') && (
            <button type="button" className="button button--secondary" onClick={() => liveEdits.open({ kind: 'hire', nodeId: null })}>
              <Icon name="plus" size={16} />{t('hire.action')}
            </button>
          )}
          {empty.actions.includes('import') && <Link className="button button--secondary" to="/yonetim/ice-aktar"><Icon name="import" size={16} />{t('chart.emptyAction')}</Link>}
          {empty.actions.includes('clearFilter') && (
            <button type="button" className="button button--secondary" onClick={() => setFilter(EMPTY_FILTER)}>{t('filter.clear')}</button>
          )}
        </>
      ) : undefined}
    >
      <p>{t(empty.body)}</p>
    </Empty>
  );
  const menuItems: MenuItem[] = [
    ...(bar.exportFile ? [{ key: 'export', label: exportLabel, note: exportNotes || undefined, disabled: scope.disabled, icon: 'download' as const, onSelect: () => { if (!exporting) void runExport(); } }] : []),
    ...(bar.toggle ? [{ key: 'toggle', label: allCollapsed ? t('list.expandAll') : t('list.collapseAll'), onSelect: toggleAll }] : []),
    ...(bar.hire ? [{ key: 'hire', label: t('hire.action'), icon: 'plus' as const, onSelect: () => liveEdits.open({ kind: 'hire', nodeId: null }) }] : []),
    ...phoneCmds.items,
  ];

  const loading = sc.loading || (sc.requestedId && !scenario && !sc.notFound);

  return (
    <div className="page page--list">
      <ParamsBand />
      <header className="list-head">
        <h1 className="page-title">{t('page.liste')}</h1>
        {live && <ScenarioSwitcher />}
      </header>

      {picked === null && paramsRows !== undefined && (
        <div className="notice notice--warning list-notice" role="status">
          <Icon name="alert" className="notice__icon" />
          <p>{t('err.noPayrollParams')}</p>
        </div>
      )}
      {scenario && paramsRows !== undefined && scenarioParams === null && (
        <div className="notice notice--warning list-notice" role="status">
          <Icon name="alert" className="notice__icon" />
          <p>{t('scenario.paramsMissing', { year: scenario.paramsYear })}</p>
        </div>
      )}
      {sc.notFound && (
        <div className="notice notice--warning list-notice" role="status">
          <Icon name="info" className="notice__icon" />
          <p>{t('scenario.notFound')}</p>
        </div>
      )}
      {scenario && scenario.status !== 'draft' && (
        <div className="notice list-notice" role="status">
          <Icon name="info" className="notice__icon" />
          <p>{closedNotice(scenario, sc.paramsRows, 'readOnly')}</p>
        </div>
      )}
      {scenario && <ScenarioMode name={scenario.name} revision={scenario.revision} status={scenario.status} />}

      {state && (
        <>
          <BarScope>
            {filtered
              ? t('list.scope', { shown: fmt.count(matching), total: fmt.count(activeTotal) })
              : t('chart.scope', { departments: fmt.count(state.departments.length), people: fmt.count(activeTotal) })}
          </BarScope>
          {bar.bar && (
            <BarActions>
              <span className="list-actions">
                {bar.toggle && (
                <button type="button" className="button button--ghost button--sm phone-fold" aria-pressed={allCollapsed} onClick={toggleAll}>
                  {allCollapsed ? t('list.expandAll') : t('list.collapseAll')}
                </button>
                )}
                {bar.exportFile && (
                <button
                  type="button"
                  className="button button--secondary button--sm phone-fold"
                  onClick={() => { void runExport(); }}
                  disabled={exporting}
                  aria-disabled={scope.disabled || undefined}
                  aria-describedby={exportNotes ? exportNoteId : undefined}
                  title={exportNotes || undefined}
                >
                  <Icon name="download" size={16} />
                  {exportLabel}
                </button>
                )}
                {bar.exportFile && !showExportNote && <span id={exportNoteId} className="sr-only">{exportNotes}</span>}
                {bar.hire && (
                  <button type="button" className="button button--secondary button--sm phone-fold" onClick={() => liveEdits.open({ kind: 'hire', nodeId: null })}>
                    <Icon name="plus" size={16} />
                    {t('hire.action')}
                  </button>
                )}
                <MenuButton className="phone-only" align="start" label={t('list.actions')} items={menuItems} />
              </span>
            </BarActions>
          )}
        </>
      )}

      {sc.error ? (
        <div className="chart-page__state">
          <div className="notice notice--danger" role="alert">
            <Icon name="alert" className="notice__icon" />
            <p>{describeError(sc.error)}</p>
          </div>
          <button type="button" className="button button--secondary" onClick={sc.retry}>{t('action.retry')}</button>
        </div>
      ) : loading || !state || !list ? (
        <Skeleton rows={6} />
      ) : activeTotal === 0 ? (
        emptyView
      ) : (
        <>
          <FilterBar state={state} filter={filter} onChange={setFilter} resultCount={matching} />
          {showExportNote && bar.exportFile && (
            <p id={exportNoteId} className={scope.disabled ? 'list-export-note is-disabled' : 'list-export-note'}>
              <Icon name="download" size={16} />
              <span>{exportNotes}</span>
            </p>
          )}
          {list.total.count === 0 ? (
            emptyView
          ) : (
            <TableWrap label={t('list.tableLabel')}>
              <table className={liveEdits.enabled ? 'table list-table list-table--edit' : 'table list-table'} aria-label={t('list.tableLabel')}>
                {/* sabit sütun genişlikleri (≥1025): filtre değişince sütunlar zıplamaz */}
                <colgroup>
                  <col className="list-col--person" />
                  <col className="list-col--title" />
                  <col className="list-col--unit" />
                  <col className="list-col--payroll" />
                  <col className="list-col--served" />
                  <col className="list-col--pay" />
                  <col className="list-col--money" />
                  <col className="list-col--annual" />
                  {rdCols && <col className="list-col--rd" />}
                  {rdCols && <col className="list-col--rdcost" />}
                  {liveEdits.enabled && <col className="list-col--act" />}
                </colgroup>
                <thead>
                  <tr>
                    <SortHeader label={t('list.col.person')} sortKey="name" sort={sort} onSort={setSort} />
                    <SortHeader label={t('list.col.title')} sortKey="title" sort={sort} onSort={setSort} />
                    <SortHeader label={t('list.col.unit')} sortKey="unit" sort={sort} onSort={setSort} />
                    <SortHeader label={t('list.col.payroll')} sortKey="payroll" sort={sort} onSort={setSort} />
                    <SortHeader label={t('list.col.served')} sortKey="served" sort={sort} onSort={setSort} />
                    <SortHeader label={t('list.col.payType')} sortKey="payType" sort={sort} onSort={setSort} />
                    <SortHeader label={t('list.col.monthly')} sortKey="monthly" sort={sort} onSort={setSort} align="end" first="desc" />
                    <SortHeader label={t('fmt.annualCost')} sortKey="annual" sort={sort} onSort={setSort} align="end" first="desc" />
                    {rdCols && <SortHeader label={t('rd.colPct')} sortKey="rd" sort={sort} onSort={setSort} align="end" first="desc" />}
                    {rdCols && <SortHeader label={t('rd.colCost')} sortKey="rdAnnual" sort={sort} onSort={setSort} align="end" first="desc" />}
                    {liveEdits.enabled && <th scope="col" className="list-act"><span className="sr-only">{t('list.col.actions')}</span></th>}
                  </tr>
                </thead>
                {groups.map((g) => {
                  const open = !collapsed.has(g.key);
                  const name = g.unitName ?? t('list.noUnit');
                  return (
                    <tbody key={g.key} className={open ? 'list-group' : 'list-group is-collapsed'}>
                      <tr className="list-group__head">
                        <th scope="colgroup" colSpan={cols}>
                          {(() => {
                            const toggle = (
                              <button type="button" className="list-group__toggle" aria-expanded={open} onClick={() => toggleGroup(g.key)}>
                                <Icon name="chevronDown" size={16} className={open ? 'chevron' : 'chevron is-collapsed'} />
                                <span className="list-group__name">{name}</span>
                                <Tag tone={tones.get(g.departmentId)}>{g.departmentName}</Tag>
                                <span className="list-group__count">{t('list.groupCount', { n: fmt.count(g.rows.length) })}</span>
                              </button>
                            );
                            if (!liveEdits.enabled) return toggle;
                            // birimsiz grup departmana bağlı: departman düzeltmesi
                            const unitId = g.unitId;
                            const label = unitId ? t('entity.editUnit', { name }) : t('entity.editDept', { name: g.departmentName });
                            return (
                              <span className="list-group__bar">
                                {toggle}
                                <button
                                  type="button"
                                  className="icon-button icon-button--sm list-group__edit"
                                  aria-label={label}
                                  title={label}
                                  onClick={() => liveEdits.open(unitId ? { kind: 'unit', id: unitId } : { kind: 'department', id: g.departmentId })}
                                >
                                  <Icon name="edit" size={16} />
                                </button>
                              </span>
                            );
                          })()}
                        </th>
                      </tr>
                      {open && g.rows.map((r) => {
                        const p = r.person;
                        const isSel = selected === p.id;
                        const full = `${p.firstName} ${p.lastName}`.trim();
                        return (
                          <tr key={p.id} aria-selected={isSel} onClick={() => setSelected(isSel ? null : p.id)}>
                            <th scope="row" className="list-person">
                              <button
                                type="button"
                                className="list-person__button"
                                aria-pressed={isSel}
                                aria-label={t('list.select', { name: full })}
                                onClick={(e) => { e.stopPropagation(); setSelected(isSel ? null : p.id); }}
                              >
                                <Avatar person={p} size="sm" tone={tones.get(p.departmentId)} />
                                <span className="list-person__name">{full}</span>
                              </button>
                            </th>
                            <td className="list-wrap">
                              {p.title}
                              {!rdCols && r.rdChip && <span className="list-rd"><span className="list-rd-chip">{r.rdChip}</span></span>}
                            </td>
                            <td className="list-wrap">{r.unitName ?? t('fmt.empty')}</td>
                            <td className="list-wrap list-code" title={r.payrollHospital}>
                              <span aria-hidden="true">{r.payrollCode || r.payrollHospital}</span>
                              <span className="sr-only">{r.payrollHospital}</span>
                            </td>
                            <td className={canEffort ? 'list-wrap list-served list-served--edit' : 'list-wrap list-served'}>
                              {canEffort
                                ? <ServedCell row={r} editLabel={t('list.effortEdit', { name: full })} onEdit={() => openEffort(p.id)} />
                                : <ServedCell row={r} />}
                            </td>
                            <td className="list-wrap">{payTypeLabel(p)}</td>
                            <td className="num">{money(r.monthlyAvg)}</td>
                            <td className="num">{money(r.annual)}</td>
                            {rdCols && <td className="num">{rdPct(p.rdBp)}</td>}
                            {rdCols && <td className="num">{money(r.rdAnnual)}</td>}
                            {/* yönetici: düzenle ayrı, sağa yapışık son sütunda (ad hücresini daraltmaz) */}
                            {liveEdits.enabled && (
                              <td className="list-act">
                                <button
                                  type="button"
                                  className="icon-button icon-button--sm list-person__edit"
                                  aria-label={t('personEdit.rowEdit', { name: full })}
                                  title={t('personEdit.rowEdit', { name: full })}
                                  onClick={(e) => { e.stopPropagation(); liveEdits.open({ kind: 'person', id: p.id }); }}
                                >
                                  <Icon name="edit" size={16} />
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                      <tr className="list-group__total">
                        <th scope="row" colSpan={COLS - 2}>
                          <span className="list-sticky-label">
                            {t('list.groupTotal', { name })}
                            <span className="list-group__count">{t('list.groupCount', { n: fmt.count(g.rows.length) })}</span>
                          </span>
                        </th>
                        <td className="num">{money(g.monthlyAvg)}</td>
                        <td className="num">{money(g.annual)}</td>
                        {rdCols && <td className="num" title={t('rd.groupFte')}>{t('rd.fteValue', { fte: fte(g.rdBp) })}</td>}
                        {rdCols && <td className="num">{money(g.rdAnnual)}</td>}
                        {liveEdits.enabled && <td className="list-act" />}
                      </tr>
                    </tbody>
                  );
                })}
                <tfoot>
                  <tr className="list-total">
                    <th scope="row" colSpan={COLS - 2}>
                      <span className="list-sticky-label">
                        {t('list.total')}
                        <span className="list-group__count">{t('list.groupCount', { n: fmt.count(list.total.count) })}</span>
                      </span>
                    </th>
                    <td className="num">{money(list.total.monthlyAvg)}</td>
                    <td className="num">{money(list.total.annual)}</td>
                    {rdCols && <td className="num" title={t('rd.groupFte')}>{t('rd.fteValue', { fte: fte(list.total.rdBp) })}</td>}
                    {rdCols && <td className="num">{money(list.total.rdAnnual)}</td>}
                    {liveEdits.enabled && <td className="list-act" />}
                  </tr>
                </tfoot>
              </table>
            </TableWrap>
          )}
          {!filtered && activeTotal <= FEW && (
            <div className="list-few">
              <Empty
                compact
                title={t('list.fewTitle', { n: fmt.count(activeTotal) })}
                action={isAdmin ? <Link className="button button--secondary button--sm" to="/yonetim/ice-aktar">{t('chart.emptyAction')}</Link> : undefined}
              >
                <p>{isAdmin ? t('list.fewBodyAdmin') : t('list.fewBodyUser')}</p>
              </Empty>
            </div>
          )}
        </>
      )}
      {phoneCmds.dialogs}
      {liveEdits.dialogs}
      {scenarioEffort && view && (
        <EffortEditor person={effortPerson} hospitals={view.hospitals} onClose={() => setEffortOf(null)} onSave={saveEffort} />
      )}
    </div>
  );
}
