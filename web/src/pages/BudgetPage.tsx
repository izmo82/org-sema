// /butce: bütçe yönetimi iskeleti (Task 8). Başlık satırında yıl ve hastane seçici, altında altı sekme. Sekme, hastane
// seçimi, süzgeç ve açık kalem URL'dedir (budget/urlState.ts; tutar yok); yıl ekran durumudur (varsayılan 2027).
// Personel satırı canlı kadrodan istemcide hesaplanır; senaryolar bütçeye yansımaz. Sekme içerikleri sonraki görevlerde
// dolar; şimdilik sürüm yoksa "Bu yıl için bütçe yüklenmedi." boş durumu, varsa "hazırlanıyor" yer tutucusu görünür.
import type { BudgetItem, Hospital, Id } from '@os/domain';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { describeError } from '../api.ts';
import { Empty, Select, Skeleton } from '../components/Data.tsx';
import { Icon } from '../components/Icon.tsx';
import { useBudget, useBudgetYears } from '../budget/data.ts';
import { emptyFilter, type BudgetFilter } from '../budget/filterModel.ts';
import { HospitalPicker } from '../budget/HospitalPicker.tsx';
import { ItemsTab } from '../budget/ItemsTab.tsx';
import { personnelRow, type PersonnelRow } from '../budget/personnel.ts';
import { budgetPanelId, budgetTabId, TabBar } from '../budget/TabBar.tsx';
import { budgetUrl, parseBudgetUrl, stableIds, type BudgetTab, type BudgetUrlState } from '../budget/urlState.ts';
import { DEFAULT_BUDGET_YEAR } from '../budget/years.ts';
import { fmt } from '../format.ts';
import { t } from '../i18n/tr.ts';
import { useLiveOrg, usePayrollParams } from '../scenario/data.ts';

const pctFmt = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 });

export function BudgetPage() {
  const [params, setParams] = useSearchParams();
  const urlKey = params.toString();
  const state = useMemo(() => parseBudgetUrl(urlKey), [urlKey]);
  const [year, setYear] = useState(DEFAULT_BUDGET_YEAR);
  const years = useBudgetYears(year);
  const org = useLiveOrg();
  const paramsRows = usePayrollParams();
  const budget = useBudget(year);

  /** Durumu URL'ye yazar. Sekme geçişi geçmişe eklenir (geri düğmesi önceki sekmeye döner); seçim değişimi eklemez. */
  const update = useCallback((patch: Partial<BudgetUrlState>, replace: boolean) => {
    setParams(new URLSearchParams(budgetUrl({ ...state, ...patch })), { replace });
  }, [state, setParams]);

  const raisePct = budget.data?.settings.raisePct ?? 0;
  const personnel = useMemo(
    () => (org.data && paramsRows.data ? personnelRow(org.data, paramsRows.data, year, raisePct) : null),
    [org.data, paramsRows.data, year, raisePct],
  );
  const hospitals = useMemo(() => org.data?.hospitals ?? [], [org.data]);
  // Kararlı dizi: her çizimde yeni dizi olursa liste satırları (ItemsTab) her tuş vuruşunda yeniden hesaplanır
  // Arama her tuşta URL'yi yazar ve parseBudgetUrl yeni dizi üretir: içerik aynıysa başvuru sabit tutulur (stableIds)
  const idsRef = useRef<readonly string[]>([]);
  idsRef.current = stableIds(idsRef.current, state.hospitalIds);
  const stableHospitalIds = idsRef.current;
  const chosen = useMemo(() => {
    const known = new Set(hospitals.map((h) => h.id));
    return stableHospitalIds.filter((id) => known.has(id));
  }, [hospitals, stableHospitalIds]);
  const hasVersion = budget.data !== undefined && (budget.data.versions.opex !== null || budget.data.versions.capex !== null);

  return (
    <div className="page page--budget">
      <header className="budget-head">
        <h1 className="page-title">{t('nav.butce')}</h1>
        <div className="budget-head__controls">
          <label className="budget-field">
            <span className="budget-field__label">{t('budget.year')}</span>
            <Select value={year} onChange={(e) => setYear(Number(e.target.value))}>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </Select>
          </label>
          {org.data && (
            <HospitalPicker hospitals={hospitals} selected={chosen} onChange={(ids) => update({ hospitalIds: ids }, true)} />
          )}
        </div>
      </header>

      <TabBar tab={state.tab} onChange={(tab) => update({ tab }, false)} />

      <div id={budgetPanelId} role="tabpanel" aria-labelledby={budgetTabId(state.tab)} className="budget-panel" tabIndex={-1}>
        {budget.error ? (
          <div className="chart-page__state">
            <div className="notice notice--danger" role="alert"><Icon name="alert" className="notice__icon" /><p>{describeError(budget.error)}</p></div>
            <button type="button" className="button button--secondary" onClick={() => { void budget.refetch(); }}>{t('action.retry')}</button>
          </div>
        ) : budget.isPending || org.isPending || paramsRows.isPending ? (
          <Skeleton rows={4} />
        ) : (
          <TabContent
            tab={state.tab}
            hasVersion={hasVersion}
            kindVersions={budget.data.versions}
            personnel={personnel}
            hospitalIds={chosen}
            list={{
              year,
              items: budget.data.items,
              hospitals,
              filter: state.filter,
              itemId: state.itemId,
              // süzgeç ve açık kalem geçmişe eklenmez (geri düğmesi önceki sekmeye döner); dağıtıma geçiş eklenir
              onFilter: (filter) => update({ filter }, true),
              onOpen: (itemId) => update({ itemId }, true),
              onAllocate: (itemId) => update({ tab: 'dagitim', itemId, filter: emptyFilter() }, false),
            }}
          />
        )}
      </div>
    </div>
  );
}

/** OPEX/CAPEX sekmesinin ihtiyaç duyduğu veri ve yazıcılar (URL durumu BudgetPage'de). */
interface ListProps {
  year: number;
  items: BudgetItem[];
  hospitals: readonly Pick<Hospital, 'id' | 'name'>[];
  filter: BudgetFilter;
  itemId: Id | null;
  onFilter: (f: BudgetFilter) => void;
  onOpen: (id: Id | null) => void;
  onAllocate: (id: Id) => void;
}

function TabContent({ tab, hasVersion, kindVersions, personnel, hospitalIds, list }: {
  tab: BudgetTab;
  hasVersion: boolean;
  kindVersions: { opex: unknown; capex: unknown };
  personnel: PersonnelRow | null;
  hospitalIds: readonly string[];
  list: ListProps;
}) {
  // OPEX ve CAPEX kendi sürümüne bakar; diğer sekmeler iki türden biri varsa dolu sayılır
  const loaded = tab === 'opex' ? kindVersions.opex !== null : tab === 'capex' ? kindVersions.capex !== null : hasVersion;
  if (tab === 'pano') {
    return (
      <div className="budget-pano">
        <PersonnelCard personnel={personnel} hospitalIds={hospitalIds} />
        {!hasVersion && <Empty title={t('budget.empty')} />}
        {hasVersion && <Empty title={t('budget.soon')} compact />}
      </div>
    );
  }
  if (tab === 'opex' || tab === 'capex') {
    // tür değişince seçim ve sıralama sıfırlanır (key)
    return loaded ? <ItemsTab key={tab} kind={tab} hospitalIds={hospitalIds} {...list} /> : <Empty title={t('budget.empty')} />;
  }
  return <Empty title={loaded ? t('budget.soon') : t('budget.empty')} />;
}

/** Personel kartı: seçili hastanelerin (yoksa tümünün) yıllık maliyeti; tam değer title'da. Renk yanında ad yazılı. */
function PersonnelCard({ personnel, hospitalIds }: { personnel: PersonnelRow | null; hospitalIds: readonly string[] }) {
  if (!personnel) {
    return <div className="notice notice--warning" role="status"><Icon name="alert" className="notice__icon" /><p>{t('budget.noPersonnel')}</p></div>;
  }
  const value = hospitalIds.length === 0
    ? personnel.annual
    : hospitalIds.reduce((s, id) => s + (personnel.byHospital.get(id) ?? 0), 0);
  return (
    <section className="budget-card" aria-labelledby="budget-personnel-title">
      <h2 id="budget-personnel-title" className="budget-card__title">
        <span className="budget-swatch budget-swatch--personnel" aria-hidden="true" />
        {t('budget.personnel')}
      </h2>
      <p className="budget-card__value" title={fmt.money(value)}>{fmt.moneyCompact(value)}</p>
      <p className="budget-card__caption">{t('fmt.annualCost')}</p>
      <p className="budget-card__note">{t('budget.personnelNote')}</p>
      {personnel.estimated && (
        <p className="budget-card__note">
          {t('budget.estimated', { year: personnel.estimated.fromYear, pct: pctFmt.format(personnel.estimated.raisePct) })}
        </p>
      )}
    </section>
  );
}
